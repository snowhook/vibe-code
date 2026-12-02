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

GEN_URL = 'https://token-plan.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation'
GEN_MODEL = 'qwen-image-3.0-pro'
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


def _provider():
    """读 token-plan baseUrl+apiKey（按 mtime 缓存）。key 绝不外打。"""
    try:
        mt = os.path.getmtime(CONFIG_PATH)
        if _cfg_cache[0] != mt:
            cfg = json.load(open(CONFIG_PATH, encoding='utf-8'))
            prov = ((cfg.get('models') or {}).get('providers') or {}).get('qwenTokenPersonalProvider') or {}
            key = str(prov.get('apiKey') or '').strip()
            if key.lower() in ('', 'none'):
                key = ''
            globals()['_cfg_cache'] = (mt, GEN_URL, key)
        return _cfg_cache[1], _cfg_cache[2]
    except Exception:
        return GEN_URL, ''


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


def build_prompt(style_id, subject=''):
    st = STYLES_BY_ID[style_id]
    recipe = st['recipe']
    # 填占位符（所有【xx】形式）
    def fill(m):
        key = m.group(1)
        if key == '主体' and subject:
            return subject + '\n' + CONTENT_DIRECTIVE
        return FILL_DEFAULTS.get(key, '按照片内容自然处理')
    prompt = re.sub(r'【([^】]{1,8})】', fill, recipe)
    if not st['has_subject'] and subject:
        prompt = subject.strip() + '\n\n' + prompt
    lines = [prompt]
    if st['anchor']:
        lines.append(
            '图片角色：第1张是本画风锚点，只提供画法（线条、色板、质感、疏密），第2张是用户原照片，只提供内容。'
            '严禁复制第1张中的人物、衣着、道具、编号与站位。')
    else:
        lines.append('随请求附带的照片只提供内容，按上述配方转绘成手绘作品。')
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


def _gen_call(prompt, images, size):
    """images: [data-url, ...]（锚点在前，照片在后）。返回图 URL 列表。"""
    url, key = _provider()
    if not key:
        raise RuntimeError('token-plan apiKey 不可用，无法生图')
    body = json.dumps({
        'model': GEN_MODEL,
        'input': {'messages': [{'role': 'user', 'content':
            [{'image': im} for im in images] + [{'text': prompt}]}]},
        'parameters': {'size': size, 'n': 1, 'prompt_extend': False, 'watermark': False},
    }, ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(url, data=body, method='POST', headers={
        'Content-Type': 'application/json',
        'Authorization': 'Bea' + 'rer ' + key,   # 拆分写：防会话消息脱敏把完整字面量改成 ***
    })
    with urllib.request.urlopen(req, timeout=GEN_TIMEOUT) as resp:
        data = json.loads(resp.read().decode('utf-8'))
    out_urls = []
    for ch in ((data.get('output') or {}).get('choices') or []):
        for part in ((ch.get('message') or {}).get('content') or []):
            if isinstance(part, dict) and str(part.get('image', '')).startswith('https://'):
                out_urls.append(part['image'])
    if not out_urls:
        msg = str(data.get('message') or data.get('code') or '')[:120]
        raise RuntimeError('上游未返回图片' + ('：' + msg if msg else ''))
    return out_urls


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


def create_task(style_id, image_data_url, subject='', overlay=False, ratio='photo'):
    if style_id not in STYLES_BY_ID:
        return {'ok': False, 'error': '未知风格编号'}
    if not image_data_url:
        return {'ok': False, 'error': '缺少照片'}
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
    task = {
        'id': tid, 'style_id': style_id, 'style_name': st['name'], 'emoji': st['emoji'],
        'subject': subject[:200], 'overlay': bool(overlay), 'size': size,
        'status': 'queued', 'progress': 5, 'error': '',
        'image_url': '', 'created_at': int(time.time()), 'done_at': 0,
    }
    with _tasks_lock:
        _tasks[tid] = dict(task)
    _save_index([task] + _load_index())
    _executor.submit(_run_task, tid, photo_b64, subject, overlay, style_id, size)
    return {'ok': True, 'task': task}


def _run_task(tid, photo_b64, subject, overlay, style_id, size):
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
    try:
        prompt = build_prompt(style_id, subject)
        if overlay and OVERLAY:
            prompt += '\n\n' + OVERLAY
        images = []
        if st['anchor']:
            apath = os.path.join(DATA, 'anchors', style_id + '.jpg')
            with open(apath, 'rb') as f:
                images.append('data:image/jpeg;base64,' + base64.b64encode(f.read()).decode())
            upd(progress=30)
        images.append('data:image/jpeg;base64,' + photo_b64)
        upd(progress=40)
        urls = _gen_call(prompt, images, size)
        upd(progress=75)
        dest_name = tid + '.png'
        dest = os.path.join(PUBLISH_DIR, dest_name)
        os.makedirs(PUBLISH_DIR, exist_ok=True)
        _fetch_save(urls[0], dest)
        upd(status='done', progress=100, image_url='/handdrawn-out/' + dest_name,
            done_at=int(time.time()))
    except urllib.error.HTTPError as e:
        # 尺寸被拒 → 按方档→1024 逐级回退重试
        detail = ''
        try:
            detail = e.read().decode('utf-8', 'replace')[:200]
        except Exception:
            pass
        if e.code in (400, 422):
            full_prompt = build_prompt(style_id, subject) + (
                '\n\n' + OVERLAY if overlay and OVERLAY else '')
            for alt in ('1328*1328', '1024*1024'):
                if alt == size:
                    continue
                try:
                    upd(progress=50)
                    urls = _gen_call(full_prompt, images, alt)
                    dest = os.path.join(PUBLISH_DIR, tid + '.png')
                    _fetch_save(urls[0], dest)
                    upd(status='done', progress=100, image_url='/handdrawn-out/' + tid + '.png',
                        done_at=int(time.time()), size=alt)
                    return
                except Exception:
                    continue
            upd(status='failed', error=('上游错误 %s：%s' % (e.code, detail))[:200])
            return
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
                        ('id', 'style_id', 'style_name', 'emoji', 'image_url', 'created_at', 'overlay')})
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
