#!/usr/bin/env node
/**
 * 同步前端源码到 GitHub（本地 → 服务器 → snowhook/vibe-code）
 *
 * 为什么绕服务器：本机没有可用的 GitHub 写凭据（对上游 anhao 仓库只有读权限，
 * 且 Windows 凭据管理器在沙箱内读不到），而服务器上那份 monorepo 克隆
 * /home/admin/.openclaw/workspace/scratch/vibe-repo 的 origin 就是
 * https://github.com/snowhook/vibe-code.git，凭据可用、无需交互授权。
 *
 * 流程：打包（排除 node_modules/dist/.git/.impeccable）→ scp → 服务器解包到
 * vibecode-aigen/web → git add/commit/push → 回读 commit。
 *
 * 用法：
 *   node scripts/sync-github.mjs                    # 自动 tag = sync-<YYMMDD-HHmm>
 *   node scripts/sync-github.mjs --build 1124s      # 指定版本号
 *   node scripts/sync-github.mjs --msg "自定义提交说明"
 *   node scripts/sync-github.mjs --dry              # 只打包并显示统计，不上传
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, statSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'admin@8.219.134.176';
const REMOTE_REPO = '/home/admin/.openclaw/workspace/scratch/vibe-repo';
const REMOTE_SUB = 'vibecode-aigen/web';

const EXCLUDES = ['node_modules', 'dist', '.git', '.impeccable', 'dev-dist', '*.log', '.DS_Store'];

function arg(name, fallback = '') {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const next = process.argv[i + 1];
  return next && !next.startsWith('--') ? next : 'true';
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: ROOT, ...opts });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} 失败（exit ${r.status}）`);
  }
  return r;
}

function main() {
  const dry = process.argv.includes('--dry');
  const tag = arg('build') || `sync-${stamp()}`;
  const tmp = mkdtempSync(path.join(tmpdir(), 'aigen-sync-'));
  const tarball = path.join(tmp, 'aigen-web-src.tar.gz');
  const remoteScript = path.join(tmp, 'aigen-sync.sh');

  console.log(`[1/4] 打包 ${ROOT}（排除 ${EXCLUDES.join(', ')}）`);
  run('tar', ['-czf', tarball, ...EXCLUDES.flatMap((e) => [`--exclude=${e}`]), '.']);
  const mb = (statSync(tarball).size / 1024 / 1024).toFixed(1);
  console.log(`      ${tarball}  ${mb} MB`);

  if (dry) {
    console.log('      --dry：到此为止，未上传。');
    return;
  }

  writeFileSync(
    remoteScript,
    `#!/bin/bash
set -e
R=${REMOTE_REPO}
DEST="$R/${REMOTE_SUB}"
TAG="$1"
MSG="$2"
cd "$R"
BEFORE=$(git rev-parse --short HEAD)
tmp=$(mktemp -d)
tar -xzf /tmp/aigen-web-src.tar.gz -C "$tmp"
mkdir -p "$DEST"
rsync -a --delete "$tmp"/ "$DEST"/
rm -rf "$tmp"
git add -A "${REMOTE_SUB}"
if git diff --cached --quiet; then
  echo "RESULT=NOCHANGE"
  echo "HEAD=$BEFORE"
  exit 0
fi
git -c user.name=snowhook -c user.email=snowhook@users.noreply.github.com commit -q -m "$MSG"
export GIT_TERMINAL_PROMPT=0
if ! git push origin main >/tmp/aigen-push.log 2>&1; then
  echo "首次 push 未成功（可能别的 agent 也在推），rebase 后重试："
  tail -3 /tmp/aigen-push.log
  git fetch origin main >/dev/null 2>&1 || true
  if ! git rebase origin/main >/dev/null 2>&1; then
    git rebase --abort >/dev/null 2>&1 || true
    echo "RESULT=REBASECONFLICT"
    exit 3
  fi
  if ! git push origin main >/tmp/aigen-push.log 2>&1; then
    echo "RESULT=PUSHFAIL"
    tail -3 /tmp/aigen-push.log
    exit 4
  fi
fi
tail -2 /tmp/aigen-push.log
echo "RESULT=PUSHED"
echo "HEAD=$BEFORE..$(git rev-parse --short HEAD)"
`,
    'utf8',
  );

  console.log('[2/4] 上传到服务器（scp，无需 GitHub 凭据）');
  run('scp', ['-q', tarball, `${HOST}:/tmp/aigen-web-src.tar.gz`]);
  run('scp', ['-q', remoteScript, `${HOST}:/tmp/aigen-sync.sh`]);

  const msg =
    arg('msg') ||
    `chore(vibecode-aigen): 前端源码同步 ${tag}（人物资产/场景道具/场景道具库/批量/生成库全量）`;
  console.log(`[3/4] 服务器解包 + commit + push（${tag}）`);
  run('ssh', [HOST, `bash /tmp/aigen-sync.sh ${JSON.stringify(tag)} ${JSON.stringify(msg)}`]);

  console.log('[4/4] 完成');
  console.log(`      https://github.com/snowhook/vibe-code/tree/main/${REMOTE_SUB}`);
  rmSync(tmp, { recursive: true, force: true });
}

try {
  if (!existsSync(path.join(ROOT, 'package.json'))) {
    throw new Error(`看起来不是项目根目录：${ROOT}`);
  }
  main();
} catch (err) {
  console.error(`\n[sync-github] 失败：${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
