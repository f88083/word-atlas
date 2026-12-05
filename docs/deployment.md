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

倉庫帶有 `.github/workflows/pages.yml`。在倉庫 Settings → Pages 選擇 “GitHub Actions”，然後手動運行 “Deploy to GitHub Pages”。

## 體積

插畫與音頻合計約數百 MB。建議在 CDN 後部署，或按需只發佈 `thumb/` 和部分音頻。
