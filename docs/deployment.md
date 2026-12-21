# 部署 / Deployment

`npm run build` 生成純靜態站點 `dist/`，可以放到任何靜態托管（Nginx、Cloudflare Pages、Vercel、GitHub Pages）。

## 子路徑

```bash
ATLAS_BASE=/words/ npm run build
```

## Nginx 示例

```nginx
location ^~ /words/ {
    alias /var/www/word-atlas/;
    try_files $uri $uri/ /words/index.html;
    expires 7d;
}
```

## GitHub Pages

發布倉庫帶有 `.github/workflows/pages.yml`。在倉庫 Settings → Pages 選擇 “GitHub Actions”，推送至 `main` 分支時會自動建置及部署網站。需要重新部署時，也可手動運行工作流程。

## 體積

插畫與音頻合計約數百 MB。建議在 CDN 後部署，或按需只發佈 `thumb/` 和部分音頻。
