import { Article, keyOf, reasonText, sourceUrl, repositoryUrlOf } from "../lib/catalog";
import { Icon } from "./Icon";
import { AttributeAssessment } from "./AttributeAssessment";

export function PaperCard({
  a,
  index,
  compare,
  saved,
  setSelected,
  toggleCompare,
  toggleSaved,
  research,
}: {
  a: Article;
  index: number;
  compare: string[];
  saved: string[];
  setSelected: (a: Article) => void;
  toggleCompare: (a: Article) => void;
  toggleSaved: (a: Article) => void;
  research: boolean;
}) {
  const key = keyOf(a);
  const repoUrl = repositoryUrlOf(a);
  return (
    <article className={`paper${compare.includes(key) ? " is-compared" : ""}`} key={key}>
      <span className="paper-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
      <div className="paper-body">
        <div className="paper-top">
          {a.journal && <span className="journal">{a.journal}</span>}
          {a.publishDate && <time>{a.publishDate}</time>}
        </div>
        <button className="paper-title" onClick={() => setSelected(a)}>
          {a.titleCn || a.title}
        </button>
        {a.titleCn && a.title && a.title !== a.titleCn && (
          <p className="paper-title-en" title={a.title}>{a.title}</p>
        )}
        {a.authors && <p className="paper-authors" title={a.authors}>{a.authors}</p>}
        {(a.interpretationCn || a.abstract) && (
          <p className="paper-abstract">{a.interpretationCn || a.abstract}</p>
        )}
        {a.evidence && (
          <details className="evidence">
            <summary><span>原文摘录</span></summary>
            <p>{a.evidence.text}</p>
          </details>
        )}
        {research && reasonText(a.reason) && <p className="reason"><strong>推荐依据：</strong>{reasonText(a.reason)}</p>}
        <AttributeAssessment assessment={a.requirementsAssessment} fallback={sourceUrl(a)} compact />
        <div className="paper-bottom">
          <div className="tags">
            {a.Subject && <span>{a.Subject}</span>}
            {a.dataProfile && <span>含数据档案</span>}
            {!a.abstract && !a.interpretationCn && <span className="tag-muted">仅标题线索</span>}
          </div>
          <div className="paper-actions">
            {repoUrl && (
              <a href={repoUrl} target="_blank" rel="noreferrer" aria-label={`访问数据仓库：${a.title}`}>
                数据仓库 <Icon name="link" />
              </a>
            )}
            {sourceUrl(a) && (
              <a href={sourceUrl(a)} target="_blank" rel="noreferrer" aria-label={`查看原文：${a.title}`}>
                原文 <Icon name="link" />
              </a>
            )}
            <button
              aria-pressed={compare.includes(key)}
              onClick={() => toggleCompare(a)}
            >
              {compare.includes(key) ? "已选比较" : "＋ 比较"}
            </button>
            <button
              className={saved.includes(key) ? "is-saved" : ""}
              aria-label={`${saved.includes(key) ? "移出" : "加入"}文献库：${a.title}`}
              aria-pressed={saved.includes(key)}
              onClick={() => toggleSaved(a)}
            >
              <Icon name={saved.includes(key) ? "check" : "bookmark"} />
              <span>{saved.includes(key) ? "已收藏" : "加入文献库"}</span>
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
