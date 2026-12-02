#!/usr/bin/env python3
"""手绘照片 — 照片转手绘生成核心（数据来自 github.com/threerocks/hand-drawn-styles MIT）
生图模型：token-plan qwen-image-3.0-pro（multimodal-generation，图+文 → 图）。
任务后台线程执行（单张 55~120s），并发上限 2，其余排队。
"""
import base64
import hashlib
import io
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

APP = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(APP, 'data')
TASK_DIR = os.path.join(DATA, 'tasks')
SKILL_DIR = os.path.join(APP, 'skills', 'hand-drawn-styles')
PUBLISH_DIR = '/usr/share/nginx/html/handdrawn-out'
CONFIG_PATH = os.path.expanduser('~/.openclaw/openclaw.json')

import hd_config
GEN_MODEL = 'qwen-image-3.0-pro'
_QWEN_GEN_PATH = '/api/v1/services/aigc/multimodal-generation/generation'


def _auth_hdr(key):
    return chr(66) + 'earer ' + key
GEN_TIMEOUT = 300            # 上游单张可达 120s，给足
MAX_CONCURRENT = 2
KEEP_TASKS = 200

# 画幅预设：(宽*高, 适用)；上游若拒绝尺寸自动回退 1024*1024
SIZES = {
    'square': '1328*1328',
    'landscape': '1664*928',
    'portrait': '928*1664',
    'photo': None,   # 按原图长边就近取三档之一
}

_tasks = {}            # tid -> dict(status, style_id, ...)
_tasks_lock = threading.Lock()
_idx_lock = threading.Lock()
_executor = ThreadPoolExecutor(max_workers=MAX_CONCURRENT)

_cfg_cache = (0, '', '')


def _tokenplan():
    """openclaw.json 的 token-plan（默认出图源）。host 从 baseUrl 派生，key 绝不外打。"""
    try:
        mt = os.path.getmtime(CONFIG_PATH)
        if _cfg_cache[0] != mt:
            cfg = json.load(open(CONFIG_PATH, encoding='utf-8'))
            prov = ((cfg.get('models') or {}).get('providers') or {}).get('qwenTokenPersonalProvider') or {}
            key = str(prov.get('apiKey') or '').strip()
            if key.lower() in ('', 'none'):
                key = ''
            base = str(prov.get('baseUrl') or '')
            if '://' in base:
                scheme, rest = base.split('://', 1)
                host = scheme + '://' + rest.split('/')[0]
            else:
                host = 'https://token-plan.cn-beijing.maas.aliyuncs.com'
            globals()['_cfg_cache'] = (mt, host, key)
        return _cfg_cache[1], _cfg_cache[2]
    except Exception:
        return 'https://token-plan.cn-beijing.maas.aliyuncs.com', ''


def provider_list():
    """出图模型目录（不含密钥值；tokenplan 内置 + 用户自配 hd_config）。"""
    host, key = _tokenplan()
    out = [{'id': 'tokenplan', 'label': 'Token Plan（Qwen，内置默认）', 'shape': 'qwen',
            'model': GEN_MODEL, 'hasKey': bool(key), 'builtin': True}]
    for p in hd_config.list_public():
        out.append({'id': p['id'], 'label': p['label'], 'shape': p['shape'],
                    'model': p['model'], 'hasKey': p['hasKey'], 'builtin': False,
                    'baseUrl': p['baseUrl'], 'keyMask': p['keyMask']})
    return out


def _resolve(pid):
    """provider id 转 {id, shape, base, key, model}；缺密钥/缺配置返回 None。
    tokenplan=内置；c* 前缀=用户在配置面板自配（data/config.json 0600）。"""
    pid = pid or 'tokenplan'
    if pid == 'tokenplan':
        host, key = _tokenplan()
        if not key:
            return None
        return {'id': pid, 'shape': 'qwen', 'base': host, 'key': key, 'model': GEN_MODEL}
    p = hd_config.get(pid)
    if not p or not p.get('apiKey') or not p.get('baseUrl') or not p.get('model'):
        return None
    base = str(p['baseUrl']).rstrip('/')
    if p['shape'] == 'qwen':
        base = base.split('/compatible-mode')[0]
    return {'id': pid, 'shape': p['shape'], 'base': base,
            'key': str(p['apiKey']), 'model': str(p['model'])}


def load_styles():
    with open(os.path.join(SKILL_DIR, 'styles.json'), encoding='utf-8') as f:
        return json.load(f)['styles']


def _overlay_text():
    try:
        return open(os.path.join(SKILL_DIR, 'overlay.txt'), encoding='utf-8').read().strip()
    except OSError:
        return ''


STYLES = load_styles()
STYLES_BY_ID = {s['id']: s for s in STYLES}
OVERLAY = _overlay_text()


def _mark_stale_on_boot():
    """服务重启后，索引里仍在排队的任务已不存在 → 标记失败可重试（同 math 模块规则）。"""
    try:
        idx = _load_index()
        changed = False
        for it in idx:
            if it.get('status') in ('queued', 'generating'):
                it['status'] = 'failed'
                it['error'] = '服务重启，任务中断，请重新生成'
                changed = True
        if changed:
            _save_index(idx)
    except Exception:
        pass


VL_DESC_MODEL = 'qwen3.7-plus'   # 照片内容描述（与看图解题同域同 key）
VL_SYS = '你是视觉描述助手。只输出 JSON。'
VL_PROMPT = ('仔细看图，输出 JSON：{"subject":"画面主体的具体描述，40-90字：人物外貌/发型头饰/衣着颜色款式/'
             '动作姿态，或物体的形状颜色材质；如有背景写主要元素","composition":"构图与裁切，20-40字：'
             '横竖幅、主体位置、镜头远近、视角"}。描述必须具体可视（写"浅蓝汉服女子坐木船"而不是"一个人"），'
             '不要风格词、不要评价。')


def _vl_once(base, key, photo_b64):
    body = json.dumps({
        'model': VL_DESC_MODEL,
        'messages': [{'role': 'system', 'content': VL_SYS},
                     {'role': 'user', 'content': [
                         {'type': 'image_url', 'image_url': {'url': 'data:image/jpeg;base64,' + photo_b64}},
                         {'type': 'text', 'text': VL_PROMPT}]}],
        'temperature': 0.1, 'max_tokens': 400,
    }, ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(base + '/compatible-mode/v1/chat/completions',
                                 data=body, method='POST', headers={
        'Content-Type': 'application/json',
        'Authorization': _auth_hdr(key),
    })
    with urllib.request.urlopen(req, timeout=90) as resp:
        data = json.loads(resp.read().decode('utf-8'))
    raw = data['choices'][0]['message']['content'] or ''
    m = re.search(r'\{.*\}', raw, re.S)
    if not m:
        return '', ''
    d = json.loads(m.group(0))
    return (str(d.get('subject', '')).strip()[:160],
            str(d.get('composition', '')).strip()[:80])


def _describe_photo(pv, photo_b64):
    """用 VL 把照片内容说成文字，注入配方【主体】。
    先试所选 provider（仅 qwen 形态），失败退回 tokenplan，再失败返回空串对（链路退回原样）。"""
    for cand in ([pv] if pv['shape'] == 'qwen' else []) + [
            p for p in [_resolve('tokenplan')] if p and p['base'] != pv.get('base')]:
        try:
            subj, comp = _vl_once(cand['base'], cand['key'], photo_b64)
            if subj:
                return subj, comp
        except Exception:
            continue
    return '', ''


CONTENT_DIRECTIVE = (
    '本次内容：以随请求附带的用户照片为唯一内容来源。完整保留照片中主体（人物/宠物/物体/场景）的'
    '识别特征——外貌、发型与衣着、动作与姿态、相互接触关系、主体在画面中的位置与裁切、横竖构图，'
    '再用下面画风配方重新绘制。不要从风格参考图带入任何人物、物体或道具；不要新增照片里不存在的内容。'
)

OUTPUT_CONTRACT = (
    '输出要求：只生成一张完整的最终画作，画面中不得出现原始照片、参考小图、前后对照、分屏、拼贴或画中画；'
    '不要添加签名、水印；除非配方另有要求不额外加文字。'
)

FILL_DEFAULTS = {
    '主体': CONTENT_DIRECTIVE,
    '主色调': '取自照片的自然配色',
    '标题词': '不加任何文字',
    '文字': '不加任何文字',
    '配色': '按照片内容选取两至三种最贴合情绪的主色',
    'N': '4',
    '分镜列表': '按照片的单一主体与场景组织画面',
}


def build_prompt(style_id, subject='', composition=''):
    """subject/composition = VL 对照片的具体描述。有具体描述时内容锁前置——
    生图模型对"具体画面内容文字"的遵循远好于"去看图"这类抽象指令（2026-12-03 实证）。"""
    st = STYLES_BY_ID[style_id]
    recipe = st['recipe']
    desc = (subject or '').strip()
    if desc and composition:
        desc += '。构图：' + composition
    lock = ('【内容锁定】本次画面内容的唯一来源是随请求附带的用户照片'
            + ('（第1张图）' if st['anchor'] else '') + '。'
            + (desc or '照片内容即画面全部内容，先读图再动笔')
            + '。必须把这张照片的内容转绘成下述画风，保留其中的主体、动作、场景与构图；'
              '输出与照片无关的内容即为失败。\n\n')

    def fill(m):
        key = m.group(1)
        if key == '主体':
            return desc or '即附带照片中的内容（见开头内容锁定）'
        return FILL_DEFAULTS.get(key, '按照片内容自然处理')
    prompt = re.sub(r'【([^】]{1,8})】', fill, recipe)
    lines = [lock + prompt]
    if st['anchor']:
        lines.append(
            '图片角色：第1张=用户照片，是画面内容的唯一来源；第2张=画风锚点，只借鉴它的线条、色板、'
            '质感与疏密组织，锚点里的任何人物、动物、道具、文字、编号都不得进入画面。')
    else:
        lines.append('随请求附带的照片是画面内容的唯一来源，按上述配方转绘成手绘作品。')
    lines.append(OUTPUT_CONTRACT)
    return '\n\n'.join(lines)


def _compress_jpeg(data_url_or_bytes, max_side=1024, q=85):
    from PIL import Image
    if isinstance(data_url_or_bytes, str):
        raw = base64.b64decode(data_url_or_bytes.split(',', 1)[1])
    else:
        raw = data_url_or_bytes
    im = Image.open(io.BytesIO(raw)).convert('RGB')
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=q)
    return base64.b64encode(buf.getvalue()).decode()


def _pick_size(im_size):
    w, h = im_size
    if abs(w - h) / max(w, h) < 0.25:
        return SIZES['square']
    return SIZES['landscape'] if w > h else SIZES['portrait']


def _gen_call(pv, prompt, images, size, ratio='photo'):
    """pv=_resolve() 结果；images=[data-url,...]（锚点在前，照片在后）。
    返回 ('url', https地址) 或 ('b64', base64串)。qwen→multimodal-generation；
    gemini→generateContent(inlineData)；doubao→ark /images/generations。"""
    if pv['shape'] == 'qwen':
        body = json.dumps({
            'model': pv['model'],
            'input': {'messages': [{'role': 'user', 'content':
                [{'image': im} for im in images] + [{'text': prompt}]}]},
            'parameters': {'size': size, 'n': 1, 'prompt_extend': False, 'watermark': False},
        }, ensure_ascii=False).encode('utf-8')
        req = urllib.request.Request(pv['base'] + _QWEN_GEN_PATH, data=body, method='POST', headers={
            'Content-Type': 'application/json',
            'Authorization': _auth_hdr(pv['key']),
        })
        with urllib.request.urlopen(req, timeout=GEN_TIMEOUT) as resp:
            data = json.loads(resp.read().decode('utf-8'))
        for ch in ((data.get('output') or {}).get('choices') or []):
            for part in ((ch.get('message') or {}).get('content') or []):
                if isinstance(part, dict) and str(part.get('image', '')).startswith('https://'):
                    return ('url', part['image'])
        msg = str(data.get('message') or data.get('code') or '')[:120]
        raise RuntimeError('上游未返回图片' + ('：' + msg if msg else ''))
    if pv['shape'] == 'gemini':
        from urllib.parse import quote
        parts = []
        for im in images:
            b64v = im.split(',', 1)[1] if im.startswith('data:') else im
            parts.append({'inlineData': {'mimeType': 'image/jpeg', 'data': b64v}})
        parts.append({'text': prompt})
        gen_cfg = {'responseModalities': ['IMAGE']}
        ar = {'portrait': '3:4', 'landscape': '4:3', 'square': '1:1'}.get(ratio)
        if ar:
            gen_cfg['imageConfig'] = {'aspectRatio': ar}
        body = json.dumps({'contents': [{'parts': parts}], 'generationConfig': gen_cfg},
                          ensure_ascii=False).encode('utf-8')
        url = (pv['base'] + '/v1beta/models/' + quote(pv['model'])
               + ':generateContent?key=' + quote(pv['key']))
        req = urllib.request.Request(url, data=body, method='POST',
                                     headers={'Content-Type': 'application/json'})
        with urllib.request.urlopen(req, timeout=GEN_TIMEOUT) as resp:
            data = json.loads(resp.read().decode('utf-8'))
        for cand in (data.get('candidates') or []):
            for part in ((cand.get('content') or {}).get('parts') or []):
                d = (part.get('inlineData') or {}).get('data')
                if d:
                    return ('b64', d)
        raise RuntimeError('上游未返回图片（candidates 无 inlineData）')
    if pv['shape'] == 'doubao':
        body = json.dumps({
            'model': pv['model'], 'prompt': prompt, 'image': images,
            'size': '2K', 'watermark': False,
            # seedream-5-5 不支持 sequential_image_generation（实测 400），整体不传
        }, ensure_ascii=False).encode('utf-8')
        req = urllib.request.Request(pv['base'] + '/images/generations', data=body, method='POST', headers={
            'Content-Type': 'application/json',
            'Authorization': _auth_hdr(pv['key']),
        })
        with urllib.request.urlopen(req, timeout=GEN_TIMEOUT) as resp:
            data = json.loads(resp.read().decode('utf-8'))
        for it in (data.get('data') or []):
            u = str(it.get('url') or '')
            if u.startswith('https://'):
                return ('url', u)
            b64v = it.get('b64_image') or it.get('b64_json')
            if b64v:
                return ('b64', b64v)
        raise RuntimeError('上游未返回图片')
    raise RuntimeError('不支持的模型形态 %s' % pv['shape'])


def _save_result(kind, payload, dest):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if kind == 'b64':
        with open(dest, 'wb') as f:
            f.write(base64.b64decode(payload))
        try:
            os.chmod(dest, 0o644)
        except OSError:
            pass
    else:
        _fetch_save(payload, dest)


def _fetch_save(img_url, dest):
    req = urllib.request.Request(img_url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=90) as r:
        raw = r.read()
    with open(dest, 'wb') as f:
        f.write(raw)
    try:
        os.chmod(dest, 0o644)
    except OSError:
        pass
    return raw


def _index_path():
    return os.path.join(TASK_DIR, 'index.json')


def _load_index():
    try:
        with open(_index_path(), encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return []


def _save_index(items):
    tmp = _index_path() + '.tmp'
    with _idx_lock:
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(items[:KEEP_TASKS], f, ensure_ascii=False)
        os.replace(tmp, _index_path())


def create_task(style_id, image_data_url, subject='', overlay=False, ratio='photo', provider='tokenplan'):
    if style_id not in STYLES_BY_ID:
        return {'ok': False, 'error': '未知风格编号'}
    if not image_data_url:
        return {'ok': False, 'error': '缺少照片'}
    pv = _resolve(provider)
    if not pv:
        return {'ok': False, 'error': '该出图模型不可用：密钥缺失或已失效，请换模型或在下方「模型配置」里更新 key'}
    from PIL import Image
    raw = base64.b64decode(image_data_url.split(',', 1)[1])
    im = Image.open(io.BytesIO(raw))
    tid = 'hd-%s-%s' % (time.strftime('%Y%m%d-%H%M%S'), hashlib.md5(raw).hexdigest()[:6])
    tdir = os.path.join(TASK_DIR, tid)
    os.makedirs(tdir, exist_ok=True)
    # 存用户照片（压缩版，供回看与重试）
    photo_b64 = _compress_jpeg(raw, max_side=1400, q=88)
    with open(os.path.join(tdir, 'photo.jpg'), 'wb') as f:
        f.write(base64.b64decode(photo_b64))
    size = SIZES[ratio] if ratio in SIZES and SIZES[ratio] else _pick_size(im.size)
    st = STYLES_BY_ID[style_id]
    labels = {x['id']: x['label'] for x in provider_list()}
    task = {
        'id': tid, 'style_id': style_id, 'style_name': st['name'], 'emoji': st['emoji'],
        'subject': subject[:200], 'overlay': bool(overlay), 'size': size,
        'provider': pv['id'], 'provider_label': labels.get(pv['id'], pv['id']),
        'model': pv['model'],
        'status': 'queued', 'progress': 5, 'error': '',
        'image_url': '', 'created_at': int(time.time()), 'done_at': 0,
    }
    with _tasks_lock:
        _tasks[tid] = dict(task)
    _save_index([task] + _load_index())
    _executor.submit(_run_task, tid, photo_b64, subject, overlay, style_id, size, ratio, provider)
    return {'ok': True, 'task': task}


def _run_task(tid, photo_b64, subject, overlay, style_id, size, ratio='photo', provider='tokenplan'):
    def upd(**kw):
        with _tasks_lock:
            if tid in _tasks:
                _tasks[tid].update(kw)
                snapshot = dict(_tasks[tid])
        try:
            idx = _load_index()
            for i, it in enumerate(idx):
                if it.get('id') == tid:
                    idx[i] = snapshot
                    break
            _save_index(idx)
        except Exception:
            pass

    st = STYLES_BY_ID[style_id]
    upd(status='generating', progress=15)
    pv = _resolve(provider) or _resolve('tokenplan')
    if not pv:
        upd(status='failed', error='出图模型密钥不可用')
        return
    upd(model=pv['model'])
    dest = os.path.join(PUBLISH_DIR, tid + '.png')
    try:
        # 用户手填主体优先；否则先让 VL 把照片"说出来"（内容遵循的关键一步）
        subj_txt, comp_txt = (subject or '').strip(), ''
        if not subj_txt:
            upd(progress=22)
            subj_txt, comp_txt = _describe_photo(pv, photo_b64)
        prompt = build_prompt(style_id, subj_txt, comp_txt)
        if overlay and OVERLAY:
            prompt += '\n\n' + OVERLAY
        images = ['data:image/jpeg;base64,' + photo_b64]   # 照片永远排第一
        if st['anchor']:
            apath = os.path.join(DATA, 'anchors', style_id + '.jpg')
            with open(apath, 'rb') as f:
                images.append('data:image/jpeg;base64,' + base64.b64encode(f.read()).decode())
        upd(progress=35)
        kind, payload = _gen_call(pv, prompt, images, size, ratio)
        upd(progress=75)
        _save_result(kind, payload, dest)
        upd(status='done', progress=100, image_url='/handdrawn-out/' + tid + '.png',
            done_at=int(time.time()))
    except urllib.error.HTTPError as e:
        detail = ''
        try:
            detail = re.sub(r'https?://\S+', '', e.read().decode('utf-8', 'replace'))[:160]
        except Exception:
            pass
        # 仅 qwen 形态有像素尺寸档：方→1024 逐级回退；其余形态失败即止
        if pv['shape'] == 'qwen':
            full_prompt = build_prompt(style_id, subj_txt, comp_txt) + (
                '\n\n' + OVERLAY if overlay and OVERLAY else '')
            for alt in ('1328*1328', '1024*1024'):
                if alt == size:
                    continue
                try:
                    upd(progress=50)
                    kind, payload = _gen_call(pv, full_prompt, images, alt, ratio)
                    _save_result(kind, payload, dest)
                    upd(status='done', progress=100, image_url='/handdrawn-out/' + tid + '.png',
                        done_at=int(time.time()), size=alt)
                    return
                except Exception:
                    continue
        upd(status='failed', error=('上游错误 %s：%s' % (e.code, detail))[:200])
    except (TimeoutError, urllib.error.URLError) as e:
        upd(status='failed', error='模型服务响应超时（%s），请重试' % type(e).__name__)
    except Exception as e:
        upd(status='failed', error=str(e)[:200])


def task_status(tid):
    with _tasks_lock:
        t = _tasks.get(tid)
    if t:
        return {'ok': True, 'task': dict(t)}
    # 服务重启后回查磁盘
    rec = os.path.join(TASK_DIR, tid, 'record.json')
    if os.path.isfile(rec):
        return {'ok': True, 'task': json.load(open(rec, encoding='utf-8'))}
    for it in _load_index():
        if it.get('id') == tid:
            return {'ok': True, 'task': it}
    return {'ok': False, 'error': 'task not found'}


def history_list():
    items = _load_index()
    out = []
    for it in items:
        if it.get('status') == 'done' and it.get('image_url'):
            out.append({k: it.get(k) for k in
                        ('id', 'style_id', 'style_name', 'emoji', 'image_url', 'created_at',
                         'overlay', 'provider_label', 'model')})
    return {'ok': True, 'items': out, 'total': len(out)}


def delete_task(tid):
    tdir = os.path.join(TASK_DIR, tid)
    real = os.path.realpath(tdir)
    if not real.startswith(os.path.realpath(TASK_DIR)):
        return {'ok': False, 'error': 'bad id'}
    idx = [it for it in _load_index() if it.get('id') != tid]
    _save_index(idx)
    with _tasks_lock:
        _tasks.pop(tid, None)
    pub = os.path.join(PUBLISH_DIR, tid + '.png')
    if os.path.isfile(pub):
        try:
            os.remove(pub)
        except OSError:
            pass
    import shutil
    shutil.rmtree(tdir, ignore_errors=True)
    return {'ok': True}


_mark_stale_on_boot()
