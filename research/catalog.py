"""Normalize metadata and make the limits of paper-based evidence explicit."""
import json
import re
from pathlib import Path
from collections import Counter
from urllib.parse import urlparse


def load_profiles():
    records = json.loads(Path(__file__).with_name('dataset_profiles.json').read_text(encoding='utf-8'))
    profiles = {}
    for doi, record in records.items():
        attributes = {}
        for field, raw in record['attributes'].items():
            fact = dict(raw)
            quote = fact.pop('quote', record['titleEvidence'])
            attributes[field] = {**fact, 'status': 'reviewed', 'checkedAt': record['checkedAt'],
                                 'source': {'url': 'https://doi.org/' + doi, 'quote': quote}}
        profiles[doi] = {'datasetId': record['datasetId'], 'name': record['name'],
                         'repositoryUrl': 'https://doi.org/' + record['datasetId'],
                         'attributes': attributes}
        if record.get('version'):
            profiles[doi]['version'] = record['version']
    return profiles


REVIEWED_PROFILES = load_profiles()


def dataset_profile(article):
    doi = re.sub(r'^https?://(?:dx\.)?doi\.org/', '', str(article.get('doi') or '').strip(), flags=re.I).lower()
    return article.get('dataProfile') or REVIEWED_PROFILES.get(doi)


def normalize(article):
    item = dict(article)
    for field in ('title', 'titleCn', 'abstract', 'interpretationCn', 'doi', 'url',
                  'Subject', 'journal', 'authors', 'publishDate'):
        item[field] = str(item.get(field) or '').strip()
    item['doi'] = re.sub(r'^https?://(?:dx\.)?doi.org/', '', item['doi'], flags=re.I).lower()
    tags = item.get('tags') or []
    item['tags'] = [str(t).strip() for t in (tags if isinstance(tags, list) else re.split('[,，]', str(tags))) if str(t).strip()]
    profile = dataset_profile(item)
    if profile:
        item['dataProfile'] = profile
    item['id'] = item['doi'] or item['url'] or item['title'].lower()
    if urlparse(item['url']).scheme not in ('http', 'https'):
        item['url'] = ''
    item['evidenceStatus'] = 'abstract' if item['abstract'] else 'metadata-only'
    item['missingChecks'] = ['数据下载地址与可访问性', '数据使用许可', '研究对象与变量或内容', '样本、采集方式与学科条件']
    return item


_CATALOG_CACHE = None


def _catalog_signature(articles, source):
    if not isinstance(articles, list):
        return None
    if not articles:
        return (id(articles), 0, source)
    first, last = articles[0], articles[-1]
    return (
        id(articles),
        len(articles),
        source,
        first.get('doi') or first.get('title'),
        first.get('abstract') and len(str(first.get('abstract'))),
        last.get('doi') or last.get('title'),
        last.get('abstract') and len(str(last.get('abstract'))),
    )


def catalog(articles, source='memory'):
    global _CATALOG_CACHE
    sig = _catalog_signature(articles, source)
    if sig is not None and _CATALOG_CACHE is not None and _CATALOG_CACHE[0] == sig:
        cached = _CATALOG_CACHE[1]
        return {'articles': cached['articles'], 'summary': dict(cached['summary'])}

    unique = {}
    for article in articles:
        item = normalize(article)
        if item['id'] and item['id'] not in unique:
            unique[item['id']] = item
    items = sorted(unique.values(), key=lambda a: a['publishDate'], reverse=True)
    latest_date_str = max((a['publishDate'] for a in items), default='')
    summary = {
        'totalCount': len(items), 'source': source,
        'latestPublishDate': latest_date_str,
        'subjects': sorted({a['Subject'] for a in items if a['Subject']}),
        'journals': sorted({a['journal'] for a in items if a['journal']}),
        'years': sorted({a['publishDate'][:4] for a in items if len(a['publishDate']) >= 4}, reverse=True),
        'abstractCount': sum(bool(a['abstract']) for a in items),
        'translationCount': sum(bool(a['titleCn']) for a in items),
        'interpretationCount': sum(bool(a['interpretationCn']) for a in items),
        'chineseProcessedAt': max((a.get('chineseProcessing', {}).get('generatedAt', '') for a in items if isinstance(a.get('chineseProcessing'), dict)), default=''),
        'doiCount': sum(bool(a['doi']) for a in items),
        'subjectCounts': dict(Counter(a['Subject'] for a in items if a['Subject'])),
    }
    if len(latest_date_str) >= 10:
        try:
            from datetime import datetime as _dt, timedelta as _td
            anchor = _dt.strptime(latest_date_str[:10], '%Y-%m-%d')
            c7 = (anchor - _td(days=6)).strftime('%Y-%m-%d')
            c30 = (anchor - _td(days=29)).strftime('%Y-%m-%d')
            summary['latestBatchCount'] = sum(1 for a in items if a['publishDate'][:10] == latest_date_str[:10])
            summary['recent7Count'] = sum(1 for a in items if a['publishDate'][:10] >= c7)
            summary['recent30Count'] = sum(1 for a in items if a['publishDate'][:10] >= c30)
        except ValueError:
            pass
    built = {'articles': items, 'summary': summary}
    if sig is not None:
        _CATALOG_CACHE = (sig, built)
    return {'articles': items, 'summary': dict(summary)}


from research.search import CONCEPTS, build_concept_groups, expand_terms


def query_groups(query):
    """Compatibility wrapper returning synonym groups for query terms."""
    return [g['aliases'] for g in build_concept_groups(query)]


def evidence(article, terms):
    """Only return verbatim source snippets; never infer dataset suitability."""
    lowered_terms = [str(t).lower() for t in terms if t]
    for field in ('abstract', 'title'):
        value = str(article.get(field) or '')
        if not value:
            continue
        sentences = [s.strip() for s in re.split(r'(?<=[.!?])\s+|(?<=[。！？])', value) if s.strip()]
        best_sentence = ''
        best_hits = 0
        for sentence in sentences:
            low_sent = sentence.lower()
            hits = sum(2 if len(t) >= 4 else 1 for t in lowered_terms if t in low_sent)
            if hits > best_hits:
                best_hits = hits
                best_sentence = sentence
        if best_sentence:
            return {'field': field, 'text': best_sentence[:650]}
    return {'field': 'title', 'text': str(article.get('title') or '')[:650]}
