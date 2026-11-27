import { keyOf, type Article } from './catalog';
import type { Requirements } from './requirements';

export type Candidate = { article: Pick<Article, 'title' | 'titleCn' | 'doi' | 'url'>; status: 'pending' | 'adopted' | 'excluded'; reason: string };
export type Project = { id: string; revision: number; updatedAt: number; name: string; question: string; requirements: Requirements; candidates: Candidate[] };
export type ProjectSummary = Pick<Project, 'id' | 'name' | 'updatedAt'> & {count: number};
export const decisions: Record<Candidate['status'], string> = {pending: '待核实', adopted: '采用', excluded: '排除'};

export function startProject(question: string, requirements: Requirements, articles: Article[], previous?: Project): Project {
  const candidates = new Map((previous?.candidates || []).map(c => [keyOf(c.article), c]));
  for (const {title, titleCn, doi, url} of articles) {
    const article = {title, titleCn, doi, url};
    if (!candidates.has(keyOf(article))) candidates.set(keyOf(article), {article, status: 'pending', reason: ''});
  }
  return {id: previous?.id || crypto.randomUUID(), revision: previous?.revision || 0, updatedAt: previous?.updatedAt || 0,
    name: previous?.name || question.slice(0, 80) || articles[0]?.dataProfile?.name || articles[0]?.titleCn?.slice(0,80) || '新课题',
    question, requirements, candidates: [...candidates.values()]};
}

function openGuestDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('datapaper-guest-projects', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects', {keyPath: 'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('浏览器无法打开本地课题，请检查存储设置。'));
  });
}

async function readGuest<T>(read: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openGuestDB();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = read(db.transaction('projects').objectStore('projects'));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('本地课题读取失败。'));
    });
  } finally { db.close(); }
}

export async function listGuest(): Promise<ProjectSummary[]> {
  const rows = await readGuest<Project[]>(store => store.getAll());
  return rows.map(({id,name,updatedAt,candidates}) => ({id,name,updatedAt,count:candidates.length})).sort((a,b) => b.updatedAt - a.updatedAt);
}

export async function getGuest(id: string): Promise<Project> {
  const project = await readGuest<Project | undefined>(store => store.get(id));
  if (!project) throw new Error('未找到该课题。');
  return project;
}

export async function saveGuest(project: Project): Promise<Project> {
  const db = await openGuestDB();
  try {
    return await new Promise<Project>((resolve, reject) => {
      const tx = db.transaction('projects', 'readwrite');
      const store = tx.objectStore('projects');
      const read = store.get(project.id);
      let saved: Project;
      let message = '保存失败，请检查浏览器存储空间后重试。';
      read.onsuccess = () => {
        const current = read.result as Project | undefined;
        const next = {...project, name: project.name.trim(), question: project.question.trim()};
        if (current && JSON.stringify({...next, revision: current.revision, updatedAt: current.updatedAt}) === JSON.stringify(current)) {
          saved = current;
          return;
        }
        if ((current?.revision || 0) !== next.revision) {
          message = '另一处已更新课题。可保留当前修改为副本，或重新打开最新版本。';
          tx.abort();
          return;
        }
        saved = {...next, revision: next.revision + 1, updatedAt: Date.now()};
        store.put(saved);
      };
      tx.oncomplete = () => resolve(saved);
      tx.onabort = () => reject(new Error(message));
    });
  } finally { db.close(); }
}
