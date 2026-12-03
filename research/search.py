"""Domain-aware query analysis, BM25F lexical ranking, and multi-aspect retrieval."""
from __future__ import annotations

import math
import re
from collections import Counter

# Structured bilingual research concepts: Chinese trigger -> related Chinese/English terms.
CONCEPTS: dict[str, list[str]] = {
    # Geospatial, Remote Sensing & Urban
    '地表温度': ['land surface temperature', 'lst', 'thermal infrared', '地表温度', '陆表温度'],
    '海表温度': ['sea surface temperature', 'sst', '海表温度', '海温'],
    '城市扩张': [
        'urban expansion', 'urban growth', 'urban sprawl', 'impervious surface',
        'built-up', 'settlement footprint', 'building height',
        '城市增长', '不透水面', '建成区', '聚落足迹', '建筑高度',
    ],
    '城市增长': ['urban growth', 'urban expansion', 'built-up', 'building height', '城市扩张'],
    '不透水面': ['impervious surface', 'impervious', 'built-up', 'urban expansion'],
    '建成区': ['built-up', 'urban area', 'urban extent', 'settlement footprint', '不透水面'],
    '建筑高度': ['building height', '3d building', 'urban morphology', 'building footprint'],
    '热岛': ['urban heat island', 'heat island', 'suhi', 'uhi', 'land surface temperature', 'temperature', '地表温度'],
    '极端高温': ['extreme heat', 'heatwave', 'heat stress', 'high temperature', '热浪'],
    '夜间灯光': ['nighttime light', 'night-time light', 'ntl', 'viirs', 'dmsp'],
    '遥感': ['remote sensing', 'satellite', 'landsat', 'sentinel', 'modis', 'earth observation', '卫星'],
    '卫星': ['satellite', 'remote sensing', 'landsat', 'sentinel', 'modis', 'fy-4a'],
    '激光雷达': ['lidar', 'point cloud', '3d point cloud', '点云'],
    '数字高程': ['dem', 'digital elevation', 'elevation', 'topograph', 'bathymetr', '地形'],
    '土地利用': ['land use', 'land cover', 'lulc', '土地覆盖'],
    '土地覆盖': ['land cover', 'land use', 'lulc', '土地利用'],
    '土地': ['land use', 'land cover', 'land'],
    '植被': ['vegetation', 'ndvi', 'evi', 'leaf area', 'lai', 'gpp'],
    '森林': ['forest', 'canopy', 'tree cover', 'aboveground biomass', '森林'],
    '碳排放': ['carbon emission', 'co2 emission', 'carbon dioxide', 'greenhouse gas', 'carbon budget', 'anthropogenic emission', '碳排放', '二氧化碳'],
    '碳收支': ['carbon budget', 'carbon flux', 'carbon sink', 'net ecosystem exchange'],
    '碳汇': ['carbon sink', 'carbon sequestration', 'carbon flux', 'gpp'],
    '气候': ['climate', 'climatic', 'cmip6', 'meteorolog', 'reanalysis'],
    '降水': ['precipitation', 'rainfall', 'rain'],
    '气温': ['air temperature', 'near-surface temperature', 'temperature'],
    '温度': ['temperature', 'thermal'],
    '湿度': ['humidity', 'vapor pressure', 'moisture'],
    '干旱': ['drought', 'spei', 'pdsi', 'arid', 'soil moisture'],
    '土壤水分': ['soil moisture', 'root-zone moisture'],
    '土壤': ['soil'],
    '水文': ['hydrolog', 'streamflow', 'runoff', 'watershed', 'discharge', 'river', '径流'],
    '河流': ['river', 'streamflow', 'fluvial', 'basin'],
    '径流': ['runoff', 'streamflow', 'discharge'],
    '洪水': ['flood', 'inundation'],
    '冰川': ['glacier', 'cryosphere', 'permafrost', 'snow cover'],
    '冻土': ['permafrost', 'frozen ground'],
    '海洋': ['ocean', 'marine', 'sea surface', 'coastal', 'seawater'],
    '空气质量': ['air quality', 'pm2.5', 'pm10', 'ozone', 'aerosol', 'air pollution'],
    '污染': ['pollution', 'pollutant', 'contaminant'],
    '微塑料': ['microplastic', 'plastic debris', 'marine litter'],
    '城市': ['urban', 'city', 'cities'],
    '中国': ['china', 'chinese'],
    '全球': ['global', 'worldwide'],
    '青藏高原': ['tibetan plateau', 'qinghai-tibet'],
    # Biology, Ecology & Omics
    '生态': ['ecolog', 'ecosystem', 'habitat'],
    '生物多样性': ['biodiversity', 'species', 'species distribution', 'occurrence', 'richness'],
    '物种': ['species', 'taxonomy', 'occurrence', 'biodiversity'],
    '单细胞': ['single-cell', 'single cell', 'scrna-seq', 'snrna-seq', 'cell atlas'],
    '细胞类型': ['cell type', 'cell-type', 'cell atlas', 'single-cell', '细胞类型', '细胞图谱'],
    '基因组': ['genome', 'genomic', 'chromosome-level', 'haplotype', 'assembly'],
    '转录组': ['transcriptome', 'transcriptomic', 'rna-seq', 'gene expression'],
    '基因表达': ['gene expression', 'rna-seq', 'transcriptom'],
    '基因': ['gene', 'genom', 'genetic'],
    '蛋白质': ['protein', 'proteom', 'peptide', 'structure prediction'],
    '微生物': ['microbiome', 'microbial', 'metagenom', 'microbiota', '16s'],
    '小鼠': ['mouse', 'mice', 'murine'],
    # Medicine & Clinical Health
    '糖尿病': ['diabetes', 'diabetic', 'glycemic', 'glycaemic', 'insulin', 'blood glucose', '血糖'],
    '临床': ['clinical', 'patient', 'patients', 'hospital', 'electronic health record', 'ehr'],
    '患者': ['patient', 'patients', 'clinical'],
    '随访': ['longitudinal', 'follow-up', 'cohort', 'prospective'],
    '队列': ['cohort', 'longitudinal', 'biobank'],
    '脑电': ['eeg', 'electroencephalogr'],
    '心电': ['ecg', 'electrocardiogr'],
    '医学影像': ['medical imaging', 'mri', 'ct', 'ultrasound', 'x-ray', 'histopatholog', 'radiolog'],
    '肿瘤': ['cancer', 'tumor', 'tumour', 'oncolog', 'carcinoma'],
    '癌症': ['cancer', 'tumor', 'tumour', 'oncolog', 'carcinoma'],
    # AI, Engineering, Agriculture & Social Sciences
    '机器学习': ['machine learning', 'deep learning', 'training dataset', 'neural network', '机器学习'],
    '深度学习': ['deep learning', 'neural network', 'machine learning', 'computer vision'],
    '大模型': ['large language model', 'llm', 'foundation model'],
    '文本分类': [
        'text classification', 'document classification', 'topic classification',
        'sentiment classification', 'conflict classification', 'free-text classification',
        'text categorization', '文本分类', '自由文本分类', '冲突分类',
        'natural language', 'nlp', 'corpus',
    ],
    '人工标注': [
        'human-annotated', 'manually annotated', 'manual annotation', 'expert-annotated',
        'hand-labeled', 'manually labeled', '人工标注', '手动标注', '手工标注', '专家标注',
        'annotated', 'labeled', 'ground truth',
    ],
    '标注': ['annotated', 'annotation', 'labeled', 'labelled', 'ground truth', '标注'],
    '中文文本': [
        'chinese text', 'chinese corpus', 'chinese dataset', 'chinese language',
        'chinese legal', 'chinese named entity', 'mandarin',
        '中文文本', '中文数据集', '中文语料', '中文',
    ],
    '中文': ['chinese text', 'chinese corpus', 'chinese dataset', 'chinese language', 'mandarin', '中文', '汉语', '繁体中文'],
    '语料库': ['corpus', 'corpora', '语料库', '语料'],
    '信息抽取': ['information extraction', 'named entity', 'ner', 'entity recognition', 'relation extraction', '信息抽取', '命名实体识别', '实体标注'],
    '目标检测': ['object detection', 'segmentation', 'computer vision'],
    '农业': ['agricultur', 'crop', 'cropland', 'farmland', 'yield', '农田', '作物'],
    '作物': ['crop', 'yield', 'phenology', 'agricultur'],
    '人口': ['population', 'demographic', 'census', 'human mobility'],
    '交通': ['traffic', 'transportation', 'mobility', 'road network', 'trajectory'],
    '电力': ['electricity', 'power grid', 'power system', 'energy'],
    '建筑能耗': ['building energy', 'energy consumption', 'electricity'],
    '电池': ['battery', 'lithium-ion', 'degradation', 'cycling'],
}

# Broad scope/geography/modality modifiers that refine a topic but must NOT match alone
# when the user also asked for specific research variables/objects.
BROAD_MODIFIERS: set[str] = {
    '中国', 'china', 'chinese', '全国', '全球', 'global', 'worldwide',
    '亚洲', '欧洲', '美国', '区域', '国家', '省级', '城市级',
    '城市', 'urban', 'city', 'cities',
    '临床', 'clinical', '患者', 'patient', 'patients', '随访', '队列', 'cohort', 'longitudinal',
    '长期', '年度', '逐日', '逐月', '高分辨率', '时间序列', '多源', '开放',
    'long-term', 'annual', 'daily', 'monthly', 'high-resolution', 'open',
}

STOP_WORDS: set[str] = {
    '我', '想', '要', '做', '的', '了', '和', '与', '或', '及', '以及', '跟', '同', '对', '在', '中', '上', '下',
    '一个', '一些', '一套', '一种', '哪些', '哪个', '什么', '如何', '怎么', '怎样', '是否', '能否', '有没有', '有无',
    '请问', '请', '帮我', '希望', '打算', '准备', '正在', '目前', '需要', '寻找', '查找', '查询', '检索', '推荐',
    '获取', '提供', '包含', '包括', '覆盖', '涉及', '针对', '关于', '围绕', '基于', '利用', '使用', '通过', '结合',
    '研究', '分析', '探讨', '比较', '评估', '预测', '模拟', '观测', '测量', '调查', '构建', '建立', '任务', '方向',
    '关系', '影响', '作用', '变化', '趋势', '分布', '特征', '规律', '机制', '效应', '相关性', '关联', '差异',
    '数据', '数据集', '数据库', '数据论文', '论文', '文献', '资料', '指标', '变量', '记录', '样本', '信息', '结果',
    '可比较', '可用', '适用', '支持', '满足', '符合', '相关', '合适', '具体', '详细', '说明', '介绍',
    '用中文', '必须', '偏好', '需关注', '条件',
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'which', 'are', 'data', 'dataset', 'datasets',
    'study', 'research', 'analysis', 'using', 'based', 'between', 'relationship', 'effect', 'impact',
}

# Broad fallback aliases inside specific concept groups: useful for recall at reduced weight,
# but must be reported accurately by their actual meaning rather than claiming the narrower parent label.
BROAD_ALIAS_LABELS: dict[str, str] = {
    'temperature': '温度观测',
    'thermal': '热学/热红外',
    'corpus': '文本语料库',
    'corpora': '文本语料库',
    'nlp': '自然语言处理',
    'natural language': '自然语言处理',
    'annotated': '数据标注',
    'annotation': '数据标注',
    'labeled': '标签标注',
    'labelled': '标签标注',
    'ground truth': '真值标注',
    'benchmark': '基准评测',
    'building height': '建筑高度',
    'built-up': '建成区',
    'settlement footprint': '聚落足迹',
}

# Filler patterns stripped before extracting Chinese semantic phrases.
QUERY_FILLER_RE = re.compile(
    r'(?:我想要?|我正在|我打算|我希望|请问|帮我|请用中文介绍|用中文介绍|用中文回答|请介绍|'
    r'研究|分析|探讨|比较|评估|寻找|查找|查询|'
    r'有哪些|有没有|是否有|需要什么|需要哪些|提供哪些|'
    r'之间的(?:关系|关联|影响)|的(?:关系|关联|影响|变化|分布|作用|效应)|'
    r'覆盖|面向|针对|关于|相关的?|合适的?|可用的?|开放的?|'
    r'数据论文|数据集|数据库|数据内容|适用研究方向|数据)'
)

RELATION_SPLIT_RE = re.compile(r'(?:与|和|及|以及|跟|同|对|的|之|、|/|\band\b|\bvs\.?\b)')

ASCII_STEM_PREFIXES: set[str] = {
    'agricultur', 'hydrolog', 'ecolog', 'meteorolog', 'topograph', 'bathymetr',
    'transcriptom', 'proteom', 'metagenom', 'genom', 'electroencephalogr',
    'electrocardiogr', 'histopatholog', 'radiolog', 'oncolog',
}
_ASCII_REGEX_CACHE: dict[str, re.Pattern] = {}

DOMAIN_TO_SUBJECT: dict[str, str] = {
    'medicine': '医学与健康',
    'biology': '生物与组学',
    'social': '社会科学',
    'engineering': '工程与材料',
    'computing': 'AI与计算',
    'geospatial': '地理与环境',
}

SORTED_CONCEPT_KEYS = sorted(CONCEPTS.keys(), key=len, reverse=True)


def normalize_tags(tags) -> list[str]:
    if isinstance(tags, list):
        return [str(tag).strip() for tag in tags if str(tag).strip()]
    if isinstance(tags, str):
        return [tag.strip() for tag in re.split(r'[,，]', tags) if tag.strip()]
    return []


def expand_terms(query: str, base_terms: list[str] | None = None) -> list[str]:
    """Expand Chinese domain terms into English/Chinese synonyms while preserving order."""
    terms = list(base_terms or [])
    lowered = query.lower()
    for word in SORTED_CONCEPT_KEYS:
        if word in lowered:
            if word not in terms:
                terms.append(word)
            terms.extend(CONCEPTS[word])
    return list(dict.fromkeys(t for t in terms if t and t not in STOP_WORDS))


def _segment_chinese_chunk(chunk: str) -> list[str]:
    """Segment a clean Chinese phrase using dictionary longest-match + residual words."""
    tokens: list[str] = []
    pos = 0
    length = len(chunk)
    residual_start = 0

    def flush_residual(end: int):
        frag = chunk[residual_start:end].strip('的之与和及在中上下对')
        if len(frag) >= 2 and frag not in STOP_WORDS:
            tokens.append(frag)
            # For longer unknown compounds (e.g., 4-6 chars), keep head/tail 2-char nouns
            # only if neither is a stop word.
            if 4 <= len(frag) <= 6:
                head, tail = frag[:2], frag[-2:]
                if head not in STOP_WORDS:
                    tokens.append(head)
                if tail not in STOP_WORDS and tail != head:
                    tokens.append(tail)

    while pos < length:
        matched = None
        for key in SORTED_CONCEPT_KEYS:
            if chunk.startswith(key, pos):
                matched = key
                break
        if matched:
            if pos > residual_start:
                flush_residual(pos)
            tokens.append(matched)
            pos += len(matched)
            residual_start = pos
        else:
            pos += 1
    if residual_start < length:
        flush_residual(length)
    return list(dict.fromkeys(tokens))


def extract_clean_terms(query: str) -> list[str]:
    """Extract clean, high-signal Chinese and English terms without cross-word garbage."""
    if not query or not query.strip():
        return []
    lowered = query.lower()
    terms: list[str] = []

    # 1. Exact known concepts present anywhere in the query
    for key in SORTED_CONCEPT_KEYS:
        if key in lowered:
            terms.append(key)

    # 2. English / alphanumeric technical tokens (e.g., pm2.5, cmip6, scrna-seq, 30m)
    for token in re.findall(r'[a-z0-9][a-z0-9._-]{1,30}', lowered):
        if token not in STOP_WORDS and not token.isdigit():
            terms.append(token)

    # 3. Clean filler words and split on punctuation/connectors to isolate Chinese noun phrases
    cleaned = QUERY_FILLER_RE.sub(' ', lowered)
    cleaned = re.sub(r'[，。？！；：、（）()\[\]【】“”"\'?,!;:]+', ' ', cleaned)
    for part in RELATION_SPLIT_RE.split(cleaned):
        for zh_chunk in re.findall(r'[\u4e00-\u9fff]{2,}', part):
            if zh_chunk in STOP_WORDS:
                continue
            terms.extend(_segment_chinese_chunk(zh_chunk))

    return list(dict.fromkeys(t for t in terms if len(t) > 1 and t not in STOP_WORDS))


def build_concept_groups(query: str) -> list[dict]:
    """Group synonyms into unified semantic concepts and classify core vs modifier."""
    base_terms = extract_clean_terms(query)
    if not base_terms:
        # Fallback for very short or unusual queries
        raw_tokens = [
            t for t in re.split(r'[^\w\u4e00-\u9fff.+-]+', query.lower())
            if len(t) > 1 and t not in STOP_WORDS
        ]
        base_terms = raw_tokens

    # Suppress redundant parent word when a more specific known domain compound is present
    # e.g., if '城市扩张' is present, keep '城市' only as a broad modifier, not a core concept.
    compounds = [t for t in base_terms if len(t) >= 3 and t in CONCEPTS]
    groups: list[dict] = []
    covered_aliases: set[str] = set()

    for term in base_terms:
        if term in covered_aliases:
            continue
        synonyms = [term]
        if term in CONCEPTS:
            synonyms.extend(CONCEPTS[term])
        # Deduplicate lowercase aliases
        aliases = list(dict.fromkeys(s.lower() for s in synonyms if s and s.lower() not in STOP_WORDS))
        if not aliases:
            continue
        is_subsumed = any(term != comp and term in comp for comp in compounds)
        is_broad = (term in BROAD_MODIFIERS) or is_subsumed
        groups.append({
            'label': term,
            'aliases': aliases,
            'core': not is_broad,
        })
        covered_aliases.add(term)

    # If every single group was classified as broad (e.g. user literally searched "中国城市"),
    # promote them all to core so pure broad queries still work as expected!
    if groups and not any(g['core'] for g in groups):
        for g in groups:
            g['core'] = True

    return groups


def decompose_query_aspects(query: str) -> list[str]:
    """Split multi-variable / relational research questions into balanced sub-queries."""
    lowered = query.strip()
    if len(lowered) < 8:
        return []
    # Look for relational clauses such as "A与B的关系", "A和B", "A对B的影响"
    clauses = re.split(r'[，。？！；?,!;]+', lowered)
    shared_modifiers = [m for m in ('中国', '全球', '城市', '遥感', '卫星', '长期', '临床', '随访', '单细胞') if m in lowered]
    aspects: list[str] = []
    for clause in clauses:
        parts = [p.strip() for p in re.split(r'(?:与|和|以及|及|跟|对)', clause) if p.strip()]
        if len(parts) < 2:
            continue
        valid_parts = []
        for part in parts:
            groups = build_concept_groups(part)
            # Only treat a split branch as an independent research aspect if it contains
            # at least one substantive domain concept (not merely broad modifiers like '临床' or '城市').
            core_labels = [g['label'] for g in groups if g['core'] and g['label'] not in BROAD_MODIFIERS]
            if core_labels:
                valid_parts.append(' '.join(core_labels))
        if len(valid_parts) >= 2:
            for vp in valid_parts[:3]:
                sub_q = ' '.join(dict.fromkeys([vp] + shared_modifiers))
                aspects.append(sub_q)
    return list(dict.fromkeys(aspects))


class CatalogSearchIndex:
    """Lightweight in-memory field-weighted BM25F + concept-group matcher."""

    FIELD_WEIGHTS = (
        ('titleCn', 4.2),
        ('title', 3.8),
        ('doi', 4.0),
        ('tags_text', 3.4),
        ('Subject', 2.6),
        ('interpretationCn', 1.8),
        ('abstract', 1.6),
        ('authors', 0.8),
        ('journal', 0.5),
    )

    def __init__(self, articles: list[dict]):
        self.articles = articles
        self.doc_count = max(1, len(articles))
        self.docs: list[dict[str, str]] = []
        self.doc_lengths: list[int] = []
        for article in articles:
            doc = {
                'titleCn': str(article.get('titleCn') or '').lower(),
                'title': str(article.get('title') or '').lower(),
                'doi': str(article.get('doi') or '').lower(),
                'tags_text': ' '.join(normalize_tags(article.get('tags'))).lower(),
                'Subject': str(article.get('Subject') or '').lower(),
                'interpretationCn': (
                    '' if (article.get('chineseProcessing') or {}).get('basis') == 'title'
                    else str(article.get('interpretationCn') or '').lower()
                ),
                'abstract': str(article.get('abstract') or '').lower(),
                'authors': str(article.get('authors') or '').lower(),
                'journal': str(article.get('journal') or '').lower(),
            }
            doc['full'] = ' '.join(doc.values())
            self.docs.append(doc)
            self.doc_lengths.append(max(20, len(doc['full'])))
        self.avg_dl = sum(self.doc_lengths) / self.doc_count if self.doc_lengths else 200.0
        self._df_cache: dict[str, int] = {}

    @staticmethod
    def _term_in_text(term: str, text: str) -> int:
        if not term or not text or term not in text:
            return 0
        if term.isascii() and any(ch.isalpha() for ch in term):
            pattern = _ASCII_REGEX_CACHE.get(term)
            if pattern is None:
                if term in ASCII_STEM_PREFIXES:
                    pattern = re.compile(rf'\b{re.escape(term)}')
                elif ' ' in term or '-' in term or '.' in term:
                    pattern = re.compile(rf'(?<![a-z0-9]){re.escape(term)}(?![a-z0-9])')
                else:
                    pattern = re.compile(rf'\b{re.escape(term)}s?\b')
                _ASCII_REGEX_CACHE[term] = pattern
            return len(pattern.findall(text))
        return text.count(term)

    def _idf(self, alias: str) -> float:
        df = self._df_cache.get(alias)
        if df is None:
            df = sum(1 for doc in self.docs if self._term_in_text(alias, doc['full']) > 0)
            self._df_cache[alias] = df
        # Smooth Robertson-Sparck Jones BM25 IDF
        return math.log(1.0 + (self.doc_count - df + 0.5) / (df + 0.5))

    def score_query(self, query: str, require_core: bool = True) -> list[dict]:
        groups = build_concept_groups(query)
        if not groups:
            return []

        # Precompute group specificity weight = max IDF among its primary aliases (bounded)
        enriched_groups = []
        for g in groups:
            idfs = [self._idf(alias) for alias in g['aliases']]
            group_idf = max(idfs) if idfs else 1.0
            # Core research concepts get full IDF weight; broad modifiers are capped so
            # "China" + "urban" never drowns out "land surface temperature" or "impervious surface".
            effective_idf = max(1.1, group_idf) if g['core'] else min(0.85, max(0.35, group_idf * 0.45))
            enriched_groups.append({**g, 'idf': effective_idf})

        core_labels_all = [g['label'] for g in enriched_groups if g['core']]
        core_count = len(core_labels_all)
        is_relational = bool(re.search(r'关系|关联|影响|作用|耦合|响应|协同|驱动|效应', query))
        k1 = 1.2
        b = 0.55

        results = []
        for idx, (article, doc, dl) in enumerate(zip(self.articles, self.docs, self.doc_lengths)):
            norm = 1.0 - b + b * (dl / self.avg_dl)
            total_score = 0.0
            core_hits = 0
            exact_core_hits = 0
            matched_labels: list[str] = []
            verified_labels: list[str] = []
            title_hit_labels: list[str] = []
            exact_core_labels: list[str] = []
            matched_aliases: list[str] = []

            for g in enriched_groups:
                # Aggregate weighted term frequency across all aliases of this concept group
                # so having 5 synonyms improves recall without multiplying score 5x!
                pseudo_tf = 0.0
                best_alias = None
                best_alias_raw = 0.0
                matched_exact_concept = False
                in_title_or_tags = False
                for alias in g['aliases']:
                    if self._term_in_text(alias, doc['full']) == 0:
                        continue
                    is_broad_fallback = (alias != g['label']) and (alias in BROAD_ALIAS_LABELS)
                    alias_decay = 0.42 if is_broad_fallback else 1.0
                    alias_tf = 0.0
                    for field_name, weight in self.FIELD_WEIGHTS:
                        cnt = self._term_in_text(alias, doc[field_name])
                        if cnt:
                            if field_name in ('titleCn', 'title', 'tags_text'):
                                in_title_or_tags = True
                            # Cap per-field count so repetitive abstracts don't dominate title hits
                            alias_tf += weight * min(cnt, 4) * alias_decay
                    if alias_tf > 0:
                        if not is_broad_fallback:
                            matched_exact_concept = True
                        if alias_tf > best_alias_raw:
                            best_alias_raw = alias_tf
                            best_alias = alias
                        pseudo_tf = max(pseudo_tf, alias_tf) + min(alias_tf, 1.5) * 0.15

                if pseudo_tf > 0:
                    tf_sat = (pseudo_tf * (k1 + 1.0)) / (pseudo_tf + k1 * norm)
                    group_score = g['idf'] * tf_sat
                    total_score += group_score
                    honest_label = (
                        g['label']
                        if matched_exact_concept or best_alias not in BROAD_ALIAS_LABELS
                        else BROAD_ALIAS_LABELS[best_alias]
                    )
                    if g['core']:
                        core_hits += 1
                        if honest_label == g['label']:
                            exact_core_hits += 1
                            exact_core_labels.append(g['label'])
                    matched_labels.append(g['label'])
                    if honest_label not in verified_labels:
                        verified_labels.append(honest_label)
                    if in_title_or_tags and honest_label not in title_hit_labels:
                        title_hit_labels.append(honest_label)
                    if best_alias and best_alias not in matched_aliases:
                        matched_aliases.append(best_alias)

            if total_score <= 0:
                continue
            # Minimum specificity gate: if query has core concepts, reject papers that ONLY matched
            # broad modifiers like "China" or "urban" (e.g., frog genome in Western China).
            if require_core and core_count > 0 and core_hits == 0:
                continue

            # Coordination bonus: strongly reward papers covering all exact core concepts
            if core_count >= 2 and core_hits >= 2:
                coverage_ratio = (exact_core_hits + 0.35 * (core_hits - exact_core_hits)) / core_count
                total_score *= 1.0 + 0.45 * coverage_ratio

            missing_core = [lbl for lbl in core_labels_all if lbl not in exact_core_labels] if core_count >= 2 else []
            # Order matched terms with honest verified labels + concrete matched source aliases
            ordered_terms = list(dict.fromkeys(verified_labels + matched_aliases))
            results.append({
                'index': idx,
                'article': article,
                'score': round(total_score, 4),
                'coreHits': core_hits,
                'matchedLabels': matched_labels,
                'verifiedLabels': verified_labels,
                'titleHitLabels': title_hit_labels,
                'matchedCoreLabels': exact_core_labels,
                'missingCoreLabels': missing_core,
                'isRelationalQuery': is_relational,
                'matchedTerms': ordered_terms[:8],
            })

        results.sort(key=lambda item: (item['score'], item['article'].get('publishDate', '')), reverse=True)
        return results


_INDEX_CACHE: tuple[tuple, CatalogSearchIndex] | None = None


def get_search_index(articles: list[dict]) -> CatalogSearchIndex:
    """Return a cached BM25F index keyed by catalog size and boundary identities."""
    global _INDEX_CACHE
    if not articles:
        return CatalogSearchIndex([])
    first = articles[0]
    last = articles[-1]
    signature = (
        id(articles),
        len(articles),
        first.get('doi') or first.get('title'),
        last.get('doi') or last.get('title'),
    )
    if _INDEX_CACHE is not None and _INDEX_CACHE[0] == signature:
        return _INDEX_CACHE[1]
    index = CatalogSearchIndex(articles)
    _INDEX_CACHE = (signature, index)
    return index


_PROCESSING_NOTICE_RE = re.compile(
    r'仅依据标题|当前缺少摘要|尚未人工复核|模型整理|信息尚未验证|仅供参考|'
    r'需.*(?:查看原文核实|进一步核实)|待核实|待复核|需复核|需核验|尚未验证|尚未核验|'
    r'尚未进行模型|仅元数据|AI整理|AI解读|智能提取|模型判断|依据[：:]标题'
)
_GENERIC_TAGS = {'数据集', '数据库', '数据', '数据论文', '基准数据集', '开放数据', '科学数据'}
_USAGE_RE = re.compile(
    r'(?:可用于|可能用于|适用于|可支持|旨在支撑|有助于|能够支持|支持[^。，；]{2,20}(?:研究|建模|评估|验证|分析|开发|监测|预测|训练|识别)|为[^。，；]{2,22}提供(?:基准|基础|支持|资源|依据))'
)
_FACT_RE = re.compile(
    r'(?:包含|涵盖|覆盖|收录|汇编|构建|整合|采集方式为|提供|基于|记录了|标注了|\d+\s*(?:条|个|份|张|篇|种|名|例|年|米|km|m\b))'
)
_LEAD_PRONOUN_RE = re.compile(
    r'^(?:该数据集和任务框架|该数据对象|该数据资源|该数据集|该数据库|该研究|该资源|该工作|本研究|这项工作|本数据集|数据集|数据|研究|在?采集上，?|其特点是|摘要显示其?|此外，?|同时，?)'
)


def _clip_by_clause(text: str, max_len: int = 74) -> str:
    text = text.strip(' ，,、；;。')
    if len(text) <= max_len:
        return text
    clauses = [c.strip() for c in re.split(r'[，；;]|,(?!\d)', text) if c.strip()]
    acc = ''
    for clause in clauses:
        cand = f'{acc}，{clause}' if acc else clause
        if len(cand) > max_len:
            break
        acc = cand
    if len(acc) >= 10:
        return acc
    return text[:max_len].rstrip('，,、；; ') + '…'


def _dedup_subsumed_labels(labels: list[str]) -> list[str]:
    out: list[str] = []
    for item in labels:
        if any(item != other and item in other for other in labels):
            continue
        if item not in out:
            out.append(item)
    return out


def _subject_verification_hint(subject: str) -> str:
    if subject == 'AI与计算':
        return '具体任务定义、语种分布与标注规范请结合原文确认。'
    if subject == '医学与健康':
        return '具体入组标准、随访指标与获取权限请结合原文确认。'
    if subject == '生物与组学':
        return '具体物种品系、测序平台与样本规模请结合原文确认。'
    if subject == '地理与环境':
        return '具体时空分辨率、覆盖年份与指标定义请结合原文确认。'
    if subject == '工程与材料':
        return '具体试验工况、传感器参数与采样频率请结合原文确认。'
    if subject == '社会科学':
        return '具体编码口径、抽样范围与获取方式请结合原文确认。'
    return '具体指标定义、覆盖范围与使用条件请结合原文确认。'


def _extract_article_highlights(article: dict) -> tuple[str, str]:
    """Extract concise, paper-specific data scope and research utility from Chinese summary."""
    if (article.get('chineseProcessing') or {}).get('basis') == 'title':
        return '', ''
    raw = str(article.get('interpretationCn') or '').strip()
    if not raw:
        return '', ''
    sentences = [
        s.strip().rstrip('。；; ')
        for s in re.split(r'(?<=[。！？\n])', raw)
        if s.strip() and not _PROCESSING_NOTICE_RE.search(s)
    ]
    if not sentences:
        return '', ''

    usage_clause = ''
    fact_clause = ''

    for idx, sent in enumerate(sentences):
        if not usage_clause and _USAGE_RE.search(sent):
            m = _USAGE_RE.search(sent)
            tail = sent[m.start():].strip(' ，,；;。') if m else sent
            cleaned = _LEAD_PRONOUN_RE.sub('', tail).strip(' ，,；;。')
            if cleaned:
                usage_clause = _clip_by_clause(cleaned, 76)
                continue
        # Prefer facts from sentence 2+ so we add fresh detail beyond the 2-line card preview;
        # fall back to sentence 1 if the summary is short.
        if idx >= 1 and not fact_clause and '未在摘要中说明' not in sent and '摘要未说明' not in sent:
            if _FACT_RE.search(sent):
                cleaned = _LEAD_PRONOUN_RE.sub('', sent).strip(' ，,；;。')
                if cleaned:
                    fact_clause = _clip_by_clause(cleaned, 74)

    if not fact_clause and sentences:
        first = _LEAD_PRONOUN_RE.sub('', sentences[0]).strip(' ，,；;。')
        if first and first != usage_clause and '未在摘要中说明' not in first:
            fact_clause = _clip_by_clause(first, 72)

    return fact_clause, usage_clause


def build_local_reason(candidate: dict) -> str:
    """Construct a paper-specific, evidence-grounded recommendation explanation."""
    article = candidate.get('article') or {}
    raw_verified = list(dict.fromkeys(
        candidate.get('verifiedLabels')
        or candidate.get('matchedLabels')
        or []
    ))
    verified = _dedup_subsumed_labels(raw_verified)
    title_hits = set(candidate.get('titleHitLabels') or [])
    raw_tags = normalize_tags(article.get('tags'))
    own_tags = [
        t for t in raw_tags
        if t not in _GENERIC_TAGS and t not in verified and not any(t in v for v in verified)
    ][:3]
    subject = str(article.get('Subject') or '').strip()

    # 1. Honest matching anchor
    if verified:
        shown_hits = '、'.join(verified[:3])
        if title_hits and any(v in title_hits or any(v in th for th in title_hits) for v in verified[:3]):
            anchor = f'标题/标签直接匹配“{shown_hits}”'
        else:
            anchor = f'原文摘要匹配“{shown_hits}”相关线索'
        if own_tags:
            anchor += f'（聚焦{"、".join(own_tags[:2])}）'
    elif own_tags:
        anchor = f'语义关联「{"、".join(own_tags[:3])}」主题数据'
    else:
        anchor = '与当前研究问题主题语义相关'

    # 2. Paper-specific data content & research utility
    fact_clause, usage_clause = _extract_article_highlights(article)
    details: list[str] = []
    if fact_clause:
        details.append(fact_clause)
    if usage_clause and usage_clause not in fact_clause:
        details.append(usage_clause)

    if not details:
        abstract = str(article.get('abstract') or '').strip()
        terms = [str(t).lower() for t in (candidate.get('matchedTerms') or verified) if t]
        if abstract:
            sents = [s.strip() for s in re.split(r'(?<=[.!?])\s+', abstract) if s.strip()]
            best_sent = next(
                (s for s in sents if any(t in s.lower() for t in terms)),
                sents[0] if sents else '',
            )
            if best_sent:
                snippet = best_sent[:115].rstrip(' ,;.') + ('…' if len(best_sent) > 115 else '')
                details.append(f'摘要提及：“{snippet}”')

    # 3. Honest scope note: complementary pairing for relational queries vs unmet constraint note
    matched_core = _dedup_subsumed_labels(list(candidate.get('matchedCoreLabels') or []))
    missing_core = _dedup_subsumed_labels(list(candidate.get('missingCoreLabels') or []))
    is_relational = bool(candidate.get('isRelationalQuery'))
    scope_note = ''
    if missing_core:
        if is_relational and matched_core:
            scope_note = (
                f'主要提供“{"、".join(matched_core[:2])}”侧数据，'
                f'关联分析建议搭配“{"、".join(missing_core[:2])}”数据并核对范围一致性。'
            )
        else:
            scope_note = f'注：原文未直接提及“{"、".join(missing_core[:2])}”，请结合原文核对是否适用。'

    if details:
        body = '，'.join(details).rstrip('。；; ')
        if scope_note:
            return f'{anchor}；{body}。{scope_note}'
        if usage_clause:
            return f'{anchor}；{body}。'
        return f'{anchor}；{body}；{_subject_verification_hint(subject)}'

    if scope_note:
        return f'{anchor}；{scope_note}'
    return f'{anchor}；{_subject_verification_hint(subject)}'


def build_local_answer(query: str, candidates: list[dict]) -> str:
    """Summarize retrieval coverage and multi-dataset pairing guidance in local mode."""
    if not candidates:
        return '当前论文库中没有找到直接匹配的数据。可以尝试补充具体研究对象、核心变量或换用常见领域术语。'
    groups = build_concept_groups(query)
    core_labels = [g['label'] for g in groups if g['core']]
    aspects = decompose_query_aspects(query)
    if len(aspects) >= 2 and len(core_labels) >= 2:
        return (
            f"已围绕核心要素“{'、'.join(core_labels[:4])}”为你检索互补候选数据。"
            f"由于研究涉及多个变量或对象的关联分析，单篇数据论文通常聚焦其中一类指标，"
            f"建议搭配查看下方不同维度的候选数据集，并在使用前核对原文的时空覆盖范围与分辨率一致性。"
        )
    if core_labels:
        return (
            f"已按核心主题“{'、'.join(core_labels[:4])}”结合标题、标签与原文摘要匹配以下候选数据论文；"
            f"具体样本范围、指标定义及获取方式请点击卡片查看原文摘要与数据仓库。"
        )
    return '已根据研究主题、学科标签与原文摘要匹配以下候选数据论文，建议结合原文摘要进一步筛选。'

