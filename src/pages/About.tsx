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
          <p className="eyebrow">关于词光</p>
          <h1 className="display">用詞光學英文</h1>
          <p className="lede">
            {atlas.name}收錄 {atlas.count.toLocaleString()} 個詞條與 {atlas.examples.toLocaleString()} 條例句，{atlas.illustrated.toLocaleString()} 個詞條有插畫，{recorded.toLocaleString()} 個詞條有錄音。缺少錄音時由瀏覽器朗讀。
          </p>
          <p className="lede">它免费、开源、无需注册。代码用 MIT，词库用 CC BY 4.0，谁都可以拿去用。</p>
          <div className="about-actions">
            <a className="btn btn-primary" href={REPO_URL} target="_blank" rel="noreferrer">
              <Github size={18} /> 在 GitHub 上查看
            </a>
            {atlas.kind !== "private" && <a className="btn btn-ghost" href={`${REPO_URL}/tree/main/data${ielts ? "" : "/datasets"}`} target="_blank" rel="noreferrer">
              <Database size={18} /> {ielts ? "下载词库 JSON / CSV" : "查看詞庫 JSON"}
            </a>}
          </div>
        </div>
      </header>

      <div className="about-grid">
        <section className="panel">
          <h3 className="eyebrow">为什么记得住</h3>
          <ul className="feature-list">
            <li>
              <b>先認識。</b>用釋義、例句和詞條提供的圖片理解用法。
            </li>
            <li>
              <b>再想起。</b>选义、看图补句、听音辨词、拼写，从认得走到会写。
            </li>
            <li>
              <b>刚好在快忘时重逢。</b>FSRS 是新版 Anki 用的开源记忆算法，只在你快要遗忘时安排复习。
            </li>
            <li>
              <b>分数诚实。</b>只算第一次作答。答错的词会换个题型再见一面，但不会抬高正确率。
            </li>
            <li>
              <b>进度只属于你。</b>没有账号，没有服务器，数据存在你的浏览器里，随时能导出。
            </li>
          </ul>
        </section>

        <section className="panel">
          <h3 className="eyebrow">快捷键</h3>
          <dl className="keys">
            <div>
              <dt>
                <kbd>⌘</kbd>
                <kbd>K</kbd> 或 <kbd>/</kbd>
              </dt>
              <dd>搜索任何词</dd>
            </div>
            <div>
              <dt>
                <kbd>1</kbd>–<kbd>4</kbd>
              </dt>
              <dd>选择答案</dd>
            </div>
            <div>
              <dt>
                <kbd>Enter</kbd>
              </dt>
              <dd>确认 / 继续</dd>
            </div>
            <div>
              <dt>
                <kbd>←</kbd> <kbd>→</kbd>
              </dt>
              <dd>词卡里切换上一个、下一个</dd>
            </div>
            <div>
              <dt>
                <kbd>Esc</kbd>
              </dt>
              <dd>关闭弹窗</dd>
            </div>
          </dl>
        </section>

        <section className="panel">
          <h3 className="eyebrow">内容从哪里来</h3>
          <p className="muted">{ielts
            ? "IELTS 收錄原有雅思閱讀詞彙。文字與插畫由模型製作，錄音由 ElevenLabs 合成。"
            : atlas.kind === "private"
              ? "此詞庫由本機開發環境提供。"
              : `${atlas.name}使用專案維護的試行清單，收錄台灣繁中釋義、翻譯和例句。${recorded ? "部分素材沿用 IELTS 詞庫的錄音或插畫。" : "發音使用瀏覽器朗讀。"}`}</p>
        </section>

        <section className="panel">
          <h3 className="eyebrow">给开发者</h3>
          <p className="muted">
            <code>data/word-atlas.json</code> 是 IELTS 清單，<code>data/datasets</code> 收錄多益與日常片語的清單。<code>public/atlas</code> 提供網頁使用的詞條分塊、插畫與音檔。
          </p>
          <a className="link" href={`${REPO_URL}#readme`} target="_blank" rel="noreferrer">
            阅读文档 <ArrowUpRight size={14} />
          </a>
        </section>
      </div>
      <p className="colophon">
        <Heart size={14} /> 做给每一个在背单词的人。
      </p>
    </div>
  );
}
