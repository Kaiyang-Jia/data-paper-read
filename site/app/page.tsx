"use client";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  Article,
  Catalog,
  ResearchResult,
  exportBrief,
  formatBibtex,
  formatGbt7714,
  keyOf,
  localResearch,
  looksLikeResearchQuestion,
  matchScore,
  normalizeCatalog,
  presentArticle,
  reasonText,
  repositoryUrlOf,
  sourceUrl,
} from "./lib/catalog";
import { useAccountLibrary } from "./lib/use-account-library";
import { AccountPanel } from "./components/AccountPanel";
import { Icon } from "./components/Icon";
import { ProjectWorkspace } from './components/ProjectWorkspace';
import { startProject, type Project } from './lib/projects';
import { DatasetComparison } from './components/DatasetComparison';
import { RequirementsForm } from './components/RequirementsForm';
import { AttributeAssessment, DatasetAttributes } from './components/AttributeAssessment';
import { buildRequirements, emptyDraft, offlineAssessment, framework, requirementsDraft } from './lib/requirements';
import type { Requirements } from './lib/requirements';
import { PaperCard } from "./components/PaperCard";
const PAGE_SIZE = 12;
type View = "home" | "discover" | "research" | "library" | "history" | "projects" | "about";
const VALID_VIEWS = new Set<View>(["home", "discover", "research", "library", "history", "projects", "about"]);
function parseUrlState() {
  if (typeof window === "undefined") return null;
  const p = new URLSearchParams(window.location.search);
  const rawView = p.get("view") as View | null;
  const view: View = rawView && VALID_VIEWS.has(rawView) ? rawView : "home";
  const pageNum = Math.max(1, Number.parseInt(p.get("page") || "1", 10) || 1);
  const daysRaw = p.get("days") || "";
  const days: "" | "7" | "30" = daysRaw === "7" || daysRaw === "30" ? daysRaw : "";
  const sortRaw = p.get("sort") || "newest";
  const sort = sortRaw === "oldest" || sortRaw === "relevance" ? sortRaw : "newest";
  return {
    view,
    q: p.get("q") || "",
    subject: p.get("subject") || "",
    journal: p.get("journal") || "",
    year: p.get("year") || "",
    days,
    sort,
    page: pageNum,
    paper: p.get("paper") || "",
  };
}
const examples = [
  "糖尿病患者的长期随访与临床测量数据",
  "小鼠单细胞基因表达与细胞类型数据",
  "中文文本分类与人工标注数据",
];
export default function Home() {
  const [data, setData] = useState<Catalog | null>(null),
    [loadError, setLoadError] = useState(""),
    [retry, setRetry] = useState(0);
  const [view, setView] = useState<View>("home"),
    [query, setQuery] = useState(""),
    [subject, setSubject] = useState(""),
    [journal, setJournal] = useState(""),
    [sort, setSort] = useState("newest"),
    [year, setYear] = useState(""),
    [days, setDays] = useState<"" | "7" | "30">(""),
    [density, setDensity] = useState<"comfortable" | "compact">("comfortable"),
    [page, setPage] = useState(1);
  const [profilesOnly, setProfilesOnly] = useState(false);
  const [questionMode, setQuestionMode] = useState(false);
  const [modePinned, setModePinned] = useState(false);
  const [homeQuery, setHomeQuery] = useState("");
  const [recentFeed, setRecentFeed] = useState<Article[]>([]);
  const [recentSummary, setRecentSummary] = useState<Catalog["summary"] | null>(null);
  const [recentQueries, setRecentQueries] = useState<string[]>([]);
  const [need, setNeed] = useState(""),
    [result, setResult] = useState<ResearchResult | null>(null),
    [submittedNeed, setSubmittedNeed] = useState(""),
    [followUps, setFollowUps] = useState<string[]>([]),
    [followUpInput, setFollowUpInput] = useState(""),
    [busy, setBusy] = useState(false);
  const [compare, setCompare] = useState<string[]>([]);
  const [requirementDraft, setRequirementDraft] = useState(emptyDraft);
  const [comparisonRequirements, setComparisonRequirements] = useState<Requirements>();
  const [submittedRequirements, setSubmittedRequirements] = useState<Requirements>();
  const [selected, setSelected] = useState<Article | null>(null),
    [comparing, setComparing] = useState(false),
    [notice, setNotice] = useState("");
  const [known, setKnown] = useState<Article[]>([]);
  const urlReady = useRef(false);
  const skipUrlSync = useRef(false);
  const pendingPaperKey = useRef("");
  const pendingAutoResearch = useRef<string | null>(null);
  const fullSnapshotRef = useRef<Article[] | null>(null);
  const articles = useMemo(() => data?.articles || [], [data]);
  const account = useAccountLibrary(known, setNotice);
  const { saved, notes } = account;
  const owner = account.user ? String(account.user.id) : account.phase === 'guest' ? 'guest' : '';
  const [projectSeed, setProjectSeed] = useState<{owner: string; project: Project; token: string}>();
  const [continuation, setContinuation] = useState<{owner: string; project: Project}>();
  const currentProject = continuation?.owner === owner ? continuation?.project : undefined;
  const projectLabel = currentProject ? '更新课题「' + currentProject.name + '」' : '保存为课题';
  const [projectDirty, setProjectDirty] = useState(false);
  const searchVersion = useRef(0);
  const [lastOwner, setLastOwner] = useState(owner);
  const [projectVisit, setProjectVisit] = useState(0);
  useEffect(() => { searchVersion.current++; }, [owner]);
  if (lastOwner !== owner) {
    setLastOwner(owner);
    if (lastOwner) {
      setContinuation(undefined); setProjectSeed(undefined); setCompare([]); setComparing(false); setSelected(null);
      setNeed(''); setSubmittedNeed(''); setFollowUps([]); setFollowUpInput(''); setResult(null); setBusy(false); setKnown([]);
      setRequirementDraft(emptyDraft()); setSubmittedRequirements(undefined); setComparisonRequirements(undefined);
    }
  }
  const userMenu = useRef<HTMLDivElement>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountTab, setAccountTab] = useState<"profile" | "import">("profile");
  const dialog = useRef<HTMLDialogElement>(null),
    trigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    function applyUrlState(next: ReturnType<typeof parseUrlState>, closeOnEmptyPaper = false) {
      if (!next) return;
      skipUrlSync.current = true;
      setView(next.view);
      setQuery(next.q);
      setSubject(next.subject);
      setJournal(next.journal);
      setYear(next.year);
      setDays(next.days);
      setSort(next.sort);
      setPage(next.page);
      if (closeOnEmptyPaper) setComparing(false);
      if (next.paper) {
        pendingPaperKey.current = next.paper;
      } else if (closeOnEmptyPaper) {
        pendingPaperKey.current = "";
        setSelected(null);
      }
    }
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      applyUrlState(parseUrlState());
      try {
        const stored = JSON.parse(localStorage.getItem("datapaper:recent-research") || "[]");
        if (Array.isArray(stored)) setRecentQueries(stored.filter((x): x is string => typeof x === "string").slice(0, 5));
      } catch {
        // Ignore storage errors
      }
      urlReady.current = true;
    });
    function onPopState() {
      applyUrlState(parseUrlState(), true);
    }
    window.addEventListener("popstate", onPopState);
    return () => {
      active = false;
      window.removeEventListener("popstate", onPopState);
    };
  }, []);
  useEffect(() => {
    if (!urlReady.current) return;
    if (skipUrlSync.current) {
      skipUrlSync.current = false;
      return;
    }
    const p = new URLSearchParams();
    if (view !== "home") p.set("view", view);
    if (view === "discover" || view === "library") {
      if (query) p.set("q", query);
      if (subject) p.set("subject", subject);
      if (journal) p.set("journal", journal);
      if (year) p.set("year", year);
      if (days && view === "discover") p.set("days", days);
      if (sort !== "newest") p.set("sort", sort);
      if (page > 1) p.set("page", String(page));
    }
    if (selected) p.set("paper", keyOf(selected));
    const search = p.toString();
    const nextUrl = `${window.location.pathname}${search ? `?${search}` : ""}`;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.pushState(null, "", nextUrl);
    }
  }, [view, query, subject, journal, year, days, sort, page, selected]);
  useEffect(() => {
    if (!pendingPaperKey.current) return;
    const targetKey = pendingPaperKey.current;
    const found = known.find((a) => keyOf(a) === targetKey);
    if (found) {
      pendingPaperKey.current = "";
      setSelected(found);
      return;
    }
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/catalog/lookup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ keys: [targetKey] }),
          signal: controller.signal,
        });
        if (!res.ok) return;
        const payload = (await res.json()) as { articles: Article[] };
        const matched = payload.articles?.map(presentArticle)[0];
        if (matched && !controller.signal.aborted) {
          pendingPaperKey.current = "";
          setKnown((old) => [...new Map([...old, matched].map((a) => [keyOf(a), a])).values()]);
          setSelected(matched);
        }
      } catch {
        // Ignore lookup error on URL restore
      }
    })();
    return () => controller.abort();
  }, [known, view]);
  useEffect(() => {
    if (view !== "home") return;
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch("/api/catalog/page?page=1&size=6&sort=newest", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) return;
        const payload = normalizeCatalog(await response.json());
        if (controller.signal.aborted) return;
        setRecentFeed(payload.articles);
        setRecentSummary(payload.summary);
        setData((prev) => prev || payload);
        setKnown((old) => [...new Map([...old, ...payload.articles].map((a) => [keyOf(a), a])).values()]);
      } catch {
        // Silent fallback on landing page
      }
    })();
    return () => controller.abort();
  }, [view]);
  useEffect(() => {
    if (view === "home" || view === "library" || view === "projects") return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({page: String(page), size: String(PAGE_SIZE), q: query, subject, journal, year, sort});
        if (view === "discover" && days) params.set("days", days);
        if (view === 'discover' && profilesOnly) params.set('withProfile', '1');
        const response = await fetch(`/api/catalog/page?${params}`, {signal: controller.signal, cache: "no-store"});
        if (!response.ok) throw new Error();
        const payload = normalizeCatalog(await response.json());
        if (controller.signal.aborted) return;
        if (view === 'discover' && profilesOnly && !payload.capabilities?.datasetProfiles) {
          setLoadError('当前目录服务尚未支持数据档案筛选，请更新后端后重试。');
          return;
        }
        setData(payload);
        setKnown(old => [...new Map([...old, ...payload.articles].map(a => [keyOf(a), a])).values()]);
        setLoadError("");
      } catch {
        if (!controller.signal.aborted) setLoadError("论文库暂时无法加载，请检查连接后重试。");
      }
    }, query ? 300 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [retry, page, query, subject, journal, year, days, sort, view, profilesOnly]);
  const savedKey = JSON.stringify(saved);
  useEffect(() => {
    const keys = JSON.parse(savedKey) as string[];
    if (!keys.length) return;
    const controller = new AbortController();
    (async () => {
      try {
        const responses = await Promise.all(Array.from({length: Math.ceil(keys.length / 500)}, (_, i) =>
          fetch('/api/catalog/lookup', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({keys: keys.slice(i * 500, (i + 1) * 500)}), signal: controller.signal})));
        if (responses.some(r => !r.ok)) throw new Error();
        const results = await Promise.all(responses.map(r => r.json() as Promise<{articles: Article[]}>));
        if (!controller.signal.aborted) setKnown(old => [...new Map([...old, ...results.flatMap(r => r.articles).map(presentArticle)].map(a => [keyOf(a), a])).values()]);
      } catch { if (!controller.signal.aborted) setNotice('部分收藏论文暂时无法读取，请稍后重试。'); }
    })();
    return () => controller.abort();
  }, [savedKey]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    if (selected || comparing) {
      trigger.current = document.activeElement as HTMLElement;
      dialog.current?.showModal();
    } else {
      dialog.current?.close();
      trigger.current?.focus();
    }
  }, [selected, comparing]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      const editing = target.matches('input, textarea, select, [contenteditable="true"]');
      if (dialog.current?.open || !((event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) || (event.key === '/' && !editing))) return;
      event.preventDefault();
      if (view === 'projects' && projectDirty && !window.confirm('放弃尚未保存的课题修改？')) return;
      setView('home');
      requestAnimationFrame(() => document.getElementById('catalog-search')?.focus());
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [view, projectDirty]);
  const subjects = data?.summary.subjects || [];
  const journals = data?.summary.journals || [];
  const years = data?.summary.years || [];
  const subjectCounts = subjects.map(name => ({name, count: data?.summary.subjectCounts?.[name] || 0})).sort((a,b) => b.count - a.count);
  const latest = data?.summary.latestPublishDate || "";
  const library = useMemo(() => {
    const all = new Map([...account.favorites, ...known].map(a => [keyOf(a), a]));
    return saved.map(key => all.get(key)).filter((a): a is Article => !!a);
  }, [known, saved, account.favorites]);
  const comparison = compare.map(key => known.find(a => keyOf(a) === key)).filter((a): a is Article => !!a);
  const filtered = useMemo(() => library.filter(a =>
      (!year || a.publishDate?.startsWith(year)) && (!subject || a.Subject === subject) &&
      (!journal || a.journal === journal) && (!query.trim() || matchScore(a, query) > 0))
    .sort((a,b) => sort === "relevance" && query ? matchScore(b,query) - matchScore(a,query) :
      sort === "oldest" ? (a.publishDate || "").localeCompare(b.publishDate || "") : (b.publishDate || "").localeCompare(a.publishDate || "")),
    [library, query, subject, journal, sort, year]);
  const total = view === "library" ? filtered.length : data?.pagination?.total || 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = view === "library" ? Math.min(page, pages) : data?.pagination?.page || 1;
  const visible = view === "library" ? filtered.slice((currentPage-1)*PAGE_SIZE, currentPage*PAGE_SIZE) : articles;
  function navigate(next: View) {
    if (view === 'projects' && projectDirty && !window.confirm('放弃尚未保存的课题修改？')) return;
    if (next === 'projects') {setProjectSeed(undefined); setContinuation(undefined); setProjectVisit(n => n + 1);}
    setView(next);
    setProfilesOnly(false);
    setHomeQuery("");
    setModePinned(false);
    setPage(1);
    setQuery("");
    setSubject("");
    setJournal("");
    setYear("");
    setDays("");
  }
  async function copyText(text: string, successMessage: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(successMessage);
    } catch {
      setNotice("复制失败，请检查浏览器剪贴板权限");
    }
  }
  async function copyShareLink(a: Article) {
    const p = new URLSearchParams();
    p.set("view", "discover");
    p.set("paper", keyOf(a));
    const shareUrl = `${window.location.origin}${window.location.pathname}?${p.toString()}`;
    await copyText(shareUrl, "已复制论文分享链接");
  }
  function saveRecentQuery(text: string) {
    setRecentQueries((prev) => {
      const next = [text, ...prev.filter((item) => item !== text)].slice(0, 5);
      try { localStorage.setItem("datapaper:recent-research", JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }
  function prepareProject(items: Article[], req: Requirements, question: string, copy = false) {
    if (!owner) {setNotice('请先连接账户或进入游客模式。'); return;}
    if (view === 'projects' && projectDirty && !window.confirm('替换尚未保存的课题修改？')) return;
    const project = startProject(question, req, items, copy ? undefined : currentProject);
    if (project.candidates.length > 200) {setNotice('同一课题最多保存 200 个候选。'); return;}
    setComparing(false); setSelected(null); setContinuation(undefined); setProjectSeed({owner, project, token: crypto.randomUUID()}); setView('projects');
  }
  function continueProject(project: Project) {
    searchVersion.current++;
    setBusy(false); setResult(null); setNeed(project.question); setSubmittedNeed(project.question); setFollowUps([]); setFollowUpInput('');
    setRequirementDraft(requirementsDraft(project.requirements)); setSubmittedRequirements(project.requirements);
    setCompare([]); setComparisonRequirements(undefined); setContinuation({owner,project}); navigate('research');
  }
  function compareProject(project: Project, items: Article[]) {
    setContinuation({owner,project}); setComparisonRequirements(project.requirements);
    setKnown(old => [...new Map([...items,...old].map(a => [keyOf(a), a])).values()]);
    setCompare(items.map(keyOf)); setComparing(true);
  }
  function toggleSaved(a: Article) {
    setKnown(old => [...new Map([...old, a].map(item => [keyOf(item), item])).values()]);
    account.toggleFavorite(a);
  }
  function openArticle(a: Article) {
    setSelected(a);
    void account.recordRead(a);
  }
  function toggleCompare(a: Article) {
    setKnown(old => [...new Map([...old, a].map(item => [keyOf(item), item])).values()]);
    const key = keyOf(a);
    if (!compare.includes(key) && compare.length >= 4) {
      setNotice("最多同时比较 4 篇论文，请先移除一篇。");
      return;
    }
    setCompare((s) =>
      s.includes(key) ? s.filter((k) => k !== key) : [...s, key],
    );
  }
  function download(items: Article[], requirements = submittedRequirements, comparisonExport = false) {
    if (!items.length) {
      setNotice("请先将候选论文加入研究清单。");
      return;
    }
    const labels = Object.fromEntries([...framework.common, ...framework.domains.flatMap(d => d.fields)].map(f => [f.id, f.label]));
    const blob = new Blob([exportBrief(items, comparisonExport && view === "projects" ? currentProject?.question || "" : submittedNeed || need, notes, requirements, labels, comparisonExport)], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = comparisonExport ? "DataPaper-数据集比较.md" : "DataPaper-研究数据清单.md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function executeResearch(rawText: string, draft = requirementDraft, activeFollowUps: string[] = []) {
    if (!data || busy) return;
    const text = rawText.trim();
    if (text.length < 4) {
      setNotice("请用至少 4 个字描述你的研究需求。");
      return;
    }
    const combinedQuery = activeFollowUps.length ? `${text}；${activeFollowUps.join("；")}` : text;
    let requirements: Requirements;
    try { requirements = buildRequirements(draft); }
    catch (error) { setNotice(error instanceof Error ? error.message : '请检查需求条件'); return; }
    async function fallback(): Promise<ResearchResult> {
      // 1. Prefer server-side full-catalog BM25F search instead of scanning partial `known` cards
      try {
        const params = new URLSearchParams({ page: "1", size: "6", q: combinedQuery, sort: "relevance" });
        const pageRes = await fetch(`/api/catalog/page?${params}`, { cache: "no-store", signal: AbortSignal.timeout(12000) });
        if (pageRes.ok) {
          const payload = normalizeCatalog(await pageRes.json());
          const ranked = localResearch(payload.articles, combinedQuery);
          const items = (ranked.recommendations.length ? ranked.recommendations : payload.articles.slice(0, 5)).map(a => ({
            ...presentArticle(a),
            requirementsAssessment: offlineAssessment(requirements),
          }));
          return {
            mode: "local",
            answer: ranked.answer,
            requirements,
            followUps: activeFollowUps,
            recommendations: items,
          };
        }
      } catch {
        // Proceed to static full-snapshot fallback
      }
      // 2. Load the complete checked-in snapshot rather than relying on 6-12 recently viewed items
      let pool = fullSnapshotRef.current;
      if (!pool) {
        try {
          const snapRes = await fetch("/data/articles.json", { cache: "force-cache" });
          if (snapRes.ok) {
            pool = normalizeCatalog(await snapRes.json()).articles;
            fullSnapshotRef.current = pool;
          }
        } catch {
          // Ignore snapshot fetch failure
        }
      }
      const response = localResearch(pool && pool.length ? pool : known, combinedQuery);
      return {
        ...response,
        requirements,
        followUps: activeFollowUps,
        recommendations: response.recommendations.map(a => ({
          ...a,
          requirementsAssessment: offlineAssessment(requirements),
        })),
      };
    }
    const version = ++searchVersion.current;
    saveRecentQuery(text);
    setBusy(true);
    setResult(null);
    setSubmittedNeed(text);
    setFollowUps(activeFollowUps);
    setSubmittedRequirements(requirements);
    setComparisonRequirements(undefined);
    try {
      if (!data.capabilities?.assistant) {
        const fb = await fallback();
        if (version === searchVersion.current) setResult(fb);
        return;
      }
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, followUps: activeFollowUps, requirements, stream: true }),
        signal: AbortSignal.timeout(58000),
      });
      if (version !== searchVersion.current) return;
      if (!response.ok) {
        if (response.status === 400 || response.status === 429) {
          const error = await response.json() as {message?: string};
          setNotice(typeof error.message === 'string' ? error.message : '请求格式或频率受限，请稍后重试');
          return;
        }
        throw new Error();
      }
      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("application/x-ndjson") && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let receivedFinal = false;

        const handleLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed || version !== searchVersion.current) return;
          const evt = JSON.parse(trimmed) as {
            type?: string;
            delta?: string;
            mode?: string;
            answer?: string;
            recommendations?: Article[];
            totalCatalog?: number;
            preliminaryCount?: number;
          };
          if (evt.type === "candidates" && Array.isArray(evt.recommendations)) {
            const recs = evt.recommendations.map(presentArticle);
            setKnown(old => [...new Map([...old, ...recs].map(a => [keyOf(a), a])).values()]);
            setResult({
              mode: "streaming",
              preliminary: true,
              totalCatalog: evt.totalCatalog,
              preliminaryCount: evt.preliminaryCount,
              answer: "",
              recommendations: recs,
              requirements,
              followUps: activeFollowUps,
            });
          } else if (evt.type === "answer_delta" && typeof evt.delta === "string") {
            setResult(prev =>
              prev
                ? { ...prev, answer: prev.answer + evt.delta }
                : {
                    mode: "streaming",
                    preliminary: true,
                    answer: evt.delta || "",
                    recommendations: [],
                    requirements,
                    followUps: activeFollowUps,
                  },
            );
          } else if (evt.type === "final" && Array.isArray(evt.recommendations)) {
            receivedFinal = true;
            const recs = evt.recommendations.map(presentArticle);
            setKnown(old => [...new Map([...old, ...recs].map(a => [keyOf(a), a])).values()]);
            setResult({
              mode: evt.mode || "ai",
              preliminary: false,
              answer: evt.answer || "",
              recommendations: recs,
              requirements,
              followUps: activeFollowUps,
            });
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) handleLine(line);
        }
        buffer += decoder.decode();
        if (buffer.trim()) handleLine(buffer);
        if (!receivedFinal) throw new Error("Incomplete stream");
        return;
      }

      const answer = (await response.json()) as ResearchResult;
      if (!Array.isArray(answer.recommendations)) throw new Error();
      if (version === searchVersion.current) {
        const recs = answer.recommendations.map(presentArticle);
        setKnown(old => [...new Map([...old, ...recs].map(a => [keyOf(a), a])).values()]);
        setResult({...answer, followUps: activeFollowUps, recommendations: recs});
      }
    } catch {
      const fb = await fallback();
      if (version === searchVersion.current) setResult(fb);

    } finally {
      if (version === searchVersion.current) setBusy(false);
    }
  }
  function research(event: React.FormEvent) {
    event.preventDefault();
    setFollowUpInput("");
    void executeResearch(need, requirementDraft, []);
  }
  function applyFollowUp(refinement: string) {
    const clean = refinement.trim();
    if (!clean || busy || !submittedNeed) return;
    if (followUps.length >= 6) {
      setNotice("最多连续添加 6 条追问限定条件，可先移除部分条件。");
      return;
    }
    if (followUps.includes(clean)) return;
    setFollowUpInput("");
    void executeResearch(submittedNeed, requirementDraft, [...followUps, clean]);
  }
  function removeFollowUp(target: string) {
    if (busy || !submittedNeed) return;
    const next = followUps.filter(item => item !== target);
    void executeResearch(submittedNeed, requirementDraft, next);
  }
  useEffect(() => {
    if (view !== "research" || !data || !pendingAutoResearch.current) return;
    const text = pendingAutoResearch.current;
    pendingAutoResearch.current = null;
    void executeResearch(text, emptyDraft());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, data]);
  function card(a: Article, index: number) {
    return (
      <PaperCard
        key={keyOf(a)}
        a={a}
        index={view === "research" ? index : (currentPage - 1) * PAGE_SIZE + index}
        compare={compare}
        saved={saved}
        setSelected={openArticle}
        toggleCompare={toggleCompare}
        toggleSaved={toggleSaved}
        research={view === "research"}
      />
    );
  }

  const catalogSearch = (
    <label className="search-field">
      <Icon name="search" />
      <input
        id="catalog-search"
        aria-label="搜索数据论文"
        placeholder="搜索研究主题、变量或数据名称"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPage(1);
        }}
      />
      {query && (
        <button
          aria-label="清空搜索"
          onClick={() => {
            setQuery("");
            setPage(1);
          }}
        >
          ×
        </button>
      )}
    </label>
  );
  return (
    <div className={view === "home" ? "app-shell landing" : "app-shell"}>
      <a className="skip-link" href="#main-content">跳到内容</a>
      <aside className="sidebar">
        <button
          className="brand"
          onClick={() => navigate("home")}
          aria-label="DataPaper 首页"
        >
          <span className="paper-mark" aria-hidden="true" />
          <span>DataPaper</span>
        </button>
        
        <nav aria-label="工作台导航">
          {(
            [
              ["discover", "search", "文献检索"],
              ["research", "sliders", "研究检索"],
              ["library", "folder", "我的文献库"],
              ["projects", "book", "我的课题"],
              ["history", "clock", "最近阅读"],
              ["about", "info", "数据库概览"],
            ] as const
          ).map(([id, icon, label]) => (
            <button
              key={id}
              className={(view === id || (id === "discover" && view === "home")) ? "active" : ""}
              aria-current={view === id ? "page" : undefined}
              onClick={() => navigate(id)}
            >
              <Icon name={icon} />
              {label}
              {id === "library" && (
                <span className="count">{library.length}</span>
              )}
            </button>
          ))}
        </nav>
        {!!library.length && <div className="sidebar-collection">
          <span className="nav-label">收藏速览</span>
          {library.slice(0, 3).map(a => <button key={keyOf(a)} onClick={() => openArticle(a)} title={a.titleCn || a.title}><Icon name="bookmark" /><span>{a.titleCn || a.title}</span></button>)}
        </div>}
        
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <span>
            工作台 <span className="slash">/</span>{" "}
            {
              {
                home: "首页",
                discover: "文献检索",
                research: "研究检索",
                library: "我的文献库",
                history: "最近阅读",
                projects: "我的课题",
                about: "数据库概览",
              }[view]
            }
          </span>
          <nav className="header-links" aria-label="网站与账户">
            <button aria-current={view === "discover" && days === "7" ? "page" : undefined}
              onClick={() => { navigate("discover"); setDays("7"); }}>每日上新</button>
            <button aria-current={view === "about" ? "page" : undefined}
              onClick={() => navigate("about")}>关于</button>
            {!account.user && (
              <>
                <Link className="header-register" href="/register">注册</Link>
                <Link className="header-login" href="/login">登录</Link>
              </>
            )}
            <div className="user-control">
              <button className="avatar-toggle" popoverTarget="user-navigation" aria-label="用户菜单">
                <span className="avatar-face">{account.user
                  ? Array.from(account.user.displayName || "我")[0] : <Icon name="user" />}</span>
                <span className="avatar-caret" aria-hidden="true" />
              </button>
              <div id="user-navigation" className="user-navigation" popover="auto" ref={userMenu}>
                <p>{account.user?.displayName || "访客"}</p>
                <button onClick={() => { userMenu.current?.hidePopover(); navigate("library"); }}>
                  <Icon name="folder" />我的文献库
                </button>
                {account.user && <button onClick={() => { userMenu.current?.hidePopover(); navigate("history"); }}>
                  <Icon name="clock" />最近阅读
                </button>}
                {account.user ? (
                  <button onClick={() => { userMenu.current?.hidePopover(); setAccountOpen(true); }}>
                    <Icon name="user" />账户设置
                  </button>
                ) : (
                  <>
                    <Link href="/login" onClick={() => userMenu.current?.hidePopover()}>
                      <Icon name="user" />登录账号
                    </Link>
                    <Link href="/register" onClick={() => userMenu.current?.hidePopover()}>
                      <Icon name="plus" />注册新账号
                    </Link>
                  </>
                )}
              </div>
            </div>
          </nav>
        </header>
        <main id="main-content">
          {(account.phase !== "guest" || view === "library") && <div className="account-status" aria-live="polite">
            <span>{account.phase === "loading" ? "正在连接账户…" : account.phase === "guest" ? "游客文献库 · 仅保存在此浏览器" : account.phase === "expired" ? "登录已失效，请重新登录后继续同步" : account.phase === "unavailable" ? "账户连接暂不可用" : account.syncing ? "正在同步修改…" : account.hasPending ? "有尚未同步的修改" : "个人文献库 · 已连接账户"}</span>
            {account.error && <span className="sync-error">{account.error}</span>}
            {(account.error || account.phase === "expired") && <button onClick={account.retry}>重新连接</button>}
            {account.hasPending && account.user && <><button onClick={account.retry}>重试同步</button><button onClick={account.exportDrafts}>导出未同步草稿</button></>}
            {account.phase === "unavailable" && !account.user && <button onClick={account.useGuest}>使用游客模式</button>}
            {(account.phase === "guest" || account.phase === "expired") && <button onClick={() => setAccountOpen(true)}>登录账号</button>}
            {account.user && !!account.entries.length && <button onClick={() => {setAccountTab("import"); setAccountOpen(true);}}>导入本地文献（{account.entries.length}）</button>}
          </div>}
          {view === "history" && <section className="history-section"><div className="page-intro"><h1>最近阅读</h1><p>按最近打开顺序，保留最近 100 篇。</p></div>{!account.user ? <div className="empty"><p>登录后可保存和查看阅读记录。</p><button className="primary" onClick={() => setAccountOpen(true)}>登录账号</button></div> : !account.history.length ? <div className="empty"><p>打开一篇文献详情，即可在这里继续阅读。</p></div> : <div className="catalog-section">{account.history.map((a, i) => card(articles.find(item => keyOf(item) === keyOf(a)) || a, i))}</div>}</section>}
          {(view === "home" || view === "discover") && (
            <section className="discovery-hero" aria-labelledby="discovery-title">
              <div className="discovery-copy">
                <h1 id="discovery-title"><span className="paper-mark" aria-hidden="true" />发现研究数据</h1>
                {view === "home" ? (
                  <>
                    {(() => {
                      const autoQuestion = !modePinned && looksLikeResearchQuestion(homeQuery);
                      const effectiveQuestion = modePinned ? questionMode : (questionMode || autoQuestion);
                      return (
                        <form className="search-composer" role="search" onSubmit={event => {
                          event.preventDefault();
                          const trimmed = homeQuery.trim();
                          if (effectiveQuestion) {
                            setNeed(trimmed);
                            if (trimmed.length >= 4) pendingAutoResearch.current = trimmed;
                            navigate("research");
                          } else {
                            navigate("discover");
                            setQuery(trimmed);
                          }
                        }}>
                          <input id="catalog-search" type="search" aria-label={effectiveQuestion ? "描述研究问题" : "搜索数据论文"}
                            placeholder={effectiveQuestion ? "描述你的研究问题或数据需求…" : "搜索研究主题、变量或直接输入研究问题…"}
                            value={homeQuery} onChange={event => {
                              const val = event.target.value;
                              setHomeQuery(val);
                              if (!val.trim()) setModePinned(false);
                            }} />
                          <div className="composer-tools">
                            <div className="search-modes" role="group" aria-label="检索方式">
                              <button type="button" aria-pressed={!effectiveQuestion} onClick={() => { setModePinned(true); setQuestionMode(false); }}><Icon name="search" />关键词</button>
                              <button type="button" aria-pressed={effectiveQuestion} onClick={() => { setModePinned(true); setQuestionMode(true); }}><Icon name="sliders" />研究问题</button>
                            </div>
                            {autoQuestion && !questionMode && (
                              <span className="intent-hint">已识别为研究问题，回车开启智能选数</span>
                            )}
                            <button className="submit-search" aria-label={effectiveQuestion ? "智能检索候选数据" : "搜索"} title={effectiveQuestion ? "智能检索候选数据" : "搜索"}><Icon name="arrow" /></button>
                          </div>
                        </form>
                      );
                    })()}
                    <div className="topic-shortcuts">
                      {["城市气候", "遥感", "生物多样性"].map(topic =>
                        <button key={topic} onClick={() => { navigate("discover"); setQuery(topic); }}><Icon name="search" />{topic}</button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="discovery-search">{catalogSearch}</div>
                )}
              </div>
            </section>
          )}
          {view === "research" && (
            <section className="page-intro">
              <div className="eyebrow">RESEARCH DISCOVERY</div>
              <h1>研究检索</h1>
              {currentProject && <p>正在继续课题「{currentProject.name}」 <button onClick={() => setContinuation(undefined)}>结束课题关联</button></p>}
              <p>
                按研究问题、数据对象和学科条件查找文献。
              </p>
            </section>
          )}
          {view === "library" && (
            <section className="page-intro">
              <div className="eyebrow">YOUR RESEARCH COLLECTION</div>
              <h1>我的文献库</h1>
              <p>
                管理收藏、记录笔记并导出文献。
              </p>
              <button
                className="primary"
                onClick={() => download(library)}
                disabled={!library.length}
              >
                导出研究清单（Markdown） <Icon name="arrow" />
              </button>
            </section>
          )}
          {view === 'projects' ? <ProjectWorkspace key={owner + ':' + projectVisit + ':' + (projectSeed?.token || '')} account={account}
            seed={projectSeed?.owner === owner ? projectSeed?.project : undefined} onDirty={setProjectDirty}
            onLogin={() => setAccountOpen(true)} onCompare={compareProject} onResearch={continueProject}
            onStart={() => {setContinuation(undefined); setNeed(''); setResult(null); setRequirementDraft(emptyDraft()); navigate('research');}} />
          : view === "home" ? (
            <>
            <section className="product-intro" aria-labelledby="intro-heading">
              <div className="intro-heading">
                <div>
                  <h2 id="intro-heading">用 DataPaper 找到合适的数据</h2>
                  <p className="intro-sub">每日同步两大顶级数据期刊，提供中文速览卡片与研究问题语义匹配。</p>
                </div>
                <button onClick={() => navigate("discover")}>
                  浏览全部{recentSummary?.totalCount ? ` ${recentSummary.totalCount.toLocaleString()} 篇` : ""}论文 <Icon name="arrow" />
                </button>
              </div>
              <div className="intro-grid">
                <article className="intro-example">
                  <h3>从一个研究问题开始</h3>
                  <p>把研究对象、变量和范围写下来，按你的条件寻找候选数据。</p>
                  <button onClick={() => {
                    const sample = "我想研究城市扩张与地表温度的关系，有哪些覆盖中国城市的遥感数据？";
                    setNeed(sample);
                    pendingAutoResearch.current = sample;
                    navigate("research");
                  }}>
                    <span>我想研究城市扩张与地表温度的关系，有哪些覆盖中国城市的遥感数据？</span>
                    <Icon name="arrow" />
                  </button>
                </article>
                <div className="intro-features">
                  <article><Icon name="book" /><div><h3>每日更新两大来源期刊</h3>
                    <p>持续追踪 Scientific Data 与 Earth System Science Data，通过中文介绍快速速览，再沿 DOI 回到原文核对。</p></div></article>
                  <article><Icon name="folder" /><div><h3>比较候选，留下笔记</h3>
                    <p>并排比较数据集属性，把合适的文献和选择理由存进文献库或课题清单，随时导出。</p></div></article>
                </div>
              </div>
            </section>
            {!!recentFeed.length && (
              <section className="recent-updates" aria-labelledby="recent-updates-heading">
                <div className="recent-header">
                  <div>
                    <h2 id="recent-updates-heading">
                      近期上新
                      {recentSummary?.latestPublishDate && (
                        <span className="recent-meta">
                          最新收录 {recentSummary.latestPublishDate}
                          {recentSummary.latestBatchCount ? ` · 当日 ${recentSummary.latestBatchCount} 篇` : ""}
                        </span>
                      )}
                    </h2>
                  </div>
                  <div className="recent-actions">
                    <button onClick={() => { navigate("discover"); setDays("7"); }}>
                      近 7 天{recentSummary?.recent7Count ? `（${recentSummary.recent7Count}）` : ""}
                    </button>
                    <button onClick={() => navigate("discover")}>
                      全部论文 <Icon name="arrow" />
                    </button>
                  </div>
                </div>
                <div className="recent-grid">
                  {recentFeed.map((a) => (
                    <article className="recent-card" key={keyOf(a)}>
                      <div className="recent-card-top">
                        {a.journal && <span className="journal">{a.journal}</span>}
                        {a.publishDate && <time>{a.publishDate}</time>}
                      </div>
                      <button className="recent-card-title" onClick={() => openArticle(a)}>
                        {a.titleCn || a.title}
                      </button>
                      {(a.interpretationCn || a.abstract) && (
                        <p className="recent-card-desc">{a.interpretationCn || a.abstract}</p>
                      )}
                      {a.Subject && <span className="recent-card-tag">{a.Subject}</span>}
                    </article>
                  ))}
                </div>
              </section>
            )}
            </>
          ) : loadError ? (
            <div className="empty" role="alert">
              <h2>暂时无法读取论文库</h2>
              <p>{loadError}</p>
              <button
                className="primary"
                onClick={() => {
                  setLoadError("");
                  setRetry((n) => n + 1);
                }}
              >
                重新加载
              </button>
              {profilesOnly && <button className="secondary" onClick={() => setProfilesOnly(false)}>返回全部论文</button>}
            </div>
          ) : !data ? (
            <div className="loading" role="status">
              <span className="loader" />
              正在读取论文与来源信息…
            </div>
          ) : (
            <>

              {(view === "discover" || view === "library") && (
                <div className="catalog-layout">
                <section className={`catalog-section density-${density}`}>
                  <div className="section-heading">
                    <div>
                      <div className="eyebrow">
                        {view === "library" ? "COLLECTION" : "THE DATA CATALOG"}
                      </div>
                      <h2>
                        {view === "library" ? "收藏文献" : "浏览数据论文"}{" "}
                        <span>{total.toLocaleString()}</span>
                      </h2>
                    </div>
                    <div className="list-controls"><div className="density-switch" role="group" aria-label="列表密度"><button aria-label="摘要视图" title="摘要视图" aria-pressed={density === "comfortable"} onClick={() => setDensity("comfortable")}><Icon name="list" /></button><button aria-label="紧凑视图" title="紧凑视图" aria-pressed={density === "compact"} onClick={() => setDensity("compact")}><Icon name="compact" /></button></div>
                    <label className="sort-label">
                      排序
                      <select
                        value={sort}
                        onChange={(e) => {
                          setSort(e.target.value);
                          setPage(1);
                        }}
                      >
                        <option value="newest">发表日期 · 从新到旧</option>
                        <option value="oldest">发表日期 · 从旧到新</option>
                        <option value="relevance">关键词相关度</option>
                      </select>
                    </label></div>
                  </div>
                  <div className="filters">
                    {view === "library" && catalogSearch}
                    {view === "discover" && (
                      <div className="discover-filter-row">
                        <div className="time-filters" role="group" aria-label="按时间范围筛选">
                          {(
                            [
                              ["", "全部时间"],
                              ["7", `近 7 天${data.summary.recent7Count ? ` (${data.summary.recent7Count})` : ""}`],
                              ["30", `近 30 天${data.summary.recent30Count ? ` (${data.summary.recent30Count})` : ""}`],
                            ] as const
                          ).map(([value, label]) => (
                            <button
                              key={value || "all"}
                              type="button"
                              aria-pressed={days === value}
                              onClick={() => {
                                setDays(value);
                                if (value) setYear("");
                                setPage(1);
                              }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <label><input type="checkbox" checked={profilesOnly}
                          onChange={e => {setProfilesOnly(e.target.checked); setPage(1);}} /> 只看有数据档案的论文</label>
                      </div>
                    )}
                    <div className="filter-selects"><Icon name="sliders" /><select
                      aria-label="学科筛选"
                      value={subject}
                      onChange={(e) => {
                        setSubject(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="">全部学科</option>
                      {subjects.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                    <select
                      aria-label="期刊筛选"
                      value={journal}
                      onChange={(e) => {
                        setJournal(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="">全部来源期刊</option>
                      {journals.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                    <select aria-label="发表年份" value={year} onChange={e => {setYear(e.target.value); setPage(1);}}><option value="">全部年份</option>{years.map(y => <option key={y}>{y}</option>)}</select></div>
                  </div>
                  <div className="quick-topics">
                    <span>研究主题</span>
                    {["城市", "气候", "水文", "生态", "基因"].map((q) => (
                      <button
                        key={q}
                        className={query === q ? "chosen" : ""}
                        onClick={() => {
                          setQuery(q);
                          setPage(1);
                        }}
                      >
                        {q}
                      </button>
                    ))}
                    {(query || subject || journal || year || days || profilesOnly) && (
                      <button
                        onClick={() => {
                          setQuery("");
                          setSubject("");
                          setJournal("");
                          setYear("");
                          setDays("");
                          setProfilesOnly(false);
                          setPage(1);
                        }}
                      >
                        重置筛选
                      </button>
                    )}
                  </div>
                  <div className="results-caption" aria-live="polite"><span>{query ? `“${query}” · ` : ""}{total.toLocaleString()} 篇文献{days ? ` · 近 ${days} 天` : ""}{subject ? ` · ${subject}` : ""}{year ? ` · ${year}` : ""}</span><span>{density === "compact" ? "紧凑视图" : "摘要视图"}</span></div>
                  {visible.length ? (
                    <div className="paper-grid">
                      {visible.map((a, i) => {
                        const dateKey = (a.publishDate || "").slice(0, 10);
                        const prevDate = i > 0 ? (visible[i - 1].publishDate || "").slice(0, 10) : "";
                        const showDivider = view === "discover" && sort !== "relevance" && dateKey && dateKey !== prevDate;
                        return (
                          <Fragment key={keyOf(a)}>
                            {showDivider && (
                              <div className="date-divider">
                                <time>{dateKey}</time>
                              </div>
                            )}
                            {card(a, i)}
                          </Fragment>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="empty">
                      <Icon name="folder" />
                      <h2>
                        {view === "library" && !library.length
                          ? "你的研究清单，从一篇论文开始"
                          : "暂时没有匹配结果"}
                      </h2>
                      <p>
                        {view === "library" && !library.length
                          ? "浏览数据论文，点击“加入清单”，再进行比较和记录。"
                          : "尝试减少筛选条件，或换用更具体的英文研究词。"}
                      </p>
                      {view === "library" && !library.length && (
                        <button
                          className="primary"
                          onClick={() => navigate("discover")}
                        >
                          去发现论文
                        </button>
                      )}
                    </div>
                  )}
                  {!!total && (
                    <div className="pagination">
                      <span>
                        显示 {(currentPage - 1) * PAGE_SIZE + 1}–
                        {Math.min(currentPage * PAGE_SIZE, total)} /{" "}
                        {total} 篇
                      </span>
                      <div>
                        <button
                          disabled={currentPage === 1}
                          onClick={() => setPage(currentPage - 1)}
                        >
                          上一页
                        </button>
                        <span>
                          {currentPage} / {pages}
                        </span>
                        <button
                          disabled={currentPage === pages}
                          onClick={() => setPage(currentPage + 1)}
                        >
                          下一页
                        </button>
                      </div>
                    </div>
                  )}
                </section>
                <aside className="catalog-rail" aria-label="文献浏览导航">
                  {view === "discover" ? <>
                  <section className="rail-section"><div className="rail-heading"><h2>学科浏览</h2><span>{subjects.length} 个领域</span></div>
                    <div className="subject-list">{subjectCounts.map(({name, count}) => <button key={name} aria-pressed={subject === name} onClick={() => {setSubject(subject === name ? '' : name); setPage(1);}}><span>{name}</span><span>{count.toLocaleString()}</span></button>)}</div>
                  </section>
                  <section className="rail-section journal-section"><div className="rail-heading"><h2>来源期刊</h2></div>{journals.map((name) => <button key={name} aria-pressed={journal === name} onClick={() => {setJournal(journal === name ? '' : name); setPage(1);}}><span className="journal-monogram">{name.charAt(0)}</span><span>{name}</span><Icon name="arrow" /></button>)}</section>
                  <section className="research-entry"><span className="eyebrow">RESEARCH WORKSPACE</span><h3>从一个问题开始</h3><p>描述研究对象、变量与范围，查找相关数据论文。</p><button onClick={() => navigate('research')}>研究检索 <Icon name="arrow" /></button></section>
                  {latest && <p className="index-date">最新论文日期 <time>{latest}</time></p>}
                  </> : <section className="rail-section library-summary"><div className="rail-heading"><h2>我的收藏</h2></div><dl><dt>收藏文献</dt><dd>{library.length}</dd><dt>阅读笔记</dt><dd>{library.filter(a => notes[keyOf(a)]?.trim()).length}</dd></dl><button className="secondary" disabled={!library.length} onClick={() => download(library)}>导出文献与笔记 <Icon name="arrow" /></button></section>}
                </aside>
                </div>
              )}
              {view === "research" && (
                <section className="research-layout">
                  <div>
                    <form className="research-form" onSubmit={research}>
                      <div className="form-heading">
                        <Icon name="search" />
                        <h2>检索条件</h2>

                      </div>
                      <label htmlFor="research-need">研究需求</label>
                      <textarea
                        id="research-need"
                        value={need}
                        onChange={(e) => setNeed(e.target.value)}
                        maxLength={1000}
                        minLength={4}
                        required
                        placeholder="例如：我想比较糖尿病患者的长期健康变化，需要随访数据、临床测量和人群说明。也可以描述实验、调查、组学或机器学习任务。"
                      />
                      <RequirementsForm draft={requirementDraft} onChange={setRequirementDraft} />
                      <div className="form-footer">
                        <span>{need.length}/1000</span>
                        <button
                          className="primary"
                          disabled={busy}
                          type="submit"
                        >
                          {busy ? "正在检索…" : "寻找候选数据"}
                          <Icon name="arrow" />
                        </button>
                      </div>
                    </form>
                    {busy && !result && (
                      <div className="loading" role="status">
                        <span className="loader" />
                        正在从全量论文库中锁定高相关候选…
                      </div>
                    )}
                    {result && (
                      <div className="research-results" aria-live="polite">
                        <div className="result-summary">
                          <div className="result-header-row">
                            <h2>
                              {result.preliminary
                                ? `已初筛锁定 ${result.preliminaryCount || result.recommendations.length} 篇高相关数据，正在深度精排…`
                                : `为这个问题找到 ${result.recommendations.length} 条线索`}
                            </h2>
                            <span className={`mode-badge mode-${result.mode || "local"}`}>
                              {result.preliminary
                                ? "AI 实时分析中…"
                                : result.mode === "ai"
                                  ? "AI 深度筛选与搭配建议"
                                  : result.mode === "local"
                                    ? "全库概念检索匹配"
                                    : "离线快照检索"}
                            </span>
                          </div>
                          <p className="submitted-need">
                            研究需求：{submittedNeed}
                          </p>
                          {!!followUps.length && (
                            <div className="followup-active-tags" aria-label="已应用的追问限定条件">
                              <span>追加限定：</span>
                              {followUps.map(item => (
                                <button key={item} type="button" className="followup-chip" disabled={busy} onClick={() => removeFollowUp(item)} title="点击移除该限定条件">
                                  <span>{item}</span>
                                  <b aria-hidden="true">×</b>
                                </button>
                              ))}
                            </div>
                          )}
                          {(result.preliminary || reasonText(result.answer)) && (
                            <div className={`research-answer${result.preliminary ? " is-streaming" : ""}`}>
                              <strong>选数建议：</strong>
                              <span>
                                {reasonText(result.answer) || (
                                  <em className="streaming-placeholder">
                                    已扫描 {(result.totalCatalog || data.summary.totalCount || 0).toLocaleString()} 篇数据论文并提取下方初筛卡片，正在核对原文摘要生成多源搭配建议…
                                  </em>
                                )}
                              </span>
                            </div>
                          )}
                          {!result.preliminary && (
                            <div className="followup-box">
                              <div className="followup-quick">
                                <span>继续收敛：</span>
                                {[
                                  "优先近五年（2021年及以后）发表或覆盖近期的数据",
                                  "优先高空间或高时间分辨率的数据集",
                                  "仅保留直接观测核心变量、无需二次推算的数据",
                                ].filter(q => !followUps.includes(q)).slice(0, 3).map(preset => (
                                  <button key={preset} type="button" disabled={busy} onClick={() => applyFollowUp(preset)}>
                                    + {preset.replace(/^优先|^仅保留/, "")}
                                  </button>
                                ))}
                              </div>
                              <form className="followup-form" onSubmit={e => { e.preventDefault(); applyFollowUp(followUpInput); }}>
                                <input
                                  type="text"
                                  aria-label="在当前结果基础上追问或追加限定条件"
                                  placeholder="基于当前结果继续追问或追加限定（如：限定长三角区域、只要日尺度数据…）"
                                  maxLength={200}
                                  disabled={busy}
                                  value={followUpInput}
                                  onChange={e => setFollowUpInput(e.target.value)}
                                />
                                <button type="submit" className="secondary" disabled={busy || !followUpInput.trim()}>
                                  追问收敛
                                </button>
                              </form>
                            </div>
                          )}
                          <div className="result-actions">
                            <button className="primary" disabled={Boolean(result.preliminary)} onClick={() => prepareProject(result.recommendations, submittedRequirements || buildRequirements(emptyDraft()), followUps.length ? `${submittedNeed}（${followUps.join("；")}）` : submittedNeed)}>{projectLabel}</button>
                            {currentProject && <button className="secondary" disabled={Boolean(result.preliminary)} onClick={() => prepareProject(result.recommendations, submittedRequirements || buildRequirements(emptyDraft()), followUps.length ? `${submittedNeed}（${followUps.join("；")}）` : submittedNeed, true)}>另存为新课题</button>}
                          </div>
                          {!result.preliminary && !result.recommendations.length && <p>尝试放宽追问限定条件或调整关键词。</p>}
                        </div>
                        <div className={`paper-grid single${result.preliminary ? " is-preliminary" : ""}`}>
                          {result.recommendations.map(card)}
                        </div>
                      </div>
                    )}
                  </div>
                  <aside className="research-examples">
                    {!!recentQueries.length && (
                      <div className="research-history">
                        <div className="rail-heading">
                          <h2>最近检索</h2>
                          <button type="button" onClick={() => {
                            setRecentQueries([]);
                            try { localStorage.removeItem("datapaper:recent-research"); } catch { /* ignore */ }
                          }}>清空</button>
                        </div>
                        {recentQueries.map((item) => (
                          <button key={item} type="button" onClick={() => { setNeed(item); document.getElementById("research-need")?.focus(); }}>
                            <span>{item}</span>
                            <Icon name="arrow" />
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="rail-heading"><h2>检索示例</h2></div><p>选择示例，再按研究方向调整。</p>{examples.map((example, i) => <button key={example} onClick={() => {setNeed(example); document.getElementById('research-need')?.focus();}}><span>0{i + 1}</span><b>{example}</b><Icon name="arrow" /></button>)}<div className="research-tip"><Icon name="book" /><p>可以同时设置多个学科条件，并区分必须条件与偏好。</p></div>
                  </aside>
                </section>
              )}
              {view === "about" && (
                <section className="about">
                  <div className="page-intro"><h1>数据库概览</h1><p>DataPaper · Research Intelligence</p></div>
                  <div className="about-grid">
                    <article><h2>文献收录</h2><dl><dt>文献数量</dt><dd>{(data.summary.totalCount || 0).toLocaleString()}</dd><dt>来源期刊</dt><dd>{journals.length}</dd>{latest && <><dt>最新发表</dt><dd>{latest}</dd></>}</dl></article>
                    <article><h2>期刊来源</h2><a href="https://www.nature.com/sdata/" target="_blank" rel="noreferrer">Scientific Data ↗</a><a href="https://essd.copernicus.org/" target="_blank" rel="noreferrer">Earth System Science Data ↗</a></article>
                    <article><h2>文献管理与课题工作台</h2><p>支持游客本地暂存与登录账号多端云同步，可收藏文献、记录阅读笔记、建立课题筛选清单并导出 Markdown 报告。</p><p>所有推荐依据均基于论文公开标题与摘要，具体数据许可与文件细节请沿 DOI 前往原文核实。</p></article>
                  </div>
                </section>
              )}
            </>
          )}
          <footer className="footer">
            <span>
              DataPaper <b> / </b> 为研究发现数据
            </span>
            <span className="footer-right">
              <a
                className="icp-link"
                href="https://beian.miit.gov.cn/"
                target="_blank"
                rel="noreferrer"
              >
                宁ICP备2026005109号
              </a>
              <b> · </b>
              <span>Research Intelligence</span>
            </span>
          </footer>
        </main>
      </div>
      {!!compare.length && (
        <div className="compare-bar">
          <span>
            <b>{compare.length}</b> 篇候选论文
          </span>
          <button onClick={() => setCompare([])}>清空</button>
          <button
            className="primary"
            disabled={compare.length < 2}
            onClick={() => setComparing(true)}
          >
            比较数据集 <Icon name="arrow" />
          </button>
        </div>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      <dialog
        ref={dialog}
        className={selected && !comparing ? "detail-drawer" : undefined}
        onCancel={() => {
          setSelected(null);
          setComparing(false);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setSelected(null);
            setComparing(false);
          }
        }}
        aria-labelledby="dialog-title"
      >
        <div className="dialog-toolbar">
          <span>{comparing ? "数据集比较" : "文献详情"}</span>
          <div className="dialog-toolbar-actions">
            {selected && !comparing && (
              <>
                <button type="button" onClick={() => void copyShareLink(selected)}>复制链接</button>
                <button type="button" onClick={() => void copyText(formatBibtex(selected), "已复制 BibTeX 引用")}>BibTeX</button>
                <button type="button" onClick={() => void copyText(formatGbt7714(selected), "已复制 GB/T 7714 引用")}>复制引用</button>
              </>
            )}
            <button
              className="dialog-close"
              aria-label="关闭详情"
              onClick={() => {
                setSelected(null);
                setComparing(false);
              }}
            >
              ×
            </button>
          </div>
        </div>
        <div className="dialog-content">
          {selected && (
            <>
              <div className="eyebrow">ARTICLE</div>
              <h2 id="dialog-title">{selected.titleCn || selected.title}</h2>
              {selected.titleCn && <p>{selected.title}</p>}
              <div className="detail-meta">
                {(selected.journal || selected.publishDate) && <p>{[selected.journal, selected.publishDate].filter(Boolean).join(' · ')}</p>}
                {selected.doi && <p>DOI: {selected.doi}</p>}
                {selected.authors && <p>{selected.authors}</p>}
              </div>
              <div className="detail-actions">
                {sourceUrl(selected) && (
                  <a
                    className="primary"
                    target="_blank"
                    rel="noreferrer"
                    href={sourceUrl(selected)}
                  >
                    前往原文 <Icon name="link" />
                  </a>
                )}
                {repositoryUrlOf(selected) && (
                  <a
                    className="secondary"
                    target="_blank"
                    rel="noreferrer"
                    href={repositoryUrlOf(selected)}
                  >
                    数据仓库 <Icon name="link" />
                  </a>
                )}
                <button
                  className="secondary"
                  onClick={() => toggleSaved(selected)}
                >
                  {saved.includes(keyOf(selected))
                    ? "移出文献库"
                    : "加入文献库"}
                </button>
                <button
                  className="secondary"
                  onClick={() => toggleCompare(selected)}
                >
                  {compare.includes(keyOf(selected)) ? "取消比较" : "加入比较"}
                </button>
              </div>
              {selected.interpretationCn && (
                <>
                  <h3>内容简介</h3>
                  <p>{selected.interpretationCn}</p>

                </>
              )}
              {selected.abstract ? (
                <><h3>摘要</h3><p className="full-abstract">{selected.abstract}</p></>
              ) : (
                !selected.interpretationCn && (
                  <p className="missing-abstract-note">该条目来源暂未提供公开摘要，仅收录原始标题与发表元数据；请点击上方“前往原文”查看完整数据说明与下载入口。</p>
                )
              )}
              <DatasetAttributes profile={selected.dataProfile} />
              <AttributeAssessment assessment={selected.requirementsAssessment} fallback={sourceUrl(selected)} />
              <label className="note-label" htmlFor="paper-note">
                我的研究笔记 <span>{account.user ? account.drafts[keyOf(selected)] ? "尚未同步" : "保存至账号" : "仅保存至此浏览器"}</span>
              </label>
              <textarea
                id="paper-note"
                maxLength={account.user ? 20000 : 5000}
                disabled={!account.editable}
                value={notes[keyOf(selected)] || ""}
                onChange={(e) =>
                  account.editNote(selected, e.target.value)
                }
                placeholder="记录研究思路、引用和阅读笔记…"
              />
              {account.error && account.user && <div className="account-error" role="alert"><p>{account.error}</p><button className="secondary" onClick={account.retry}>重试同步</button><button className="secondary" onClick={account.exportDrafts}>导出未同步草稿</button></div>}
              {account.drafts[keyOf(selected)]?.conflict && <div className="note-conflict" role="alert"><p>另一处已更新这篇笔记。你的编辑仍保留在上方，请核对服务器版本：</p><pre>{account.drafts[keyOf(selected)].conflict?.text || "（笔记已清空）"}</pre><button className="secondary" onClick={() => account.resolveNote(keyOf(selected), true)}>合并两版并保存</button><button className="secondary" onClick={() => account.resolveNote(keyOf(selected), false)}>使用服务器版本</button></div>}
              <button
                className="secondary"
                onClick={() => download([selected])}
              >
                导出这篇论文与笔记
              </button>
            </>
          )}
          {comparing && (
            <>
              <DatasetComparison articles={comparison} requirements={comparisonRequirements || submittedRequirements}
                projectLabel={projectLabel} saveProject={(items, req) => prepareProject(items, req, view === 'projects' ? currentProject?.question || '' : submittedNeed || query)}
                apply={setComparisonRequirements} download={(items, req) => download(items, req, true)} />
              <details className="compare-papers"><summary>查看论文信息与摘要</summary>

              <div className="table-scroll">
                <table style={{minWidth: 110 + comparison.length * 280}}>
                  <thead>
                    <tr>
                      <th>比较维度</th>
                      {comparison.map((a) => (
                        <th key={keyOf(a)}>{a.titleCn || a.title}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      "期刊",
                      "发表日期",
                      "学科",
                      "中文介绍",
                      "原文摘要",
                      "原文",
                    ].filter(row => comparison.some(a => ({'期刊': a.journal, '发表日期': a.publishDate, '学科': a.Subject, '中文介绍': a.interpretationCn, '原文摘要': a.abstract, '原文': sourceUrl(a)})[row])).map((row) => (
                      <tr key={row}>
                        <th>{row}</th>
                        {comparison.map((a) => (
                          <td key={keyOf(a)}>
                            {row === "期刊" ? (
                              a.journal
                            ) : row === "发表日期" ? (
                              a.publishDate
                            ) : row === "学科" ? (
                              a.Subject
                            ) : row === "中文介绍" ? (
                              a.interpretationCn
                            ) : row === "原文摘要" ? (
                              a.abstract
                            ) : row === "原文" ? (
                              sourceUrl(a) ? (
                                <a
                                  href={sourceUrl(a)}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  查看原文 ↗
                                </a>
                              ) : (
                                null
                              )
                            ) : (
                              null
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </details>
            </>
          )}
        </div>
      </dialog>
      {accountOpen && <AccountPanel key={`${account.user?.id || "guest"}-${accountTab}`} account={account} open={accountOpen} initialMode={accountTab} close={() => {setAccountOpen(false); setAccountTab("profile");}} />}
    </div>
  );
}
