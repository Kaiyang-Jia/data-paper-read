import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
const source = await readFile(
  new URL("../app/lib/catalog.ts", import.meta.url),
  "utf8",
);
const js = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
  },
}).outputText;
const { normalizeCatalog, sourceUrl, matchScore, localResearch, exportBrief, reasonText, looksLikeResearchQuestion } =
  await import(
    `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
  );
const paper = {
  title: "Urban temperature observations in China",
  doi: "10.1234/test",
  abstract: "Satellite observations of urban temperature.",
  publishDate: "2026-01-01",
};
test("deduplicates articles and tolerates missing tags", () => {
  assert.equal(
    normalizeCatalog({ articles: [paper, paper], summary: {} }).articles.length,
    1,
  );
});
test("Chinese concepts find English records without claiming AI", () => {
  assert.ok(matchScore(paper, "中国城市热岛") > 0);
  const result = localResearch([paper], "中国城市热岛");
  assert.equal(result.mode, "offline");
  assert.equal(result.recommendations.length, 1);
  assert.ok(paper.abstract.includes(result.recommendations[0].evidence.text));
});
test("irrelevant query has no manufactured result", () => {
  assert.equal(localResearch([paper], "zzxyxyzzz").recommendations.length, 0);
});
test("unsafe URLs never become source links", () => {
  assert.equal(sourceUrl({ title: "x", url: "javascript:alert(1)" }), "");
  assert.equal(sourceUrl(paper), "https://doi.org/10.1234/test");
});
test("export preserves abstract, note and DOI without placeholders", () => {
  const text = exportBrief([paper], "城市研究", {
    "10.1234/test": "核实空间分辨率",
  });
  for (const value of [
    paper.title,
    paper.doi,
    paper.abstract,
    "城市研究",
    "核实空间分辨率",
  ])
    assert.ok(text.includes(value));
});
test("actual snapshot is usable and has unique DOI records", async () => {
  const data = normalizeCatalog(
    JSON.parse(
      await readFile(
        new URL("../public/data/articles.json", import.meta.url),
        "utf8",
      ),
    ),
  );
  assert.ok(data.articles.length > 1000);
  assert.equal(
    new Set(data.articles.map((a) => a.doi)).size,
    data.articles.length,
  );
});
test('export keeps requested conditions and omits unknown assessment', () => {
  const req = {version: '1.0', domains: ['medicine'], conditions: [{field: 'medicine.participants', value: 100, priority: 'required'}]};
  const article = {...paper, requirementsAssessment: {status: 'unknown', note: '待核实', conditions: [{...req.conditions[0], label: '最低参与者人数', status: 'unknown', reason: '尚无核验属性'}]}};
  const text = exportBrief([article], '临床数据', {}, req, {'medicine.participants': '最低参与者人数（人）'});
  assert.ok(text.includes('最低参与者人数（人）（必须）：100'));
  assert.ok(!text.includes('未知；尚无核验属性'));
  assert.ok(!text.includes('未提供'));
});

 test('catalog hides title-only introductions and processing notices', () => {
  const article = {...paper, interpretationCn: '仅依据标题：城市数据。当前缺少摘要，具体内容需查看原文核实。', journal: '未提供'};
  const result = normalizeCatalog({articles: [article], summary: {}}).articles[0];
  assert.equal(result.interpretationCn, '');
  assert.equal(result.journal, '');
  assert.equal(result.abstract, paper.abstract);
 });

test('comparison export records screened conditions, unknowns, sources and discrete years', () => {
  const years = {field: 'geospatial.coverage_years', label: '覆盖年份', value: [2000, 2020], priority: 'required'};
  const format = {field: 'format', label: '格式', value: ['CSV'], priority: 'preferred'};
  const article = {...paper, dataProfile: {repositoryUrl: 'https://example.org/data'}, requirementsAssessment: {conditions: [
    {...years, status: 'mismatch', actual: [2000, 2010, 2020], discreteYears: true, unit: '年', source: {quote: 'three snapshots', url: 'https://example.org/source'}},
    {...format, status: 'unknown', reason: '缺少文件证据'},
  ]}};
  const text = exportBrief([article], '', {}, {conditions: [format, years]}, {}, true);
  for (const fragment of ['2000、2010、2020', '格式：待核实', '缺少文件证据', 'three snapshots', 'https://example.org/data']) assert.ok(text.includes(fragment));
  assert.ok(text.indexOf('必须 · 覆盖年份') < text.indexOf('偏好 · 格式'));
});

test('offline fallback rejects unrelated China-only genome records and preserves recommendation reasons', () => {
  const frog = {
    title: 'A chromosome-level genome and haplotype assembly of Quasipaa robertingeri',
    titleCn: '罗氏棘蛙染色体水平基因组与单倍型组装',
    doi: '10.1038/frog',
    abstract: 'Endemic species in western China with 98% coverage.',
    publishDate: '2026-11-29',
  };
  const urbanLst = {
    title: 'Satellite remote sensing of urban expansion and land surface temperature in China',
    titleCn: '中国城市扩张与地表温度卫星遥感数据集',
    doi: '10.1038/urban-lst',
    abstract: 'Remote sensing observations of built-up cities and land surface temperature in China.',
    publishDate: '2026-08-01',
  };
  const q = '我想研究城市扩张与地表温度的关系，有哪些覆盖中国城市的遥感数据？';
  assert.equal(matchScore(frog, q), 0);
  const res = localResearch([frog, urbanLst], q);
  assert.deepEqual(res.recommendations.map(r => r.doi), ['10.1038/urban-lst']);
  assert.ok(reasonText('摘要报告30米建筑高度数据，空间覆盖与分辨率尚需核验。').includes('尚需核验'));
});

test('home search intent classifier distinguishes short keywords from natural-language questions', () => {
  for (const kw of ['城市气候', 'MODIS', '生物多样性', '10.1038/s41597-026-08362-1']) {
    assert.equal(looksLikeResearchQuestion(kw), false, `Expected keyword mode for: ${kw}`);
  }
  for (const q of [
    '我想找中国省际碳排放数据',
    '有哪些覆盖中国城市的遥感数据？',
    '糖尿病患者的长期随访与临床测量数据',
  ]) {
    assert.equal(looksLikeResearchQuestion(q), true, `Expected question mode for: ${q}`);
  }
});

test('localResearch builds paper-specific reasons without boilerplate label substitution', () => {
  const autoCorpus = {
    title: 'Machine-learning annotated corpus of Canadian climate articles',
    titleCn: '加拿大气候文章机器学习标注语料库',
    doi: '10.1038/auto-climate',
    abstract: 'An annotated corpus of English climate news articles.',
    interpretationCn: '该数据集构建了加拿大英语气候新闻语料库，采用机器学习自动标注，可用于气候传播分析。',
    tags: ['气候传播', '新闻语料库'],
    Subject: 'AI与计算',
    publishDate: '2026-09-10',
  };
  const zhPaper = {
    title: 'Human-annotated Chinese text classification dataset for legal review',
    titleCn: '中文法律冲突审查与文本分类数据集',
    doi: '10.1038/zh-legal',
    abstract: 'A human-annotated Chinese text classification dataset containing 6,995 provisions.',
    interpretationCn: '该数据集包含6,995条人工标注的中文立法条款并设冲突分类任务，可用于自动化法律冲突审查研究。',
    tags: ['法律冲突审查', '中文法律数据集'],
    Subject: 'AI与计算',
    publishDate: '2026-09-12',
  };
  const res = localResearch([autoCorpus, zhPaper], '中文文本分类与人工标注数据');
  assert.equal(res.recommendations[0].doi, '10.1038/zh-legal');
  assert.ok(res.recommendations[0].reason.includes('法律冲突审查'));
  assert.ok(!res.recommendations[0].reason.includes('具体参数与时空范围请查看原文确认'));
  if (res.recommendations[1]) {
    assert.notEqual(res.recommendations[0].reason, res.recommendations[1].reason);
    assert.ok(res.recommendations[1].reason.includes('未直接提及'));
  }
});
