#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""math_interactive — 立体几何交互解题页（借鉴 edulab edu-solid-geometry）
题目 → LLM 判别是否内置题型并抽参数 → sympy kernel 精确复算（图/解/答同源）
→ 注入 three.js 交互模板 → 发布自包含 HTML（可拖拽 3D、分步高亮、镜头跟随）。
覆盖题型：长方体体积、正方体线面角、正四棱锥线面角（BE×面PAC）+ 随机出题。
"""
import json
import os
import re
import time
import urllib.parse

BASE = os.path.dirname(os.path.abspath(__file__))
import sys as _sys
_sys.path.insert(0, os.path.join(BASE, 'interactive_lib'))
import generators as G
PUBLISH_DIR = '/usr/share/nginx/html/math-interactive'

CLASSIFY_SYS = ('你是立体几何题型判别器。只输出严格 JSON，不要围栏。')
CLASSIFY_TMPL = '''判断这道题是否属于以下三种"标准交互题型"之一（几何构型必须完全一致，仅数值可不同）：
- box_volume：长方体 ABCD-A₁B₁C₁D₁ 已知长宽高，求体积（params: lx,ly,lz 正数）
- cube_lpa：正方体 ABCD-A₁B₁C₁D₁ 已知棱长，求直线 A₁C 与底面 ABCD 所成角的正弦（params: edge）
- pyramid_lpa：正四棱锥 P-ABCD 已知底面边长与高，E 为 PC 中点，求直线 BE 与平面 PAC 所成角的正弦（params: base_edge,height）
不属于任何一种（构型不同/其他题型/信息不全）则 kind 填 "none"。
数值用阿拉伯数字（分数写小数）。输出：
{{"kind": "box_volume|cube_lpa|pyramid_lpa|none", "params": {{"lx":0,"ly":0,"lz":0}}, "reason": "一句话"}}

题目：
{problem}'''

BUILDERS = {
    'box_volume': lambda p: G.build_box_volume_data(p['lx'], p['ly'], p['lz']),
    'cube_lpa': lambda p: G.build_cube_data(p['edge']),
    'pyramid_lpa': lambda p: G.build_data(p['base_edge'], p['height']),
}


def _extract_params(kind, raw_params):
    """参数清洗：转 sympy 友好数值，必填校验。"""
    p = raw_params if isinstance(raw_params, dict) else {}
    try:
        if kind == 'box_volume':
            vals = [float(p[k]) for k in ('lx', 'ly', 'lz')]
            if any(v <= 0 or v > 100 for v in vals):
                return None, '长宽高数值不合理'
            return {'lx': p['lx'], 'ly': p['ly'], 'lz': p['lz']}, ''
        if kind == 'cube_lpa':
            e = float(p['edge'])
            if e <= 0 or e > 100:
                return None, '棱长数值不合理'
            return {'edge': p['edge']}, ''
        if kind == 'pyramid_lpa':
            a, h = float(p['base_edge']), float(p['height'])
            if a <= 0 or h <= 0 or a > 100 or h > 100:
                return None, '边长/高数值不合理'
            return {'base_edge': p['base_edge'], 'height': p['height']}, ''
    except (KeyError, TypeError, ValueError):
        return None, '参数缺失或非数值'
    return None, '未知题型'


def build_interactive(rec, call_llm_fn, extract_json_fn, vl_model=None, text_model=None):
    """为一条解题记录生成交互页。→ {'ok':True,'url':...} 或 {'ok':False,'error':...}"""
    problem = (rec.get('problem') or '').strip()
    if not problem and not rec.get('has_image'):
        return {'ok': False, 'error': '无题目内容'}
    # 判别+抽参：图片题带原图
    text = CLASSIFY_TMPL.format(problem=problem[:3000] or '（题目在图片中）')
    if rec.get('has_image'):
        from math_solver import _image_data_url
        img = _image_data_url(rec)
        content = ([{'type': 'image_url', 'image_url': {'url': img}},
                    {'type': 'text', 'text': text}] if img else text)
        raw = call_llm_fn(CLASSIFY_SYS, content, model=vl_model, temperature=0.1, max_tokens=400)
    else:
        raw = call_llm_fn(CLASSIFY_SYS, text, model=text_model, temperature=0.1, max_tokens=400)
    obj = extract_json_fn(raw)
    kind = str((obj or {}).get('kind') or 'none')
    if kind not in BUILDERS:
        return {'ok': False, 'error': '本题不属于内置交互题型（%s）' %
                str((obj or {}).get('reason') or kind)[:60]}
    params, err = _extract_params(kind, (obj or {}).get('params'))
    if err:
        return {'ok': False, 'error': err}
    try:
        data = BUILDERS[kind](params)
    except Exception as e:
        return {'ok': False, 'error': 'kernel 计算失败: %s' % str(e)[:80]}
    # 自检（同 edulab：最终步骤必须含 kernel 答案）
    if data.get('_answer') and data['_answer'] not in data['steps'][-1]['content']:
        return {'ok': False, 'error': '内部一致性自检未通过'}
    data.pop('_answer', None)

    os.makedirs(PUBLISH_DIR, exist_ok=True)
    rid = re.sub(r'[^\w.-]', '', rec['id'])
    tmp = os.path.join('/tmp', 'mi_%s.html' % rid)
    G.render_html(data, __import__('pathlib').Path(tmp))
    dest = os.path.join(PUBLISH_DIR, rid + '.html')
    os.replace(tmp, dest)
    url = '/math-interactive/%s.html' % rid
    return {'ok': True, 'url': url, 'kind': kind}


def build_random(seed, call_llm_fn=None):
    """随机出题：直接 kernel 生成（无需 LLM），返回交互页 URL。"""
    os.makedirs(PUBLISH_DIR, exist_ok=True)
    data = G.build_random_data(int(seed or 0))
    data.pop('_answer', None)
    rid = 'rnd-%d-%s' % (int(time.time()), str(int(seed or 0)))
    tmp = os.path.join('/tmp', 'mi_%s.html' % rid)
    G.render_html(data, __import__('pathlib').Path(tmp))
    os.replace(tmp, os.path.join(PUBLISH_DIR, rid + '.html'))
    return {'ok': True, 'url': '/math-interactive/%s.html' % rid}
