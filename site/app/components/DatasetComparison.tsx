import { useEffect, useState } from 'react';
import { Article, keyOf, sourceUrl } from '../lib/catalog';
import { buildRequirements, emptyDraft, framework, requirementsDraft, Requirements } from '../lib/requirements';
import { ConditionEvidence, displayValue, safeUrl } from './AttributeAssessment';
import { RequirementsForm } from './RequirementsForm';

const fields = [...framework.common, ...framework.domains.flatMap(domain => domain.fields)];
const empty = buildRequirements(emptyDraft());

type Props = {
  articles: Article[];
  requirements?: Requirements;
  saveProject: (items: Article[], requirements: Requirements) => void;
  projectLabel: string;
  apply: (requirements: Requirements) => void;
  download: (items: Article[], requirements: Requirements) => void;
};

export function DatasetComparison({articles, requirements = empty, apply, download, saveProject, projectLabel}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => requirementsDraft(requirements));
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const [response, setResponse] = useState<{request: string; articles?: Article[]; failed?: boolean}>();
  const request = JSON.stringify({keys: articles.map(keyOf), requirements});
  useEffect(() => {
    const controller = new AbortController();
    async function lookup() {
      try {
        const result = await fetch('/api/catalog/lookup', {method: 'POST', headers: {'Content-Type': 'application/json'},
          body: request, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(16000)])});
        if (!result.ok) throw new Error();
        const data = await result.json() as {articles?: Article[]};
        if (!Array.isArray(data.articles) || data.articles.some(article => !article.requirementsAssessment)) throw new Error();
        if (!controller.signal.aborted) setResponse({request, articles: data.articles});
      } catch {
        if (!controller.signal.aborted) setResponse({request, failed: true});
      }
    }
    void lookup();
    return () => controller.abort();
  }, [request, attempt]);
  const current = response?.request === request ? response : undefined;
  const candidates = articles.map(article => current?.articles?.find(item => keyOf(item) === keyOf(article)) || {...article, requirementsAssessment: undefined});
  const conditions = [...requirements.conditions].sort((a,b) => Number(b.priority === 'required') - Number(a.priority === 'required'));
  const availableFields = fields.filter(field => candidates.some(a => a.dataProfile?.attributes[field.id]));
  function save() {
    try {
      apply(buildRequirements(draft));
      setEditing(false);
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : '请检查填写的条件'); }
  }
  return <section className="dataset-comparison">
    <h2 id="dialog-title">按研究条件比较数据集</h2>
    <button className="secondary" onClick={() => {setDraft(requirementsDraft(requirements)); setError(''); setEditing(!editing);}}>
      {editing ? '取消编辑' : conditions.length ? '修改比较条件' : '添加比较条件'}</button>
    {editing && <div><RequirementsForm draft={draft} onChange={setDraft} idPrefix="compare" />
      {error && <p role="alert">{error}</p>}<button className="primary" onClick={save}>应用到当前候选</button></div>}
    {!conditions.length && current?.articles && !availableFields.length && <p>这些候选尚无结构化数据档案，可打开原文核对，或添加需要检查的条件。</p>}
    {!current && <p role="status">正在核对数据属性…</p>}
    {current?.failed && <p role="alert">暂时无法读取核验结果。 <button onClick={() => {setResponse(undefined); retry(n => n + 1);}}>重试</button></p>}
    <div className="table-scroll"><table style={{minWidth: 145 + candidates.length * 225}}>
      <thead><tr><th scope="col">比较项目</th>{candidates.map(a => <th scope="col" key={keyOf(a)}>{a.dataProfile?.name || a.titleCn || a.title}{a.dataProfile?.version && <small> · v{a.dataProfile.version}</small>}</th>)}</tr></thead>
      <tbody>
        {conditions.map(condition => {
          const field = fields.find(f => f.id === condition.field);
          return <tr key={condition.field}><th scope="row"><small>{condition.priority === 'required' ? '必须满足' : '偏好'}</small><br/>
            {field?.label || condition.field.replace(/^custom:/, '')}<br/>{displayValue(condition.value, condition.field)} {field?.unit}</th>
            {candidates.map(a => {
              const item = a.requirementsAssessment?.conditions.find(c => c.field === condition.field);
              const fallback = safeUrl(a.dataProfile?.repositoryUrl) || sourceUrl(a);
              return <td key={keyOf(a)}>{item ? <ConditionEvidence item={item} fallback={fallback} />
                : !current ? '核对中…' : <><strong>待核实</strong><p>{current.failed ? '核验服务暂不可用' : '目录中未找到当前记录'}</p>
                  {fallback && <a href={fallback} target="_blank" rel="noreferrer">前往核对 ↗</a>}</>}</td>;
            })}</tr>;
        })}
        {!conditions.length && availableFields.map(field => <tr key={field.id}><th scope="row">{field.label}</th>{candidates.map(a => {
          const fact = a.dataProfile?.attributes[field.id];
          return <td key={keyOf(a)}>{fact ? <>{displayValue(fact.years || fact.value, field.id, !!fact.years)} {fact.unit}
            {safeUrl(fact.source?.url) && <details><summary>查看依据</summary>{fact.source?.quote} <a href={safeUrl(fact.source?.url)} target="_blank" rel="noreferrer">原文 ↗</a></details>}</> : '待核实'}</td>;
        })}</tr>)}
        <tr><th scope="row">获取数据</th>{candidates.map(a => <td key={keyOf(a)}>
          {safeUrl(a.dataProfile?.repositoryUrl) ? <a href={safeUrl(a.dataProfile?.repositoryUrl)} target="_blank" rel="noreferrer">打开数据仓库 ↗</a>
            : sourceUrl(a) ? <a href={sourceUrl(a)} target="_blank" rel="noreferrer">到原文核对数据入口 ↗</a> : '待核实'}</td>)}</tr>
      </tbody></table></div>
    <button className="primary" disabled={editing} onClick={() => saveProject(candidates, requirements)}>{projectLabel}</button>
    <button className="secondary" disabled={!current?.articles} onClick={() => download(candidates, requirements)}>导出比较结果（Markdown）</button>
  </section>;
}
