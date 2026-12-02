#!/usr/bin/env bash
# 服务端落地脚本：把 /tmp/aigen-new/ 里解开的构建产物发布到 nginx 站点目录。
# 只覆盖 index.html 与 assets/*，保留 data/、img->、thumbs-> 等站点既有内容。
# 用法（在服务器上）：bash /tmp/aigen-deploy.sh
set -u
D=/usr/share/nginx/html/aigen
STAGE=/tmp/aigen-new

if [ ! -f "$STAGE/index.html" ]; then
  echo "STAGE MISSING: $STAGE/index.html"
  exit 1
fi
# 硬性防线：产物必须指向子路径 /aigen/assets/，否则整站白屏（绝对根路径 404）
if ! grep -q 'src="/aigen/assets/' "$STAGE/index.html"; then
  echo "REFUSED: staged index.html does not use /aigen/assets/ — aborting deploy"
  grep -oE '(src|href)="[^"]*assets/[^"]*"' "$STAGE/index.html" | head -3
  exit 2
fi

cp "$STAGE/index.html" "$D/index.html" || { echo "CP-INDEX-FAILED"; exit 3; }
mkdir -p "$D/assets"
cp -f "$STAGE"/assets/* "$D/assets/" || { echo "CP-ASSETS-FAILED"; exit 4; }

echo "deployed index.html ->"
grep -oE 'src="[^"]*assets/[^"]*"' "$D/index.html"
echo "assets on disk: $(ls "$D/assets" | wc -l)"
