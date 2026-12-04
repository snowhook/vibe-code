#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""math_config — 语音服务自配置（豆包 seed-tts key 等，存 data/config.json 0600）
key 只在保存时上行一次，之后列表只回掩码；与手绘 hd_config 同一套姿势。"""
import json
import os
import re
import tempfile

APP = os.path.dirname(os.path.abspath(__file__))
CFG_PATH = os.path.join(APP, 'data', 'config.json')

DEFAULT_DOC = {'doubao': {'apiKey': '', 'voice': 'zh_male_youyoujunzi_uranus_bigtts',
                          'resourceId': 'seed-tts-2.0'}}


def _load_raw():
    try:
        with open(CFG_PATH, encoding='utf-8') as f:
            d = json.load(f)
        if isinstance(d, dict):
            base = json.loads(json.dumps(DEFAULT_DOC))
            for k, v in d.items():
                if isinstance(v, dict):
                    base.setdefault(k, {}).update(v)
            return base
    except (OSError, ValueError):
        pass
    return json.loads(json.dumps(DEFAULT_DOC))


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


def get_doubao():
    """完整豆包配置（内部用，含 key）。"""
    return _load_raw()['doubao']


def public():
    """给前端的配置视图（key 只回掩码）。"""
    d = _load_raw()['doubao']
    return {'hasKey': bool(d.get('apiKey')), 'keyMask': mask_key(d.get('apiKey')),
            'voice': d.get('voice', ''), 'resourceId': d.get('resourceId', 'seed-tts-2.0')}


def save_doubao(api_key='', voice='', resource_id=''):
    doc = _load_raw()
    d = doc['doubao']
    api_key = str(api_key or '').strip()[:200]
    voice = str(voice or '').strip()
    resource_id = str(resource_id or '').strip()
    if voice and not re.fullmatch(r'[A-Za-z0-9_]{3,64}', voice):
        return {'ok': False, 'error': '音色 id 只能含字母数字下划线（火山控制台复制）'}
    if resource_id and not re.fullmatch(r'seed-tts-[0-9.]{1,12}|volc\\.tts\\.[a-z0-9.\\-]{1,40}', resource_id):
        return {'ok': False, 'error': '资源 id 格式应为 seed-tts-3.0 / seed-tts-2.0 或控制台给出的 volc.tts.* 串'}
    if api_key:
        d['apiKey'] = api_key            # 留空 = 保持原 key
    if voice:
        d['voice'] = voice
    if resource_id:
        d['resourceId'] = resource_id
    doc['doubao'] = d
    _save_raw(doc)
    return {'ok': True, 'doubao': public()}


def clear_doubao():
    doc = _load_raw()
    doc['doubao']['apiKey'] = ''
    _save_raw(doc)
    return {'ok': True, 'doubao': public()}
