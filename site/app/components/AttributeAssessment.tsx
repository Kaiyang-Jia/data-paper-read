import { Assessment, DataProfile, framework } from '../lib/requirements';

export function displayValue(value: unknown, field: string, discrete = false): string {
  if (Array.isArray(value)) return value.join(field.endsWith('coverage_years') && !discrete ? '–' : '、');
  return typeof value === 'number' || typeof value === 'string' ? String(value) : '';
}

export function safeUrl(value?: string) {
  try {
    const url = new URL(value || '');
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

export type Judgement = Assessment['conditions'][number];
export function ConditionEvidence({item, fallback}: {item: Judgement; fallback?: string}) {
  const url = safeUrl(item.source?.url);
  const actual = displayValue(item.actual, item.field, item.discreteYears);
  return <div className={`condition-result ${item.status}`}>
    <strong>{item.status === 'match' ? '符合' : item.status === 'mismatch' ? '不符合' : '待核实'}</strong>
    {actual && <p>{actual} {item.unit}</p>}
    {item.status === 'unknown' && <p>{item.reason}</p>}
    {url && item.source?.quote ? <details><summary>查看依据</summary><blockquote>{item.source.quote}</blockquote>
      <a href={url} target="_blank" rel="noreferrer">原文依据 ↗</a>
      {item.source.checkedAt && <small> · 核对日期 {item.source.checkedAt}</small>}
    </details> : safeUrl(fallback) && <a href={safeUrl(fallback)} target="_blank" rel="noreferrer">前往核对 ↗</a>}
  </div>;
}

export function AttributeAssessment({assessment, compact = false, fallback}: {assessment?: Assessment; compact?: boolean; fallback?: string}) {
  if (!assessment?.conditions.length) return null;
  const conditions = [...assessment.conditions].sort((a,b) => Number(b.priority === 'required') - Number(a.priority === 'required'));
  return <div className="attribute-assessment"><details open={!compact}><summary>条件对照 · {conditions.length} 项</summary>
    {conditions.map(item => <div key={item.field}><b>{item.priority === 'required' ? '必须' : '偏好'} · {item.label}</b>
      <p>需求：{displayValue(item.value, item.field)} {item.unit}</p>
      <ConditionEvidence item={item} fallback={fallback} /></div>)}
  </details></div>;
}

export function DatasetAttributes({profile}: {profile?: DataProfile | null}) {
  if (!profile) return null;
  const fields = [...framework.common, ...framework.domains.flatMap(d => d.fields)];
  const entries = Object.entries(profile.attributes || {}).filter(([, fact]) => ['reviewed', 'file-checked', 'source-backed'].includes(fact.status));
  const repository = safeUrl(profile.repositoryUrl);
  return <section className="dataset-attributes"><h3>数据属性</h3>
    <p>{[profile.name, profile.version].filter(Boolean).join(' · ')} {repository && <a href={repository} target="_blank" rel="noreferrer">数据仓库 ↗</a>}</p>
    <dl>{entries.map(([key, fact]) => <div className="condition-result" key={key}>
      <dt>{fields.find(f => f.id === key)?.label || key.replace(/^custom:/, '')}</dt>
      <dd>{displayValue(fact.years || fact.value, key, !!fact.years)} {fact.unit}</dd>
      {fact.source?.quote && <details><summary>查看依据</summary><blockquote>{fact.source.quote} {safeUrl(fact.source.url) && <a href={safeUrl(fact.source.url)} target="_blank" rel="noreferrer">来源 ↗</a>}</blockquote></details>}
    </div>)}</dl>
  </section>;
}
