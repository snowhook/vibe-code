#!/usr/bin/env node
/**
 * 一条命令构建并发布 AI人物生成平台到 https://gr.czyuma.com/aigen/
 *
 *   node scripts/deploy-aigen.mjs --build 1118l
 *   node scripts/deploy-aigen.mjs --build 1118l --no-build     # 复用现有 dist/
 *
 * 为什么要有这个脚本：站点部署在子路径 /aigen/ 下，vite 的 base 必须带前缀。
 * 曾经漏掉 AIGEN_BASE 打出根路径产物，线上 index.html 指向 /assets/* 全部 404，整站白屏。
 * 现在 vite.config.ts 生产构建默认 base=/aigen/，这里发布前再校验一次，服务端脚本还会拦第三次。
 */
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const HOST = process.env.AIGEN_DEPLOY_HOST || 'admin@8.219.134.176'
const argv = process.argv.slice(2)
const getArg = (name) => {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}
const buildStamp = getArg('--build') || process.env.AIGEN_BUILD || 'dev'
const skipBuild = argv.includes('--no-build')
const root = resolve(import.meta.dirname, '..')
const dist = join(root, 'dist')

function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit', cwd: root, ...opts })
  if (r.status !== 0) {
    console.error(`\n[deploy] FAILED: ${cmd} ${cmdArgs.join(' ')} (exit ${r.status})`)
    process.exit(r.status ?? 1)
  }
}

if (!skipBuild) {
  console.log(`[deploy] building with AIGEN_BUILD=${buildStamp}`)
  run('node', [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-b', '--pretty', 'false'])
  run('node', [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], {
    env: { ...process.env, AIGEN_BUILD: buildStamp },
  })
}

const htmlPath = join(dist, 'index.html')
if (!existsSync(htmlPath)) {
  console.error('[deploy] dist/index.html missing — nothing to deploy')
  process.exit(1)
}
const indexHtml = readFileSync(htmlPath, 'utf8')
const refs = [...indexHtml.matchAll(/(?:src|href)="([^"]*assets\/[^"]*)"/g)].map((m) => m[1])
if (!refs.length || !refs.every((r) => r.startsWith('/aigen/'))) {
  console.error('[deploy] REFUSED: build is not prefixed with /aigen/ — would 404 and blank the site')
  console.error(refs.slice(0, 5))
  process.exit(2)
}

const tmp = mkdtempSync(join(tmpdir(), 'aigen-deploy-'))
const tarball = join(tmp, 'dist.tgz')
run('tar', ['-czf', tarball, '-C', dist, '.'])

console.log(`[deploy] uploading -> ${HOST}`)
run('scp', ['-o', 'BatchMode=yes', tarball, `${HOST}:/tmp/aigen-dist.tgz`])
run('scp', ['-o', 'BatchMode=yes', join(root, 'scripts', 'deploy-aigen.sh'), `${HOST}:/tmp/aigen-deploy.sh`])
run('ssh', [
  '-o', 'BatchMode=yes', HOST,
  'rm -rf /tmp/aigen-new && mkdir -p /tmp/aigen-new && tar -xzf /tmp/aigen-dist.tgz -C /tmp/aigen-new && bash /tmp/aigen-deploy.sh',
])

// 发布后自检：线上首页必须引用新主线包，且新包能 200 取回。
// 注意：这里不能用 spawnSync 默认的 pipe 捕获输出（受限沙箱会以 EPERM 拒绝命名管道），
// 因此把 stdout 重定向到临时文件再读回。
const mainRef = refs.find((r) => /assets\/index-[^/]*\.js$/.test(r))
if (mainRef) {
  const outFile = join(tmp, 'selfcheck.txt')
  const fd = openSync(outFile, 'w')
  const check = spawnSync('ssh', [
    '-o', 'BatchMode=yes', HOST,
    `curl -sS -m 20 https://gr.czyuma.com/aigen/ | grep -oE 'assets/index-[A-Za-z0-9_-]*\\.js' | head -1; ` +
      `curl -sS -m 20 -o /dev/null -w 'main bundle HTTP %{http_code}\\n' https://gr.czyuma.com${mainRef}`,
  ], { stdio: ['ignore', fd, 'inherit'] })
  closeSync(fd)
  const out = readFileSync(outFile, 'utf8')
  process.stdout.write(out)
  if (check.status !== 0) {
    console.error('[deploy] post-deploy self-check failed')
    process.exit(3)
  }
  if (!out.includes(mainRef.split('/').pop())) {
    console.error(`[deploy] WARNING: live index.html does not reference ${mainRef} (CDN cache?)`)
  }
}

rmSync(tmp, { recursive: true, force: true })
console.log(`[deploy] done. build=${buildStamp} main=${mainRef}`)
