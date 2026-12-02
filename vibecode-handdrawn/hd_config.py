#!/usr/bin/env python3
"""hd_config — 手绘照片出图模型自配置模块（仿 aigen 工具箱配置面板，存本模块 data/config.json 0600）
用户可自助增删改 provider：形态(qwen/gemini/doubao) + baseUrl + model + apiKey。
内置 token-plan（读 openclaw.json，key 不可编辑不可见）始终保留为默认项。
"""
import json
import os
import re
import tempfile

APP = os.path.dirname(os.path.abspath(__file__))
CFG_PATH = os.path.join(APP, 'data', 'config.json')
SHAPES = ('qwen', 'gemini', 'doubao')
URL_RE = re.compile(r'^https://[^\s]+$')
MAX_PROVIDERS = 12

DEFAULT_DOC = {'providers': []}


def _load_raw():
    try:
        with open(CFG_PATH, encoding='utf-8') as f:
            d = json.load(f)
        if isinstance(d, dict) and isinstance(d.get('providers'), list):
            return d
    except (OSError, ValueError):
        pass
    return dict(DEFAULT_DOC)


def _save_raw(doc):
    os.makedirs(os.path.dirname(CFG_PATH), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(CFG_PATH), suffix='.tmp')
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    os.chmod(tmp, 0o600)
    os.replace(tmp, CFG_PATH)


def mask_key(key):
    key = str(key or '')
    if not key:
        return ''
    return '•' * max(0, len(key) - 4) + key[-4:] if len(key) > 8 else '•' * len(key)


def list_public():
    """给 UI 的列表（key 只回掩码）。"""
    out = []
    for p in _load_raw()['providers']:
        out.append({
            'id': p['id'], 'label': p['label'], 'shape': p['shape'],
            'baseUrl': p['baseUrl'], 'model': p['model'],
            'keyMask': mask_key(p.get('apiKey', '')), 'hasKey': bool(p.get('apiKey')),
        })
    return out


def get(pid):
    """内部取完整条目（含 key）；找不到返回 None。"""
    for p in _load_raw()['providers']:
        if p['id'] == pid:
            return p
    return None


def _norm(entry, pid=None):
    shape = str(entry.get('shape') or '').strip()
    if shape not in SHAPES:
        return None, '形态只能是 %s' % '/'.join(SHAPES)
    base = str(entry.get('baseUrl') or '').strip()
    if not URL_RE.match(base):
        return None, 'baseUrl 需为 https:// 开头的完整地址'
    model = str(entry.get('model') or '').strip()
    if not model or len(model) > 80:
        return None, 'model 名称不能为空'
    label = str(entry.get('label') or '').strip()[:24] or model[:24]
    key = str(entry.get('apiKey') or '').strip()[:300]
    pid = str(pid or entry.get('id') or '')
    if not re.fullmatch(r'c[0-9a-f]{6,12}', pid):
        return None, '内部 id 非法'
    return {'id': pid, 'label': label, 'shape': shape,
            'baseUrl': base, 'model': model, 'apiKey': key}, ''


def upsert(entry, pid=None):
    doc = _load_raw()
    norm, err = _norm(entry, pid or new_id())
    if err:
        return {'ok': False, 'error': err}
    items = doc['providers']
    for i, p in enumerate(items):
        if p['id'] == norm['id']:
            # apiKey 留空 = 保持原 key 不变（掩码回显后用户不必重输）
            if not norm['apiKey']:
                norm['apiKey'] = p.get('apiKey', '')
            items[i] = norm
            break
    else:
        if len(items) >= MAX_PROVIDERS:
            return {'ok': False, 'error': '最多 %d 个自定义模型' % MAX_PROVIDERS}
        items.append(norm)
    _save_raw(doc)
    return {'ok': True, 'provider': {k: v for k, v in norm.items() if k != 'apiKey'} | {'keyMask': mask_key(norm['apiKey'])}}


def new_id():
    import secrets
    return 'c' + secrets.token_hex(4)


def remove(pid):
    doc = _load_raw()
    items = [p for p in doc['providers'] if p['id'] != pid]
    if len(items) == len(doc['providers']):
        return {'ok': False, 'error': '未找到该模型'}
    doc['providers'] = items
    _save_raw(doc)
    return {'ok': True}
