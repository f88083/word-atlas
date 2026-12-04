# 词库格式 / Dataset format

## `data/word-atlas.json`

一个数组，按学习路线排序（CEFR 由易到难，同级内打散话题）。每个词条：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | URL 安全的唯一标识，同时是媒体文件名，例如 `principle`、`day-off` |
| `w` | string | 词头 |
| `uk` / `us` | string | 英式 / 美式 IPA，带斜杠 |
| `senses` | `{pos, zh, en}[]` | 1–3 个义项：词性、中文释义、简明英文释义 |
| `ex` | `{en, zh}[]` | 两条原创例句：`ex[0]` 日常短句，`ex[1]` 雅思语境长句 |
| `col` | string[] | 常用搭配，格式 `english｜中文` |
| `fam` | string[] | 词族，格式 `word (pos)` |
| `syn` / `ant` | string[] | 近义 / 反义 |
| `tip` | string | 一条中文用法或辨析提示 |
| `cefr` | `A1`…`C2` | 估计难度 |
| `topic` | string | 19 个话题之一：education, work, technology, science, environment, health, society, government, economy, media, arts, travel, city, nature, daily, emotion, thinking, sport, history |
| `note` | string | 可选：用法提醒（冒犯性、过时用法、拼写说明等） |

## `data/word-atlas.csv`

同样内容的表格版，多值字段用 ` | `、` ; ` 或 `, ` 连接，UTF-8 编码。

## 网页数据 `public/atlas/`

- `catalog.json` 列出固定詞庫 ID 與索引位置。IELTS 為 `word-atlas-open`，多益為 `toeic`，日常片語為 `daily-phrases`。
- 各庫的 `index.json` 包含 `version` 與 `entriesPath`。`words` 中每列為 `[id, word, zh, ipa, cefrIndex, topicIndex, media]`，未分級使用 `-1`。素材位元 `1` 代表插畫，`2` 代表英音，`4` 代表美音，`8` 與 `16` 分別代表第一、第二句例句錄音。
- `entriesPath` 指向該庫的 `versions/<version>/entries/`。每塊 100 筆，第 `n` 塊對應索引的第 `n*100` 至 `n*100+99` 列。原本的 `atlas/entries/` 提供舊版 App 使用。
- `img/<id>.webp`（512px）、`thumb/<id>.webp`（256px）。
- `audio/uk/<id>.mp3`、`audio/us/<id>.mp3`、`audio/ex/<id>.mp3`（`ex[0]` 的朗读）。

媒体覆盖情况以 `index.json` 的位标记为准，不要假设每个词都有全部文件。

## 維護多益與日常片語

在 `data/public-datasets.json` 維護正式詞庫的 ID、選單名稱與索引位置。前端、資料建置和公開版打包共用這份定義。`public/atlas/catalog.json` 由資料建置產生。正式詞庫增減時，也要更新 `scripts/check-atlas.mjs` 的獨立驗收清單。

修改 `data/datasets/toeic.json` 或 `data/datasets/daily-phrases.json`，每筆至少要有英文詞頭、釋義，以及英文與繁中例句。分級、主題、音標和素材可省略。只要義項相同，修訂文字可以保留詞條 ID。更換義項時需使用新 ID。

透過 `media` 明確引用 `public/atlas` 下的圖片或音檔。單字錄音須符合讀音，借用既有例句錄音時英文原句必須完全相同。更換圖片或錄音時使用新檔名並更新引用，可在檔名加內容雜湊。IELTS 的原有素材沿用既有路徑，也可在來源詞條用 `media` 覆寫。缺少錄音時由瀏覽器朗讀。

修改清單後執行 `npm run build:datasets`。命令會依索引、文字、順序或素材引用的變動遞增該庫版本，並保留已產出的版本分塊。清單、目錄、索引、分塊與新增的素材一併納入版本控制。

用 `npm run build:datasets -- --check` 驗證產物是否與清單一致，再執行 `npm run check:atlas` 與 `npm run build`。正式版打包使用已產出的資料，這些命令可以在沒有本機 forge 的專案副本執行。只有從 forge 重新匯入 IELTS 時才使用 `npm run build:atlas`。

## 授权

CC BY 4.0，署名 “Word Atlas contributors”。见 [CONTENT_LICENSE.md](../CONTENT_LICENSE.md)。
