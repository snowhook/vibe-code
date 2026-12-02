#!/usr/bin/env python3
"""vibecode-handdrawn 独立服务 — 手绘照片（2026-12-03 新建）
/api/handdrawn/* → 127.0.0.1:5108，由 nginx 分流。
风格目录来自 github.com/threerocks/hand-drawn-styles (MIT)。
生图走 token-plan qwen-image-3.0-pro，任务后台执行、前端轮询。
"""
import hmac
import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

APP = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, APP)

import hd_config
import hd_gen

TOKEN_FILE = '/home/admin/.openclaw/workspace/.secrets/footprint_token'


def write_token():
    env = os.environ.get('FOOTPRINT_TOKEN', '').strip()
    if env:
        return env
    try:
        return open(TOKEN_FILE, encoding='utf-8').read().strip()
    except OSError:
        return ''


class Handler(BaseHTTPRequestHandler):
    server_version = 'vibecode-handdrawn/1.0'

    def _send(self, obj, code=200):
        raw = json.dumps(obj, ensure_ascii=False, default=str).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_body(self):
        n = int(self.headers.get('Content-Length', 0))
        return self.rfile.read(n).decode('utf-8') if n else '{}'

    def _token_ok(self, data):
        expected = write_token()
        got = str(data.get('token', '') or self.headers.get('X-Footprint-Token', '') or '').strip()
        if not expected:
            self._send({'ok': False, 'error': 'server token not configured'}, 503)
            return False
        if not hmac.compare_digest(got, expected):
            self._send({'ok': False, 'error': 'unauthorized', 'needToken': True}, 401)
            return False
        return True

    def do_POST(self):
        path = self.path.split('?')[0]
        try:
            if path == '/api/handdrawn/styles':
                self._send({'ok': True, 'styles': [
                    {k: s[k] for k in ('id', 'name', 'blurb', 'cue', 'aliases', 'emoji',
                                        'group', 'sample')} | {'has_anchor': bool(s.get('anchor'))}
                    for s in hd_gen.STYLES]})

            elif path == '/api/handdrawn/generate':
                data = json.loads(self._read_body())
                if not self._token_ok(data):
                    return
                self._send(hd_gen.create_task(
                    str(data.get('style_id', '')), data.get('image', ''),
                    str(data.get('subject', '') or ''), bool(data.get('overlay')),
                    str(data.get('ratio', 'photo')),
                    str(data.get('provider') or 'tokenplan')))

            elif path == '/api/handdrawn/providers/save':
                data = json.loads(self._read_body())
                if not self._token_ok(data):
                    return
                self._send(hd_config.upsert(data.get('provider') or {}, data.get('id')))

            elif path == '/api/handdrawn/providers/delete':
                data = json.loads(self._read_body())
                if not self._token_ok(data):
                    return
                self._send(hd_config.remove(str(data.get('id', ''))))

            elif path == '/api/handdrawn/status':
                data = json.loads(self._read_body())
                self._send(hd_gen.task_status(str(data.get('id', ''))))

            elif path == '/api/handdrawn/history':
                self._send(hd_gen.history_list())

            elif path == '/api/handdrawn/delete':
                data = json.loads(self._read_body())
                if not self._token_ok(data):
                    return
                self._send(hd_gen.delete_task(str(data.get('id', ''))))

            elif path == '/api/handdrawn/health':
                self._send({'ok': True, 'service': 'vibecode-handdrawn',
                            'styles': len(hd_gen.STYLES), 'ts': time.time()})

            else:
                self._send({'ok': False, 'error': 'not found'}, 404)
        except Exception as e:
            import traceback
            traceback.print_exc()
            try:
                self._send({'ok': False, 'error': str(e)}, 500)
            except Exception:
                pass

    def do_GET(self):
        route = self.path.split('?')[0]
        if route == '/api/handdrawn/health':
            self._send({'ok': True, 'service': 'vibecode-handdrawn', 'ts': time.time()})
            return
        if route == '/api/handdrawn/styles':
            self._send({'ok': True, 'styles': [
                {k: s[k] for k in ('id', 'name', 'blurb', 'cue', 'aliases', 'emoji',
                                    'group', 'sample')} | {'has_anchor': bool(s.get('anchor'))}
                for s in hd_gen.STYLES]})
            return
        if route == '/api/handdrawn/providers':
            self._send({'ok': True, 'providers': hd_gen.provider_list()})
            return
        if route == '/api/handdrawn/photo':
            # 原照片回看（对比图用）；id 限安全字符，防路径穿越
            from urllib.parse import parse_qs
            tid = (parse_qs(self.path.partition('?')[2]).get('id') or [''])[0]
            import re as _re
            if not _re.fullmatch(r'hd-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}', tid):
                self.send_error(400, 'bad id')
                return
            fp = os.path.join(hd_gen.TASK_DIR, tid, 'photo.jpg')
            if not os.path.isfile(fp):
                self.send_error(404, 'no photo')
                return
            raw = open(fp, 'rb').read()
            self.send_response(200)
            self.send_header('Content-Type', 'image/jpeg')
            self.send_header('Content-Length', str(len(raw)))
            self.send_header('Cache-Control', 'max-age=86400')
            self.end_headers()
            self.wfile.write(raw)
            return
        self.send_error(405, 'Method Not Allowed')

    def log_message(self, fmt, *args):
        print('[%s] %s' % (time.strftime('%F %T'), fmt % args), flush=True)


if __name__ == '__main__':
    ThreadingHTTPServer.allow_reuse_address = True
    srv = ThreadingHTTPServer(('127.0.0.1', 5108), Handler)
    srv.daemon_threads = True
    print('vibecode-handdrawn listening 127.0.0.1:5108 styles=%d' % len(hd_gen.STYLES), flush=True)
    srv.serve_forever()
