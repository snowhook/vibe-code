# vibecode-handdrawn — 手绘照片

上传照片 → 23 种已验证手绘画风（配方来自 [threerocks/hand-drawn-styles](https://github.com/threerocks/hand-drawn-styles)，MIT）→ qwen-image 生成手绘作品。

- 端口：`127.0.0.1:5108`；nginx 前缀分流 `/api/handdrawn/`（conf: gr.czyuma.com.conf）
- systemd：`vibecode-handdrawn.service`（User=admin，Restart=always/3s，日志 /var/log/vibecode-handdrawn.log）
- 前端：`/usr/share/nginx/html/handdrawn.html`（门户模块 id `m_handdrawn`）
- 数据（服务器本地，不入库）：`data/tasks/`（任务索引+原照片，保留 200 条）、`data/anchors/`（4 款画风锚点图）
- 静态：`/usr/share/nginx/html/handdrawn-samples/`（23 张风格样例 webp 缩略图，SHA256 校验自上游下载）、`handdrawn-out/`（生成成品 PNG）
- 画风目录：`skills/hand-drawn-styles/styles.json`（23 款完整配方，STYLES.md 提取）+ `overlay.txt`（附录A 实拍纸感增强层）
- 生图：token-plan `qwen-image-3.0-pro`（multimodal-generation 端点）；key 运行时读 `~/.openclaw/openclaw.json`，不在代码/仓库中
- 接口：GET `/api/handdrawn/{styles,health,photo?id=}`；POST `/api/handdrawn/{generate,status,history,delete}`（generate/delete 需门户口令，其余免鉴权并已入页面守卫 READONLY 白名单）

改动后只重启本服务：`sudo systemctl restart vibecode-handdrawn`（生图任务在途时勿重启，重启会把 queued/generating 标记为可重试失败）。
