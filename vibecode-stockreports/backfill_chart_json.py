#!/usr/bin/env python3
"""旧报告回填图表 sidecar JSON：从已生成的报告 HTML 表格反向提取结构化数据。
规则：能匹配到「年份」历史表才生成；否则跳过（前端 chart=false 不显示按钮）。
用法: python3 backfill_chart_json.py [--apply]
"""
import glob
import html as H
import json
import os
import re
import sys

DIR = '/home/admin/apps/vibecode-stockreports/data/stock-reports'
PUB = '/usr/share/nginx/html/stock-reports'


def yi(s):
    s = str(s).replace(',', '').strip()
    try:
        if '亿' in s:
            return float(s.replace('亿', ''))
        if '万' in s:
            return round(float(s.replace('万', '')) / 10000, 4)
        return float(s) if s not in ('—', '-', '') else None
    except ValueError:
        return None


def pct(s):
    s = str(s).replace('%', '').replace('+', '').strip()
    try:
        return float(s)
    except ValueError:
        return None


def num(s):
    s = re.sub(r'[^\d.\-]', '', str(s))
    try:
        return float(s) if s not in ('', '-', '.') else None
    except ValueError:
        return None


def tables(s):
    out = []
    for t in re.findall(r'<table.*?</table>', s, re.S):
        rows = []
        for r in re.findall(r'<tr[^>]*>(.*?)</tr>', t, re.S):
            cells = [H.unescape(re.sub(r'<[^>]+>', '', c)).strip()
                     for c in re.findall(r'<t[hd][^>]*>(.*?)</t[hd]>', r, re.S)]
            if cells:
                rows.append(cells)
        out.append(rows)
    return out


def backfill(fp):
    raw = open(fp, encoding='utf-8').read()
    name_m = re.search(r'<h1[^>]*>\s*(.{1,60}?)\s*[（(]\w+[)）]', raw)
    code = os.path.basename(fp).split('_')[0]
    name = name_m.group(1).strip() if name_m else code
    is_hk = '币种:港元' in raw or '币种：港元' in raw
    unit = '亿港元' if is_hk else '亿元'
    cur = 'HK$' if is_hk else '¥'
    tb = tables(raw)

    yearly = scen = score = zones = summ = quarter = None
    for rows in tb:
        if not rows:
            continue
        h = rows[0]
        if h[:2] == ['年份', '营收']:
            yearly = rows[1:]
        elif h[:2] == ['情景', '折现率']:
            scen = rows[1:]
        elif h[:2] == ['维度', '权重']:
            score = rows[1:]
        elif h[:2] == ['区间', '价格']:
            zones = rows[1:]
        elif h[:2] == ['项目', '结论']:
            summ = rows[1:]
        elif h[:2] == ['报告期', '营收']:
            quarter = rows[1] if len(rows) > 1 else None

    if not yearly:
        return None

    yrs = []
    for r in yearly:
        if len(r) < 9:
            continue
        yrs.append({'year': re.sub(r'\D', '', r[0])[:4] or r[0],
                    'revenue': yi(r[1]), 'rev_yoy': pct(r[2]),
                    'profit': yi(r[3]), 'prof_yoy': pct(r[4]),
                    'gross': pct(r[5]), 'netm': pct(r[6]),
                    'roe': pct(r[7]), 'debt': pct(r[8])})
    if not yrs:
        return None

    S = {r[0]: r[1] for r in (summ or []) if len(r) >= 2}
    mpv = re.findall(r'[\d.]+', S.get('当前价格', ''))
    price = float(mpv[0]) if mpv else None
    mv = re.split(r'\s*/\s*', S.get('总市值 / PE / PB', ''))
    pe = pct(mv[1]) if len(mv) > 1 else None
    pb = pct(mv[2]) if len(mv) > 2 else None
    tmmv = yi(mv[0]) if mv else None

    scens = []
    for r in (scen or []):
        if len(r) < 6:
            continue
        scens.append({'label': r[0], 'discount': pct(r[1]), 'growth': r[2],
                      'terminal': pct(r[3]), 'value': num(r[4]), 'margin': pct(r[5])})
    scores = []
    total = None
    for r in (score or []):
        if len(r) < 4:
            continue
        if '合计' in r[0]:
            total = pct(r[3])
        else:
            scores.append({'dim': r[0], 'weight': pct(r[1]), 'score': pct(r[2])})

    z = {}
    for r in (zones or []):
        if len(r) < 2:
            continue
        v = re.findall(r'[\d.]+', r[1])
        if r[0].startswith('深度低估') and v:
            z['pes'] = float(v[0])
        elif r[0] == '合理偏低' and len(v) >= 1:
            z['neu'] = float(v[-1])
        elif r[0] == '高估区' and v:
            z['opt'] = float(v[0])

    q = None
    if quarter and len(quarter) >= 6:
        q = {'period': quarter[0], 'revenue': yi(quarter[1]), 'rev_yoy': pct(quarter[2]),
             'profit': yi(quarter[3]), 'prof_yoy': pct(quarter[4]), 'gross': pct(quarter[5])}

    fcf = None
    m = re.match(r'([\d.]+)亿?\(([\d\-]+)\)', S.get('自由现金流', ''))
    if m:
        fcf = {'date': m.group(2), 'fcf': float(m.group(1)), 'op_cf': None, 'capex': None}

    return {
        'code': code, 'name': name, 'market': 'HK' if is_hk else 'A',
        'currency': cur, 'unit': unit,
        'gen_time': S.get('报告生成时间', ''), 'price': price,
        'rating': S.get('投资评级', '').strip(),
        'pe': pe, 'pb': pb, 'total_mv': tmmv, 'fcf': fcf,
        'years': yrs, 'quarter': q, 'scenarios': scens,
        'scores': {'total': total, 'items': scores}, 'zones': z,
        'backfilled': True,
    }


def main():
    apply = '--apply' in sys.argv
    ok = skip = 0
    for fp in sorted(glob.glob(os.path.join(DIR, '*.html'))):
        out = os.path.join(DIR, os.path.basename(fp)[:-5] + '.json')
        if os.path.exists(out):
            ok += 1
            continue
        try:
            chart = backfill(fp)
        except Exception as e:
            print('ERR', os.path.basename(fp), type(e).__name__, str(e)[:80])
            skip += 1
            continue
        if not chart:
            print('SKIP(无年份表)', os.path.basename(fp))
            skip += 1
            continue
        if apply:
            with open(out, 'w', encoding='utf-8') as f:
                json.dump(chart, f, ensure_ascii=False)
            try:
                os.makedirs(PUB, exist_ok=True)
                import shutil
                shutil.copy2(out, os.path.join(PUB, os.path.basename(out)))
                os.chmod(os.path.join(PUB, os.path.basename(out)), 0o755)
            except Exception as e:
                print('publish fail', e)
        print('OK ', os.path.basename(out), '| %s %s | yrs=%d scen=%d scores=%d' %
              (chart['market'], chart['name'], len(chart['years']),
               len(chart['scenarios']), len(chart['scores']['items'])))
        ok += 1
    print('done ok=%d skip=%d apply=%s' % (ok, skip, apply))


if __name__ == '__main__':
    main()
