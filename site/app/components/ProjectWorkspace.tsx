import { useEffect, useRef, useState } from 'react';
import type { AccountLibrary } from '../lib/use-account-library';
import { keyOf, sourceUrl, type Article } from '../lib/catalog';
import { decisions, getGuest, listGuest, saveGuest, type Candidate, type Project, type ProjectSummary } from '../lib/projects';
import { framework } from '../lib/requirements';

type Props = {
  account: AccountLibrary; seed?: Project; onDirty: (value: boolean) => void;
  onResearch: (project: Project) => void; onCompare: (project: Project, articles: Article[]) => void;
  onLogin: () => void; onStart: () => void;
};
const fields = [...framework.common, ...framework.domains.flatMap(domain => domain.fields)];

export function ProjectWorkspace({account, seed, onDirty, onResearch, onCompare, onLogin, onStart}: Props) {
  const [list, setList] = useState<ProjectSummary[]>([]);
  const [draft, setDraft] = useState<Project | undefined>(seed);
  const [original, setOriginal] = useState<Project>();
  const [selection, setSelection] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [conflict, setConflict] = useState(false);
  const active = useRef(true);
  const saving = useRef(false);
  const owner = account.user?.id;
  const api = account.projectApi;
  const guest = account.phase === 'guest';
  const available = !!owner || guest;
  const dirty = !!draft && draft !== original;
  useEffect(() => { active.current = true; return () => {active.current = false;}; }, []);
  useEffect(() => {
    onDirty(dirty);
    function beforeUnload(e: BeforeUnloadEvent) { if (dirty) { e.preventDefault(); e.returnValue = ''; } }
    window.addEventListener('beforeunload', beforeUnload);
    return () => {onDirty(false); window.removeEventListener('beforeunload', beforeUnload);};
  }, [dirty, onDirty]);
  useEffect(() => {
    if (!available || draft) return;
    let live = true;
    const request = owner ? api('projects', undefined, owner).then(r => r.projects) : listGuest();
    request.then(rows => {if (live) {setList(rows); setLoaded(true);}})
      .catch(e => {if (live) setError(e.message || '课题列表读取失败。');});
    return () => {live = false;};
  }, [api, available, owner, draft, refresh]);

  function showList() {
    if (dirty && !window.confirm('放弃尚未保存的课题修改？')) return;
    setDraft(undefined); setOriginal(undefined); setLoaded(false); setError(''); setMessage(''); setConflict(false);
  }
  async function open(id: string) {
    setBusy(true); setError('');
    try {
      const project = owner ? await api('project/open', {id}, owner) : await getGuest(id);
      if (active.current) {setDraft(project); setOriginal(project); setMessage(''); setConflict(false); setSelection([]);}
    } catch (e) {if (active.current) setError(e instanceof Error ? e.message : '读取失败，请重试。');}
    finally {if (active.current) setBusy(false);}
  }
  async function save(copy = false) {
    if (!draft || saving.current) return;
    if (!draft.name.trim()) {setError('请填写课题名称。'); return;}
    if (draft.candidates.length > 200) {setError('每个课题最多保存 200 个候选。'); return;}
    saving.current = true; setBusy(true); setError('');
    const project = copy ? {...draft, id: crypto.randomUUID(), revision: 0, name: draft.name.slice(0,155) + '（副本）'} : draft;
    if (copy) {setDraft(project); setConflict(false);}
    try {
      const saved = owner ? await api('project/save', project, owner) : await saveGuest(project);
      if (active.current) {setDraft(saved); setOriginal(saved); setConflict(false); setMessage('课题已保存');}
    } catch (e) {
      if (active.current) {
        const text = e instanceof Error ? e.message : '保存失败，请重试。';
        setError(text); setConflict(text.includes('另一处已更新'));
      }
    } finally {saving.current = false; if (active.current) setBusy(false);}
  }
  function change(next: Project) {setDraft(next); setMessage('');}
  function decision(index: number, patch: Partial<Pick<Candidate, 'status' | 'reason'>>) {
    if (draft) change({...draft, candidates: draft.candidates.map((item,i) => i === index ? {...item,...patch} : item)});
  }

  if (!available) return <section className="page-intro"><h1>我的课题</h1><p>{account.phase === 'loading' ? '正在读取账户…' : '请重新连接账户后查看课题。'}</p>
    {account.phase !== 'loading' && <button onClick={onLogin}>连接账户</button>}</section>;
  return <section className="project-workspace">
    <header className="page-intro"><h1>{draft ? '课题详情' : '我的课题'}</h1>
      <p>{guest ? '游客课题保存在当前浏览器。' : '课题保存在当前账户，可跨设备继续处理。'}</p></header>
    {error && <p role="alert" className="project-error">{error} {!draft && <button onClick={() => {setError(''); setRefresh(n=>n+1);}}>重试</button>}</p>}
    {draft ? <>
      <div className="project-actions"><button className="secondary" disabled={busy} onClick={showList}>返回课题列表</button>
        <button className="primary" disabled={busy || !dirty} onClick={() => void save()}>保存课题</button>
        {conflict && <button className="secondary" disabled={busy} onClick={() => void save(true)}>另存为副本</button>}
        <span role="status">{busy ? '处理中…' : message || (dirty ? '有未保存的修改' : '')}</span></div>
      <fieldset className="project-editor" disabled={busy}>
        <label>课题名称<input value={draft.name} maxLength={160} onChange={e => change({...draft,name:e.target.value})}/></label>
        <label>研究问题<textarea value={draft.question} maxLength={1000} onChange={e => change({...draft,question:e.target.value})}/></label>
        <h2>检索条件</h2>
        {draft.requirements.conditions.length ? <ul>{draft.requirements.conditions.map(c => {
          const field = fields.find(f => f.id === c.field);
          const value = Array.isArray(c.value) ? c.value.join(field?.type === 'range' ? '–' : '、') : c.value;
          return <li key={c.field}>{c.priority === 'required' ? '必须' : '偏好'} · {field?.label || c.field.replace(/^custom:/,'')}　{value} {field?.unit}</li>;
        })}</ul> : <p>尚未设置结构化条件。</p>}
        <div className="project-actions"><h2>候选数据（{draft.candidates.length}）</h2>
          <button className="secondary" disabled={dirty} onClick={() => onResearch(draft)}>继续检索</button>
          <button className="secondary" disabled={dirty || selection.length < 2} onClick={() => onCompare(draft, draft.candidates.filter(c => selection.includes(keyOf(c.article))).map(c => c.article))}>比较选中数据（{selection.length}/4）</button></div>
        <div className="project-candidates">{draft.candidates.map((c,index) => {
          const key = keyOf(c.article), label = c.article.titleCn || c.article.title, url = sourceUrl(c.article);
          return <article key={key}><div className="project-candidate-heading">
            <label><input type="checkbox" aria-label={`选择比较：${label}`} checked={selection.includes(key)}
              disabled={!selection.includes(key) && selection.length >= 4}
              onChange={e => setSelection(e.target.checked ? [...selection,key] : selection.filter(x=>x!==key))}/>{label}</label>
            {url && <a href={url} target="_blank" rel="noreferrer">原文 ↗</a>}</div>
            <label>筛选决定<select value={c.status} onChange={e => decision(index,{status:e.target.value as Candidate['status']})}>
              {Object.entries(decisions).map(([id,text]) => <option key={id} value={id}>{text}</option>)}</select></label>
            <label>判断理由<textarea value={c.reason} maxLength={4000} placeholder="记录适用范围、排除依据或待核实的问题" onChange={e => decision(index,{reason:e.target.value})}/></label></article>;
        })}</div>
      </fieldset>
    </> : <>
      <div className="project-actions"><button className="primary" onClick={onStart}>从研究检索开始</button></div>
      {!loaded && !error && <p role="status">正在读取课题…</p>}
      {loaded && !list.length && <p>还没有保存的课题。在研究检索结果或数据集比较表中选择“保存为课题”即可建立。</p>}
      {list.map(project => <button className="project-list-item" key={project.id} disabled={busy} onClick={() => void open(project.id)}>
        <b>{project.name}</b><span>{project.count} 个候选 · {new Date(project.updatedAt).toLocaleDateString('zh-CN')}</span></button>)}
    </>}
  </section>;
}
