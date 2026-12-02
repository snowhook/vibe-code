import fs from 'node:fs'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const MIME: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

// 开发与预览时：
// 1. 直接挂载仓库根目录下的 data/、thumbs/、img/，避免拷贝 6.8 GB 素材
// 2. 提供 /api/proxy 同源转发接口，解决 DashScope (Qwen) / 火山方舟 (Doubao) 官方接口的浏览器 CORS 限制
// 3. 本地不存在的素材（/thumbs/ /img/ /om-library/ /footprint-images/）回落到线上 gr.czyuma.com 拉取
// 4. /api/* （除 /api/proxy）桥接到门户 KV API（/api/load /api/save /api/footprint/upload）
const REMOTE_BASE = process.env.AIGEN_REMOTE || 'https://gr.czyuma.com'

async function remoteFetch(decoded: string): Promise<Response> {
  // 原生图库素材在线上位于旧模块目录 /ai-pose/ 下（服务器同一份文件），回落时映射
  const modScoped = decoded.startsWith('/thumbs/') || decoded.startsWith('/img/')
  const url = REMOTE_BASE + (modScoped ? '/ai-pose' : '') + encodeURI(decoded)
  return fetch(url, { headers: { Referer: REMOTE_BASE + '/' } })
}

function localAssetsAndProxyPlugin(): Plugin {
  const rootDir = import.meta.dirname
  const prefixes = ['/data/', '/thumbs/', '/img/', '/om-library/', '/footprint-images/', '/pose-out/', '/og-cover.jpg', '/robots.txt', '/sitemap.xml']
  const remoteFallbackPrefixes = ['/thumbs/', '/img/', '/om-library/', '/footprint-images/', '/pose-out/']

  const handleProxy = async (req: any, res: any) => {
    try {
      const targetUrl = req.headers['x-target-url'] as string | undefined
      if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
        res.statusCode = 400
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ error: { message: 'Missing or invalid x-target-url header' } }))
        return
      }

      const chunks: Buffer[] = []
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      }
      const rawBody = Buffer.concat(chunks)

      const forwardHeaders: Record<string, string> = {}
      const contentType = req.headers['content-type']
      if (contentType) forwardHeaders['Content-Type'] = contentType
      const auth = req.headers['authorization']
      if (auth) forwardHeaders['Authorization'] = auth
      const googKey = req.headers['x-goog-api-key']
      if (googKey) forwardHeaders['x-goog-api-key'] = googKey as string
      const dashAsync = req.headers['x-dashscope-async']
      if (dashAsync) forwardHeaders['X-DashScope-Async'] = dashAsync as string

      const upstream = await fetch(targetUrl, {
        method: req.method || 'POST',
        headers: forwardHeaders,
        body: rawBody.length > 0 ? rawBody : undefined,
      })

      res.statusCode = upstream.status
      const upType = upstream.headers.get('content-type') || 'application/json; charset=utf-8'
      res.setHeader('Content-Type', upType)
      const ab = await upstream.arrayBuffer()
      res.end(Buffer.from(ab))
    } catch (err: any) {
      res.statusCode = 502
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: { message: err?.message || 'Proxy request failed' } }))
    }
  }

  const handleRemoteApi = async (req: any, res: any) => {
    try {
      const url = (req.url || '').split('?')[0]
      const qs = (req.url || '').includes('?') ? (req.url as string).slice((req.url as string).indexOf('?')) : ''
      const target = REMOTE_BASE + url + qs
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      const rawBody = Buffer.concat(chunks)
      const headers: Record<string, string> = {}
      const ct = req.headers['content-type']
      if (ct) headers['Content-Type'] = ct
      const upstream = await fetch(target, {
        method: req.method || (rawBody.length ? 'POST' : 'GET'),
        headers,
        body: rawBody.length ? rawBody : undefined,
      })
      res.statusCode = upstream.status
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8')
      const ab = await upstream.arrayBuffer()
      res.end(Buffer.from(ab))
    } catch (err: any) {
      res.statusCode = 502
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ ok: false, error: err?.message || 'Remote API failed' }))
    }
  }

  const serve = (req: any, res: any, next: any) => {
    const rawUrl = (req.url || '').split('?')[0]
    if (rawUrl === '/api/proxy') {
      void handleProxy(req, res)
      return
    }
    if (rawUrl.startsWith('/api/')) {
      void handleRemoteApi(req, res)
      return
    }
    const decoded = decodeURIComponent(rawUrl)
    if (!prefixes.some((p) => decoded === p || decoded.startsWith(p))) {
      return next()
    }
    const filePath = path.join(rootDir, decoded)
    if (!filePath.startsWith(rootDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      // 本地缺失的素材回落到线上（开发机不拷贝 6.8GB 图片）
      if (remoteFallbackPrefixes.some((p) => decoded.startsWith(p))) {
        void remoteFetch(decoded).then(async (up) => {
          if (!up.ok) {
            res.statusCode = up.status
            return res.end()
          }
          res.statusCode = 200
          res.setHeader('Content-Type', up.headers.get('content-type') || 'application/octet-stream')
          res.setHeader('Cache-Control', 'public, max-age=3600')
          res.end(Buffer.from(await up.arrayBuffer()))
        }).catch(() => {
          res.statusCode = 502
          res.end()
        })
        return
      }
      return next()
    }
    const ext = path.extname(filePath).toLowerCase()
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream')
    res.setHeader('Cache-Control', 'public, max-age=3600')
    fs.createReadStream(filePath).pipe(res)
  }

  return {
    name: 'local-assets-and-proxy-plugin',
    configureServer(server) {
      server.middlewares.use(serve)
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve)
    },
  }
}

// 本地 ComfyUI 同源代理：浏览器请求 /comfy/* → ComfyUI（默认 Desktop 端口 8000）
// 这样无需修改 ComfyUI 的 --enable-cors-header 白名单。可用环境变量 COMFYUI_URL 指定其他地址。
const COMFYUI_URL = process.env.COMFYUI_URL || 'http://127.0.0.1:8000'
const comfyProxy = {
  '/comfy': {
    target: COMFYUI_URL,
    changeOrigin: true,
    ws: true,
    rewrite: (p: string) => p.replace(/^\/comfy/, '') || '/',
    configure: (proxy: any) => {
      // ComfyUI 对带 Origin 的跨源请求做校验，代理转发时去掉浏览器 Origin，按同源请求处理
      proxy.on('proxyReq', (proxyReq: any) => proxyReq.removeHeader('origin'))
      proxy.on('proxyReqWs', (proxyReq: any) => proxyReq.removeHeader('origin'))
    },
  },
}

// 生产构建默认部署在子路径 /aigen/（https://gr.czyuma.com/aigen/）：base 必须是绝对子路径，
// 否则 index.html 会指向根级 /assets/*，线上全部 404、整页白屏。本地 dev 仍用 '/'。
// 要部署到别的子路径或根路径时显式传 AIGEN_BASE（例如 AIGEN_BASE=/ 打包给根站用）。
export default defineConfig(({ command }) => ({
  base: process.env.AIGEN_BASE || (command === 'build' ? '/aigen/' : '/'),
  // 测试期口令内置（env 缺失时自动读本机备份文件，杜绝忘设 env 打出无 token 包）
  define: { __AIGEN_WRITE_TOKEN__: JSON.stringify(process.env.AIGEN_WRITE_TOKEN || (() => { try { return String(require('node:fs').readFileSync('D:/DSH/server-backup/footprint_token.txt', 'utf8')).trim() } catch { return '' } })() || ''), __AIGEN_BUILD__: JSON.stringify((process.env.AIGEN_BUILD || 'dev').trim()) },
  publicDir: false,
  plugins: [
    localAssetsAndProxyPlugin(),
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'tanstack-vendor', test: /node_modules[\\/]@tanstack[\\/]/ },
            { name: 'ui-vendor', test: /node_modules[\\/](radix-ui|@radix-ui|lucide-react|sonner)[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: comfyProxy,
  },
  preview: {
    proxy: comfyProxy,
  },
}))
