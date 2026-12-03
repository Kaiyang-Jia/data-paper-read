import type { Assessment, DataProfile, Requirements } from './requirements';
export type Article = {
  id?: string;
  title: string;
  titleCn?: string;
  interpretationCn?: string;
  chineseProcessing?: {model: string; generatedAt: string; status: string; basis: string; revision: string};
  abstract?: string;
  publishDate?: string;
  doi?: string;
  url?: string;
  authors?: string;
  tags?: string[];
  Subject?: string;
  journal?: string;
  reason?: string;
  matchedTerms?: string[];
  evidence?: { field: string; text: string };
  evidenceStatus?: string;
  dataProfile?: DataProfile | null;
  requirementsAssessment?: Assessment;
};
export type Catalog = {
  articles: Article[];
  summary: { generatedAt?: string; source?: string; totalCount?: number; subjects?: string[]; journals?: string[]; years?: string[]; subjectCounts?: Record<string, number>; latestPublishDate?: string; latestBatchCount?: number; recent7Count?: number; recent30Count?: number };
  pagination?: {page: number; total: number; size: number};
  capabilities?: {
    assistant: boolean;
    datasetProfiles?: boolean;
    generationConfigured?: boolean;
    semanticConfigured?: boolean;
  };
};
export type ResearchResult = {
  mode: string;
  answer: string;
  recommendations: Article[];
  requirements?: Requirements;
  followUps?: string[];
  preliminary?: boolean;
  preliminaryCount?: number;
  totalCatalog?: number;
};
export function looksLikeResearchQuestion(input: string): boolean {
  const text = input.trim();
  if (text.length < 8) return false;
  if (/^10\.\d{4,9}\//.test(text)) return false;
  if (/[？?。！!]/.test(text)) return true;
  if (
    /(?:我想要?|我正在|请问|帮我|有哪些|有没有|是否有|如何|怎么|什么|哪些|关系|影响|关联|数据集推荐|需要.*数据|寻找.*数据|覆盖.*数据)/.test(
      text,
    )
  ) {
    return true;
  }
  return text.length >= 14 && /[\u4e00-\u9fff]{6,}/.test(text);
}
export const keyOf = (a: Article) =>
  (a.doi || a.url || a.title).trim().toLowerCase();
export function sourceUrl(a: Article) {
  if (a.doi && /^10\.\d{4,9}\//.test(a.doi))
    return `https://doi.org/${encodeURI(a.doi).replace(/[?#]/g, encodeURIComponent)}`;
  try {
    const url = new URL(a.url || "");
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}
export function repositoryUrlOf(a: Article) {
  const raw = a.dataProfile?.repositoryUrl?.trim() || "";
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}
export function formatBibtex(a: Article) {
  const year = (a.publishDate || "").slice(0, 4) || "n.d.";
  const firstAuthor = (a.authors || "datapaper").split(/[,;]/)[0].trim().split(/\s+/).pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "datapaper";
  const key = `${firstAuthor}${year}`;
  const lines = [
    `@article{${key},`,
    `  title = {${a.title}},`,
    ...(a.authors ? [`  author = {${a.authors}},`] : []),
    ...(a.journal ? [`  journal = {${a.journal}},`] : []),
    ...(year !== "n.d." ? [`  year = {${year}},`] : []),
    ...(a.doi ? [`  doi = {${a.doi}},`] : []),
    ...(sourceUrl(a) ? [`  url = {${sourceUrl(a)}},`] : []),
    `}`,
  ];
  return lines.join("\n");
}
export function formatGbt7714(a: Article) {
  const year = (a.publishDate || "").slice(0, 4);
  const parts = [
    a.authors ? `${a.authors}.` : "",
    `${a.title}[J].`,
    a.journal ? `${a.journal},` : "",
    year ? `${year}.` : "",
    a.doi ? `DOI:${a.doi}.` : sourceUrl(a),
  ].filter(Boolean);
  return parts.join(" ");
}
// Exclude processing notices and placeholder values from presentation only.
export function contentText(value?: string): string {
  if (!value?.trim()) return '';
  const text = value.trim();
  if (/^(暂无数据|未提供|未识别|未分类|待核实|未知|N\/A|null|none|-)$/i.test(text)) return '';
  return text.split(/(?<=[。！？\n])/).filter(part => !/仅依据标题|当前缺少摘要|尚未人工复核|模型整理|信息尚未验证|仅供参考|需.*(?:查看原文核实|进一步核实)|待核实|待复核|需复核|需核验|尚未验证|尚未核验|尚未进行模型|仅元数据|AI整理|AI解读|智能提取|模型判断|依据[：:]标题/.test(part)).join('').trim();
}
// Preserve legitimate verification guidance in Q&A answers and per-paper recommendation reasons.
export function reasonText(value?: string): string {
  if (!value?.trim()) return '';
  const text = value.trim();
  if (/^(暂无数据|未提供|未识别|未分类|未知|相关文献|N\/A|null|none|-)$/i.test(text)) return '';
  return text;
}
export function presentArticle(a: Article): Article {
  return {...a, titleCn: contentText(a.titleCn), abstract: contentText(a.abstract),
    interpretationCn: a.chineseProcessing?.basis === 'title' ? '' : contentText(a.interpretationCn),
    journal: contentText(a.journal), publishDate: contentText(a.publishDate),
    Subject: contentText(a.Subject), authors: contentText(a.authors), doi: contentText(a.doi)};
}
export function normalizeCatalog(payload: Catalog): Catalog {
  if (!payload || !Array.isArray(payload.articles))
    throw new Error("论文数据格式异常");
  const seen = new Set<string>();
  const articles = payload.articles
    .filter((a) => {
      if (!a || typeof a.title !== "string" || !a.title.trim()) return false;
      const key = keyOf(a);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((a) => ({
      ...presentArticle(a),
      tags: Array.isArray(a.tags)
        ? a.tags.filter((t) => typeof t === "string")
        : [],
    }));
  return { ...payload, articles };
}
const concepts: Record<string, string[]> = {
  地表温度: ["land surface temperature", "lst", "thermal infrared", "地表温度", "陆表温度"],
  海表温度: ["sea surface temperature", "sst", "海表温度", "海温"],
  城市扩张: ["urban expansion", "urban growth", "urban sprawl", "impervious surface", "built-up", "settlement footprint", "building height", "不透水面", "建成区", "城市增长", "建筑高度"],
  城市增长: ["urban growth", "urban expansion", "built-up", "building height"],
  不透水面: ["impervious surface", "impervious", "built-up"],
  建成区: ["built-up", "urban extent", "settlement footprint"],
  建筑高度: ["building height", "3d building", "urban morphology"],
  热岛: ["urban heat island", "heat island", "suhi", "uhi", "land surface temperature", "temperature"],
  极端高温: ["extreme heat", "heatwave", "heat stress"],
  夜间灯光: ["nighttime light", "viirs", "dmsp"],
  遥感: ["remote sensing", "satellite", "landsat", "sentinel", "modis"],
  土地利用: ["land use", "land cover", "lulc"],
  土地覆盖: ["land cover", "land use", "lulc"],
  土地: ["land use", "land cover"],
  植被: ["vegetation", "ndvi", "evi", "leaf area"],
  森林: ["forest", "canopy", "tree cover"],
  碳排放: ["carbon emission", "co2 emission", "carbon dioxide", "greenhouse gas", "carbon budget", "anthropogenic emission", "碳排放", "二氧化碳"],
  气候: ["climate", "climatic", "cmip6"],
  降水: ["precipitation", "rainfall"],
  气温: ["air temperature", "near-surface temperature", "temperature"],
  温度: ["temperature", "thermal"],
  干旱: ["drought", "spei", "soil moisture"],
  土壤水分: ["soil moisture", "root-zone moisture"],
  土壤: ["soil"],
  水文: ["hydrolog", "streamflow", "runoff", "river"],
  河流: ["river", "streamflow"],
  海洋: ["ocean", "marine", "sea surface"],
  空气质量: ["air quality", "pm2.5", "ozone", "aerosol"],
  污染: ["pollution", "pollutant"],
  微塑料: ["microplastic", "plastic debris"],
  城市: ["urban", "city", "cities"],
  中国: ["china", "chinese"],
  全球: ["global", "worldwide"],
  生态: ["ecolog", "ecosystem"],
  生物多样性: ["biodiversity", "species"],
  单细胞: ["single-cell", "single cell", "scrna-seq", "snrna-seq", "cell atlas"],
  细胞类型: ["cell type", "cell-type", "cell atlas", "single-cell", "细胞类型", "细胞图谱"],
  基因组: ["genome", "genomic", "chromosome-level", "haplotype"],
  转录组: ["transcriptome", "rna-seq", "gene expression"],
  基因表达: ["gene expression", "rna-seq", "transcriptom"],
  基因: ["gene", "genom"],
  蛋白质: ["protein", "proteom"],
  微生物: ["microbiome", "microbial", "metagenom"],
  小鼠: ["mouse", "mice", "murine"],
  糖尿病: ["diabetes", "diabetic", "glycemic", "blood glucose"],
  临床: ["clinical", "patient", "cohort"],
  患者: ["patient", "patients", "clinical"],
  随访: ["longitudinal", "follow-up", "cohort"],
  肿瘤: ["cancer", "tumor", "tumour", "oncolog"],
  机器学习: ["machine learning", "deep learning", "training dataset", "neural network", "机器学习"],
  文本分类: [
    "text classification", "document classification", "topic classification",
    "sentiment classification", "conflict classification", "free-text classification",
    "text categorization", "文本分类", "自由文本分类", "冲突分类",
    "natural language", "nlp", "corpus",
  ],
  人工标注: [
    "human-annotated", "manually annotated", "manual annotation", "expert-annotated",
    "hand-labeled", "manually labeled", "人工标注", "手动标注", "手工标注", "专家标注",
    "annotated", "labeled", "ground truth",
  ],
  标注: ["annotated", "annotation", "labeled", "labelled", "ground truth", "标注"],
  中文文本: [
    "chinese text", "chinese corpus", "chinese dataset", "chinese language",
    "chinese legal", "chinese named entity", "mandarin",
    "中文文本", "中文数据集", "中文语料", "中文",
  ],
  中文: ["chinese text", "chinese corpus", "chinese dataset", "chinese language", "mandarin", "中文", "汉语", "繁体中文"],
  语料库: ["corpus", "corpora", "语料库", "语料"],
  信息抽取: ["information extraction", "named entity", "ner", "entity recognition", "relation extraction", "信息抽取", "命名实体识别", "实体标注"],
  人口: ["population", "demographic"],
  农业: ["agricultur", "crop", "cropland"],
  交通: ["traffic", "transportation", "mobility", "road network"],
};
const broadAliasLabels: Record<string, string> = {
  temperature: "温度观测",
  thermal: "热学/热红外",
  corpus: "文本语料库",
  corpora: "文本语料库",
  nlp: "自然语言处理",
  "natural language": "自然语言处理",
  annotated: "数据标注",
  annotation: "数据标注",
  labeled: "标签标注",
  labelled: "标签标注",
  "ground truth": "真值标注",
  benchmark: "基准评测",
  "building height": "建筑高度",
  "built-up": "建成区",
  "settlement footprint": "聚落足迹",
};
const asciiStems = new Set([
  "agricultur", "hydrolog", "ecolog", "transcriptom", "proteom", "metagenom", "genom", "oncolog",
]);
const broadModifiers = new Set([
  "中国", "china", "chinese", "全球", "global", "worldwide",
  "城市", "urban", "city", "cities", "临床", "患者", "随访", "长期", "年度", "逐日",
]);
const stopWords = new Set([
  "我", "想", "要", "做", "的", "了", "和", "与", "或", "及", "以及",
  "哪些", "什么", "如何", "有没有", "请问", "研究", "分析", "关系", "影响",
  "数据", "数据集", "数据库", "数据论文", "论文", "覆盖", "相关", "需要", "用中文",
]);
const fillerPattern =
  /(?:我想要?|我正在|请问|帮我|请用中文介绍|用中文介绍|研究|分析|探讨|比较|有哪些|有没有|之间的(?:关系|关联)|的(?:关系|关联|影响|变化)|覆盖|关于|相关的?|数据论文|数据集|数据库|数据)/g;
const sortedConceptKeys = Object.keys(concepts).sort((a, b) => b.length - a.length);

type ConceptGroup = { label: string; aliases: string[]; core: boolean };

function extractConceptGroups(query: string): ConceptGroup[] {
  const lowered = query.toLowerCase().trim();
  if (!lowered) return [];
  const baseTerms: string[] = [];
  let remainder = lowered
    .replace(fillerPattern, " ")
    .replace(/[，。？！；：、（）()\[\]【】“”"'?,!;:]+/g, " ");
  for (const key of sortedConceptKeys) {
    if (lowered.includes(key)) {
      baseTerms.push(key);
      remainder = remainder.split(key).join(" ");
    }
  }
  for (const m of lowered.matchAll(/[a-z0-9][a-z0-9._-]{1,30}/g)) {
    if (!stopWords.has(m[0]) && !/^\d+$/.test(m[0])) baseTerms.push(m[0]);
  }
  for (const part of remainder.split(/(?:与|和|及|以及|的|之|\s+)/)) {
    const trimmed = part.trim();
    if (/[\u4e00-\u9fff]{2,}/.test(trimmed) && !stopWords.has(trimmed)) {
      baseTerms.push(trimmed);
    }
  }
  const uniqueBase = [...new Set(baseTerms)];
  const compounds = uniqueBase.filter((t) => t.length >= 3 && t in concepts);
  const groups = uniqueBase.map((label) => {
    const aliases = [...new Set([label, ...(concepts[label] || [])])];
    const subsumed = compounds.some((c) => c !== label && c.includes(label));
    const core = !broadModifiers.has(label) && !subsumed;
    return { label, aliases, core };
  });
  if (groups.length && !groups.some((g) => g.core)) {
    for (const g of groups) g.core = true;
  }
  return groups;
}

export function queryTerms(query: string) {
  const groups = extractConceptGroups(query);
  return [...new Set(groups.flatMap((g) => g.aliases))];
}

function termHits(text: string, term: string): boolean {
  if (!term || !text.includes(term)) return false;
  if (/^[a-z0-9]+$/.test(term)) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return asciiStems.has(term)
      ? new RegExp(`\\b${escaped}`).test(text)
      : new RegExp(`\\b${escaped}s?\\b`).test(text);
  }
  return true;
}

function inspectArticleMatch(a: Article, groups: ConceptGroup[], isRelational = false) {
  const titleTags = `${a.title} ${a.titleCn || ""} ${(a.tags || []).join(" ")}`.toLowerCase();
  const safeInterp = a.chineseProcessing?.basis === "title" ? "" : contentText(a.interpretationCn);
  const body = `${a.abstract || ""} ${safeInterp} ${a.Subject || ""}`.toLowerCase();
  let score = 0;
  let coreHits = 0;
  let exactCoreHits = 0;
  const hasCore = groups.some((g) => g.core);
  const coreLabelsAll = groups.filter((g) => g.core).map((g) => g.label);
  const verifiedLabels: string[] = [];
  const titleHitLabels = new Set<string>();
  const matchedCoreLabels: string[] = [];
  const matchedAliases: string[] = [];

  for (const g of groups) {
    let bestWeight = 0;
    let bestAlias = "";
    let matchedExact = false;
    let hitTitle = false;

    for (const alias of g.aliases) {
      const inTitle = termHits(titleTags, alias);
      const inBody = inTitle || termHits(body, alias);
      if (!inBody) continue;
      const isBroadFallback = alias !== g.label && alias in broadAliasLabels;
      const decay = isBroadFallback ? 0.42 : 1.0;
      const w = (g.core ? (inTitle ? 10 : 4) : (inTitle ? 2 : 0.8)) * decay;
      if (!isBroadFallback) matchedExact = true;
      if (inTitle) hitTitle = true;
      if (w > bestWeight) {
        bestWeight = w;
        bestAlias = alias;
      }
    }
    if (bestWeight <= 0) continue;
    score += bestWeight;
    const honest = matchedExact || !(bestAlias in broadAliasLabels)
      ? g.label
      : broadAliasLabels[bestAlias];
    if (g.core) {
      coreHits += 1;
      if (honest === g.label) {
        exactCoreHits += 1;
        matchedCoreLabels.push(g.label);
      }
    }
    if (!verifiedLabels.includes(honest)) verifiedLabels.push(honest);
    if (hitTitle) titleHitLabels.add(honest);
    if (bestAlias && !matchedAliases.includes(bestAlias)) matchedAliases.push(bestAlias);
  }

  if (hasCore && coreHits === 0) score = 0;
  else if (coreHits >= 2 && coreLabelsAll.length >= 2) {
    const coverage = (exactCoreHits + 0.35 * (coreHits - exactCoreHits)) / coreLabelsAll.length;
    score *= 1 + 0.45 * coverage;
  }

  const missingCoreLabels = coreLabelsAll.length >= 2
    ? coreLabelsAll.filter((l) => !matchedCoreLabels.includes(l))
    : [];

  return {
    score,
    verifiedLabels,
    titleHitLabels,
    matchedCoreLabels,
    missingCoreLabels,
    isRelational,
    matchedAliases,
  };
}

export function matchScore(a: Article, query: string) {
  const groups = extractConceptGroups(query);
  if (!groups.length) return 0;
  const isRel = /关系|关联|影响|作用|耦合|响应|协同|驱动|效应/.test(query);
  return inspectArticleMatch(a, groups, isRel).score;
}

const genericTags = new Set(["数据集", "数据库", "数据", "数据论文", "基准数据集", "开放数据", "科学数据"]);
const usagePattern = /(?:可用于|可能用于|适用于|可支持|旨在支撑|有助于|能够支持|支持[^。，；]{2,20}(?:研究|建模|评估|验证|分析|开发|监测|预测|训练|识别)|为[^。，；]{2,22}提供(?:基准|基础|支持|资源|依据))/;
const factPattern = /(?:包含|涵盖|覆盖|收录|汇编|构建|整合|采集方式为|提供|基于|记录了|标注了|\d+\s*(?:条|个|份|张|篇|种|名|例|年|米|km|m\b))/;
const leadPronounPattern = /^(?:该数据集和任务框架|该数据对象|该数据资源|该数据集|该数据库|该研究|该资源|该工作|本研究|这项工作|本数据集|数据集|数据|研究|在?采集上，?|其特点是|摘要显示其?|此外，?|同时，?)/;

function clipByClause(text: string, maxLen = 74): string {
  const clean = text.replace(/^[ ，,、；;。]+|[ ，,、；;。]+$/g, "");
  if (clean.length <= maxLen) return clean;
  const clauses = clean.split(/[，；;]|,(?!\d)/).map((c) => c.trim()).filter(Boolean);
  let acc = "";
  for (const clause of clauses) {
    const cand = acc ? `${acc}，${clause}` : clause;
    if (cand.length > maxLen) break;
    acc = cand;
  }
  return acc.length >= 10 ? acc : `${clean.slice(0, maxLen).replace(/[，,、；; ]+$/g, "")}…`;
}

function dedupSubsumedLabels(labels: string[]): string[] {
  const out: string[] = [];
  for (const item of labels) {
    if (labels.some((other) => other !== item && other.includes(item))) continue;
    if (!out.includes(item)) out.push(item);
  }
  return out;
}

function subjectVerificationHint(subject?: string): string {
  if (subject === "AI与计算") return "具体任务定义、语种分布与标注规范请结合原文确认。";
  if (subject === "医学与健康") return "具体入组标准、随访指标与获取权限请结合原文确认。";
  if (subject === "生物与组学") return "具体物种品系、测序平台与样本规模请结合原文确认。";
  if (subject === "地理与环境") return "具体时空分辨率、覆盖年份与指标定义请结合原文确认。";
  if (subject === "工程与材料") return "具体试验工况、传感器参数与采样频率请结合原文确认。";
  if (subject === "社会科学") return "具体编码口径、抽样范围与获取方式请结合原文确认。";
  return "具体指标定义、覆盖范围与使用条件请结合原文确认。";
}

function extractArticleHighlights(a: Article): { factClause: string; usageClause: string } {
  if (a.chineseProcessing?.basis === "title") return { factClause: "", usageClause: "" };
  const clean = contentText(a.interpretationCn);
  if (!clean) return { factClause: "", usageClause: "" };
  const sentences = clean
    .split(/(?<=[。！？\n])/)
    .map((s) => s.trim().replace(/[。；; ]+$/g, ""))
    .filter(Boolean);
  if (!sentences.length) return { factClause: "", usageClause: "" };

  let usageClause = "";
  let factClause = "";
  for (let i = 0; i < sentences.length; i++) {
    const sent = sentences[i];
    const uMatch = !usageClause ? usagePattern.exec(sent) : null;
    if (uMatch) {
      const tail = sent.slice(uMatch.index).replace(/^[ ，,；;。]+/, "");
      const stripped = tail.replace(leadPronounPattern, "").replace(/^[ ，,；;。]+|[，,、；; ]+$/g, "");
      if (stripped) {
        usageClause = clipByClause(stripped, 76);
        continue;
      }
    }
    if (i >= 1 && !factClause && !sent.includes("未在摘要中说明") && !sent.includes("摘要未说明")) {
      if (factPattern.test(sent)) {
        const stripped = sent.replace(leadPronounPattern, "").replace(/^[ ，,；;。]+|[，,、；; ]+$/g, "");
        if (stripped) factClause = clipByClause(stripped, 74);
      }
    }
  }
  if (!factClause && sentences.length) {
    const first = sentences[0].replace(leadPronounPattern, "").replace(/^[ ，,；;。]+|[，,、；; ]+$/g, "");
    if (first && first !== usageClause && !first.includes("未在摘要中说明")) {
      factClause = clipByClause(first, 72);
    }
  }
  return { factClause, usageClause };
}

function buildLocalReason(a: Article, info: ReturnType<typeof inspectArticleMatch>, terms: string[]): string {
  const verified = dedupSubsumedLabels(info.verifiedLabels);
  const { titleHitLabels, isRelational } = info;
  const ownTags = (a.tags || [])
    .filter((t) => !genericTags.has(t) && !verified.includes(t) && !verified.some((v) => v.includes(t)))
    .slice(0, 3);
  let anchor = "";
  if (verified.length) {
    const shown = verified.slice(0, 3).join("、");
    const hitTitle = verified.slice(0, 3).some(
      (v) => titleHitLabels.has(v) || [...titleHitLabels].some((th) => th.includes(v)),
    );
    anchor = hitTitle
      ? `标题/标签直接匹配“${shown}”`
      : `原文摘要匹配“${shown}”相关线索`;
    if (ownTags.length) anchor += `（聚焦${ownTags.slice(0, 2).join("、")}）`;
  } else if (ownTags.length) {
    anchor = `关联「${ownTags.slice(0, 3).join("、")}」主题数据`;
  } else {
    anchor = "与当前研究问题主题相关";
  }

  const { factClause, usageClause } = extractArticleHighlights(a);
  const details: string[] = [];
  if (factClause) details.push(factClause);
  if (usageClause && !factClause.includes(usageClause)) details.push(usageClause);

  if (!details.length && a.abstract) {
    const sents = a.abstract.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
    const bestSent = sents.find((s) => terms.some((t) => termHits(s.toLowerCase(), t))) || sents[0] || "";
    if (bestSent) {
      const snippet = bestSent.slice(0, 115).replace(/[ ,;.]+$/g, "") + (bestSent.length > 115 ? "…" : "");
      details.push(`摘要提及：“${snippet}”`);
    }
  }

  const matchedCore = dedupSubsumedLabels(info.matchedCoreLabels);
  const missingCore = dedupSubsumedLabels(info.missingCoreLabels);
  let scopeNote = "";
  if (missingCore.length) {
    scopeNote = isRelational && matchedCore.length
      ? `主要提供“${matchedCore.slice(0, 2).join("、")}”侧数据，关联分析建议搭配“${missingCore.slice(0, 2).join("、")}”数据并核对范围一致性。`
      : `注：原文未直接提及“${missingCore.slice(0, 2).join("、")}”，请结合原文核对是否适用。`;
  }

  if (details.length) {
    const body = details.join("，").replace(/[。；; ]+$/g, "");
    if (scopeNote) return `${anchor}；${body}。${scopeNote}`;
    if (usageClause) return `${anchor}；${body}。`;
    return `${anchor}；${body}；${subjectVerificationHint(a.Subject)}`;
  }
  return scopeNote ? `${anchor}；${scopeNote}` : `${anchor}；${subjectVerificationHint(a.Subject)}`;
}

export function localResearch(
  articles: Article[],
  query: string,
): ResearchResult {
  const groups = extractConceptGroups(query);
  const terms = queryTerms(query);
  const isRel = /关系|关联|影响|作用|耦合|响应|协同|驱动|效应/.test(query);
  const ranked = articles
    .map((a) => ({ a, info: inspectArticleMatch(a, groups, isRel) }))
    .filter((x) => x.info.score > 0)
    .sort((a, b) => b.info.score - a.info.score)
    .slice(0, 5);
  const coreLabels = groups.filter((g) => g.core).map((g) => g.label);
  return {
    mode: "offline",
    answer: ranked.length
      ? `已按核心主题“${(coreLabels.length ? coreLabels : groups.map((g) => g.label)).slice(0, 4).join("、")}”结合标题、标签与原文摘要匹配候选数据论文；具体指标定义、覆盖范围与获取方式请查看卡片详情及原文。`
      : "当前快照中没有找到匹配论文。请尝试补充更具体的研究对象、变量名称或常见英文术语。",
    recommendations: ranked.map(({ a, info }) => {
      const orderedTerms = [...new Set([...info.verifiedLabels, ...info.matchedAliases])];
      return {
        ...a,
        reason: buildLocalReason(a, info, terms),
        matchedTerms: orderedTerms.slice(0, 8),
        evidence: {
          field: a.abstract ? "abstract" : "title",
          text: a.abstract
            ? (
                a.abstract
                  .split(/(?<=[.!?])\s+|(?<=[。！？])/)
                  .find((s) => terms.some((t) => termHits(s.toLowerCase(), t))) ||
                a.abstract
              ).slice(0, 650)
            : a.title,
        },
      };
    }),
  };
}
export function exportBrief(
  articles: Article[],
  query: string,
  notes: Record<string, string>,
  requirements?: Requirements,
  labels: Record<string, string> = {},
  comparison = false,
) {
  return [
    comparison ? "# DataPaper · 数据集比较" : "# DataPaper · 科研数据候选清单",
    "",
    `导出时间：${new Date().toISOString()}`,
    ...(query ? [`研究需求：${query}`] : []),
    ...(requirements?.conditions.length ? ['需求条件：', ...requirements.conditions.map(c => `- ${labels[c.field] || c.field.replace(/^custom:/, '')}（${c.priority === 'required' ? '必须' : '偏好'}）：${Array.isArray(c.value) ? c.value.join('，') : c.value}`)] : []),
    "",
    "",
    ...articles.flatMap((a, i) => [
      `## ${i + 1}. ${a.titleCn || a.title}`,
      a.titleCn ? a.title : "",
      [a.journal, a.publishDate].filter(Boolean).join(" | "),
      a.doi ? `DOI：${a.doi}` : "",
      sourceUrl(a) ? `原文：${sourceUrl(a)}` : "",
      "",
      ...(comparison ? comparisonNotes(a, requirements, labels) : []),
      a.abstract ? `摘要：${a.abstract}` : "",
      a.interpretationCn ? `内容简介：${a.interpretationCn}` : "",
      "",
      notes[keyOf(a)] ? `个人笔记：${notes[keyOf(a)]}` : "",
      "",
      "",
    ]),
  ].join("\n");
}

function comparisonNotes(article: Article, requirements: Requirements | undefined, labels: Record<string, string>) {
  const profile = article.dataProfile;
  const notes: string[] = [];
  if (profile?.name) notes.push(`数据集：${profile.name}`);
  if (/^https?:\/\//i.test(profile?.repositoryUrl || '')) notes.push(`数据仓库：${profile?.repositoryUrl}`);
  const conditions = [...(requirements?.conditions || [])].sort((a,b) => Number(b.priority === 'required') - Number(a.priority === 'required'));
  for (const condition of conditions) {
    const item = article.requirementsAssessment?.conditions.find(c => c.field === condition.field);
    const status = item?.status === 'match' ? '符合' : item?.status === 'mismatch' ? '不符合' : '待核实';
    const actual = Array.isArray(item?.actual) ? item.actual.join(condition.field.endsWith('coverage_years') && !item.discreteYears ? '–' : '、') : item?.actual;
    notes.push(`- ${condition.priority === 'required' ? '必须' : '偏好'} · ${item?.label || labels[condition.field] || condition.field}：${status}${actual == null ? '' : `（${actual} ${item?.unit || ''}）`}`);
    if (status === '待核实') notes.push(`  ${item?.reason || '目录中未找到当前记录'}`);
    if (item?.source) notes.push(`  依据：${item.source.quote}（${item.source.url}）`);
  }
  if (!conditions.length) {
    for (const [field, fact] of Object.entries(profile?.attributes || {})) {
      const value = fact.years || fact.value;
      const actual = Array.isArray(value) ? value.join(field.endsWith('coverage_years') && !fact.years ? '–' : '、') : value;
      notes.push(`- ${labels[field] || field}：${actual} ${fact.unit || ''}`);
      if (fact.source) notes.push(`  依据：${fact.source.quote}（${fact.source.url}）`);
    }
  }
  return notes;
}
