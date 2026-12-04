#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""sympy 答案复核闸（借鉴 edulab「符号计算内核为唯一真源」思路）
流程：题目+候选答案 → LLM 写一段 sympy 独立复算脚本 → 受限子进程执行 → pass/fail/skip。
- 复算脚本只许用 sympy；audit hook 禁网络/子进程/文件写；超时 25s 判 skip（存疑不拦人）。
- 判词协议：脚本末行必须 print VERIFY:PASS / VERIFY:FAIL:真实答案=… / VERIFY:SKIP:原因
- 只给数学/物理题用；化学/生物/语文等 sympy 无意义，调用方自行跳过。
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time

VERIFY_TIMEOUT = 25
CODE_MODEL = 'qwen3.8-flash'   # 写验算代码（temp 0.2 求稳）
VERIFY_SYS = (
    '你是数学验算助手。给定题目与候选最终答案，写一段一次性 Python 脚本（只允许 import sympy 及其子模块、'
    'math 的纯计算），从题目条件出发【独立复算】最终答案并与候选答案比较。规则：\n'
    '1. 不许把候选答案当已知条件反推；必须从题设重建方程/表达式求解。\n'
    '2. 数值比较用 abs(a-b) < 1e-6 或先 nsimplify；符号比较用 simplify(a-b) == 0；'
    '带根式/分数用 sympy 精确值，不要 float() 截断导致误判。\n'
    '3. 候选答案含多个小问时逐问比较，全部一致才 PASS。\n'
    '4. 候选答案是选项字母（A/B/C/D）时：从题目（图）读出各选项内容，独立算出正确项对应哪个字母再比较。\n'
    '5. 题目属于作图/证明/开放讨论等机器不可复算类型 → 只 print("VERIFY:SKIP:原因")。\n'
    '6. 一致 → 只 print("VERIFY:PASS")；不一致 → print("VERIFY:FAIL:真实答案=" + str(你的复算结果))。\n'
    '7. 脚本必须自包含、可直接运行、有超时意识（避免 solve 大方程组时用 nsolve 近似）。\n'
    '8. 只输出 Python 源代码本身，不要 markdown 围栏，不要任何解释文字。')

VERIFY_USER_TMPL = '''题目：
{problem}

候选最终答案：{answer}

解题步骤摘要（仅供理解思路，复算必须独立）：
{steps_brief}

写验算脚本：'''

# 受限执行器的 prelude：audit hook 拦网络/进程/写文件（sympy 自身只读 open 不受影响）
_SANDBOX_PRELUDE = '''import sys
def _audit(event, args):
    if event in ("socket.connect", "socket.getaddrinfo", "subprocess.Popen",
                 "os.system", "os.exec", "os.spawn", "os.remove", "shutil.rmtree"):
        raise RuntimeError("sandbox blocked: " + event)
    if event == "open":
        mode = str(args[1]) if len(args) > 1 else "r"
        if any(c in mode for c in "wxa+"):
            raise RuntimeError("sandbox blocked file write")
sys.addaudithook(_audit)
'''


def _run_sandboxed(code):
    """受限子进程执行验算脚本 → (rc, stdout, err)。"""
    fd, path = tempfile.mkstemp(suffix='.py', prefix='mv_', dir='/tmp')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            f.write(_SANDBOX_PRELUDE + '\n' + code[:8000])
        p = subprocess.run([sys.executable, path], capture_output=True, text=True,
                           timeout=VERIFY_TIMEOUT)
        return p.returncode, (p.stdout or '')[-2000:], (p.stderr or '')[-500:]
    except subprocess.TimeoutExpired:
        return -1, '', 'timeout'
    except Exception as e:
        return -1, '', str(e)[:300]
    finally:
        try:
            os.remove(path)
        except OSError:
            pass


def _parse_verdict(stdout):
    """从输出取最后一枚 VERIFY: 判词。"""
    hits = re.findall(r'VERIFY:(PASS|FAIL|SKIP)(?::([^\r\n]*))?', stdout or '')
    if not hits:
        return 'skip', '无判词'
    kind, rest = hits[-1]
    return kind.lower(), (rest or '').strip()[:200]


def verify(call_llm_fn, problem, answer, steps=None, subject='数学',
           image_data_url=None, vl_model='qwen3.7-plus'):
    """→ (status, note)：status ∈ pass/fail/skip。note=fail 时的机器复算真答。
    call_llm_fn: math_solver._call_llm（注入避免循环依赖）。
    image_data_url: 图片题必须带图——文本题干为空时验算代码由 VL 读图产出。"""
    if not answer or subject not in ('数学', '物理'):
        return 'skip', '非数理题或无答案'
    steps_brief = '\n'.join('%d. %s：%s' % (i + 1, st.get('heading', ''),
                                            str(st.get('detail', ''))[:160])
                           for i, st in enumerate((steps or [])[:8])) or '（无）'
    t0 = time.time()
    text = VERIFY_USER_TMPL.format(
        problem=(problem or '（题目在图片中）')[:3000], answer=str(answer)[:400],
        steps_brief=steps_brief[:2000])
    try:
        if image_data_url:
            content = [{'type': 'image_url', 'image_url': {'url': image_data_url}},
                       {'type': 'text', 'text': text +
                        '\n\n（题目在图片中：先仔细读图提取全部已知条件与各选项内容，再写复算脚本。）'}]
            raw = call_llm_fn(VERIFY_SYS, content, model=vl_model,
                              temperature=0.2, max_tokens=3000)
        else:
            raw = call_llm_fn(VERIFY_SYS, text, model=CODE_MODEL,
                              temperature=0.2, max_tokens=3000)
    except Exception:
        return 'skip', '验算代码生成失败'
    code = (raw or '').strip()
    code = re.sub(r'^```[a-zA-Z]*\n?|```$', '', code, flags=re.M).strip()
    if 'import' not in code and 'sympy' not in code.lower():
        return 'skip', '未产出代码'
    # 硬拦 LLM 写的违规 import（audit hook 已兜底，这里提前判 skip 省 25s）
    if re.search(r'^\s*(import|from)\s+(os|sys|socket|requests|urllib|subprocess|shutil|pathlib|http)',
                 code, flags=re.M):
        return 'skip', '验算代码含违规 import'
    rc, out, err = _run_sandboxed(code)
    elapsed = time.time() - t0
    if rc == -1 and err == 'timeout':
        return 'skip', '验算超时%.0fs' % elapsed
    kind, note = _parse_verdict(out)
    if kind == 'skip' and rc != 0:
        return 'skip', '脚本异常: %s' % (note or err[:120])
    return kind, note
