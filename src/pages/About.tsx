import { ArrowUpRight, Database, Github, Heart } from "lucide-react";
import { useAtlas } from "../atlas/context";
import { IELTS_ID } from "../atlas/datasets";
import { REPO_URL } from "../config";

const BASE = import.meta.env.BASE_URL;

export function About() {
  const atlas = useAtlas();
  const ielts = atlas.id === IELTS_ID;
  const recorded = atlas.words.filter((word) => word.media & 30).length;
  return (
    <div className="page about">
      <header className="about-hero">
        <img src={`${BASE}brand/og.webp`} alt="" />
        <div>
          <p className="eyebrow">關於詞光</p>
          <h1 className="display">用詞光學英文</h1>
          <p className="lede">
            {atlas.name}收錄 {atlas.count.toLocaleString()} 個詞條與 {atlas.examples.toLocaleString()} 條例句，{atlas.illustrated.toLocaleString()} 個詞條有插畫，{recorded.toLocaleString()} 個詞條有錄音。缺少錄音時由瀏覽器朗讀。
          </p>
          <p className="lede">它免費、開源、無需註冊。程式碼用 MIT，詞庫用 CC BY 4.0，誰都可以拿去用。</p>
          <div className="about-actions">
            <a className="btn btn-primary" href={REPO_URL} target="_blank" rel="noreferrer">
              <Github size={18} /> 在 GitHub 上檢視
            </a>
            {atlas.kind !== "private" && <a className="btn btn-ghost" href={`${REPO_URL}/tree/main/data${ielts ? "" : "/datasets"}`} target="_blank" rel="noreferrer">
              <Database size={18} /> {ielts ? "下載詞庫 JSON / CSV" : "檢視詞庫 JSON"}
            </a>}
          </div>
        </div>
      </header>

      <div className="about-grid">
        <section className="panel">
          <h3 className="eyebrow">為甚麼記得住</h3>
          <ul className="feature-list">
            <li>
              <b>先認識。</b>用釋義、例句和詞條提供的圖片理解用法。
            </li>
            <li>
              <b>再想起。</b>選義、看圖補句、聽音辨詞、拼寫，從認得走到會寫。
            </li>
            <li>
              <b>剛好在快忘時重逢。</b>FSRS 是新版 Anki 用的開源記憶演算法，只在你快要遺忘時安排複習。
            </li>
            <li>
              <b>分數誠實。</b>只算第一次作答。答錯的詞會換個題型再見一面，但不會抬高正確率。
            </li>
            <li>
              <b>進度只屬於你。</b>沒有帳號，沒有伺服器，資料存在你的瀏覽器裡，隨時能匯出。
            </li>
          </ul>
        </section>

        <section className="panel">
          <h3 className="eyebrow">快捷鍵</h3>
          <dl className="keys">
            <div>
              <dt>
                <kbd>⌘</kbd>
                <kbd>K</kbd> 或 <kbd>/</kbd>
              </dt>
              <dd>搜尋任何詞</dd>
            </div>
            <div>
              <dt>
                <kbd>1</kbd>–<kbd>4</kbd>
              </dt>
              <dd>選擇答案</dd>
            </div>
            <div>
              <dt>
                <kbd>Enter</kbd>
              </dt>
              <dd>確認 / 繼續</dd>
            </div>
            <div>
              <dt>
                <kbd>←</kbd> <kbd>→</kbd>
              </dt>
              <dd>詞卡里切換上一個、下一個</dd>
            </div>
            <div>
              <dt>
                <kbd>Esc</kbd>
              </dt>
              <dd>關閉彈窗</dd>
            </div>
          </dl>
        </section>

        <section className="panel">
          <h3 className="eyebrow">內容從哪裡來</h3>
          <p className="muted">{ielts
            ? "IELTS 收錄原有雅思閱讀詞彙。文字與插畫由模型製作，錄音由 ElevenLabs 合成。"
            : atlas.kind === "private"
              ? "此詞庫由本機開發環境提供。"
              : `${atlas.name}使用專案維護的試行清單，收錄台灣繁中釋義、翻譯和例句。${recorded ? "部分素材沿用 IELTS 詞庫的錄音或插畫。" : "發音使用瀏覽器朗讀。"}`}</p>
        </section>

        <section className="panel">
          <h3 className="eyebrow">給開發者</h3>
          <p className="muted">
            <code>data/word-atlas.json</code> 是 IELTS 清單，<code>data/datasets</code> 收錄多益與日常片語的清單。<code>public/atlas</code> 提供網頁使用的詞條分塊、插畫與音檔。
          </p>
          <a className="link" href={`${REPO_URL}#readme`} target="_blank" rel="noreferrer">
            閱讀文檔 <ArrowUpRight size={14} />
          </a>
        </section>
      </div>
      <p className="colophon">
        <Heart size={14} /> 做給每一個在背單詞的人。
      </p>
    </div>
  );
}
