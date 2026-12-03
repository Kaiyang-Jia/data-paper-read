"""Offline contract tests: real model calls are intentionally mocked."""
import unittest
from unittest.mock import patch

import app as server
from research.catalog import catalog, evidence, expand_terms, normalize

PAPER = {'doi': '10.1234/test', 'title': 'Urban temperature observations in China',
         'abstract': 'We provide satellite temperature observations in China.',
         'journal': 'Scientific Data', 'publishDate': '2026-01-01', 'tags': None}


class ResearchWorkspaceTest(unittest.TestCase):
    def setUp(self):
        self.original = server.articles_data
        server.articles_data = [dict(PAPER)]
        self.client = server.app.test_client()

    def tearDown(self):
        server.articles_data = self.original

    def test_catalog_deduplicates_and_counts_actual_coverage(self):
        result = catalog([PAPER, PAPER, {**PAPER, 'doi': '10.1234/other', 'abstract': None}])
        self.assertEqual(result['summary']['totalCount'], 2)
        self.assertEqual(result['summary']['abstractCount'], 1)
        self.assertEqual(result['summary']['translationCount'], 0)

    def test_links_are_safe_and_missing_values_are_explicit(self):
        item = normalize({**PAPER, 'url': 'javascript:alert(1)', 'abstract': None})
        self.assertEqual(item['url'], '')
        self.assertEqual(item['evidenceStatus'], 'metadata-only')
        self.assertEqual(len(item['missingChecks']), 4)

    def test_chinese_query_expands_to_english(self):
        self.assertIn('urban', expand_terms('中国城市热岛', []))
        with patch.object(server.FAISS_STORE, 'search', return_value=[]):
            found = server.retrieve_research_candidates('中国城市热岛')
        self.assertEqual(found[0]['article']['doi'], PAPER['doi'])

    def test_evidence_is_verbatim(self):
        item = evidence(PAPER, ['satellite'])
        self.assertIn(item['text'], PAPER[item['field']])

    def test_invalid_payloads_return_400(self):
        for payload in ([], 'wrong', {'message': []}, {'message': '短'}, {'message': 'a'*1001}):
            with self.subTest(payload=str(payload)[:30]):
                self.assertEqual(self.client.post('/api/research-assistant', json=payload).status_code, 400)

    def test_unavailable_models_fall_back_without_fake_ai(self):
        with patch.object(server.FAISS_STORE, 'search', side_effect=RuntimeError('unavailable')), patch.object(server, 'generate_ai_recommendation', return_value=None):
            result = self.client.post('/api/research-assistant', json={'message': '中国城市热岛'}).get_json()
        self.assertEqual(result['mode'], 'local')
        self.assertEqual(result['recommendations'][0]['doi'], PAPER['doi'])
        self.assertIn('evidence', result['recommendations'][0])

    def test_ai_cannot_insert_unknown_or_duplicate_papers(self):
        output = {'answer': 'test', 'recommendations': [None, {'id': 'fabricated'}, {'id': PAPER['doi']}, {'id': PAPER['doi']}]}
        with patch.object(server.FAISS_STORE, 'search', return_value=[]), patch.object(server, 'generate_ai_recommendation', return_value=output):
            result = self.client.post('/api/research-assistant', json={'message': 'urban temperature'}).get_json()
        self.assertEqual(result['mode'], 'ai')
        self.assertEqual(len(result['recommendations']), 1)
        self.assertEqual(result['recommendations'][0]['doi'], PAPER['doi'])

    def test_no_match_does_not_invent_recommendations(self):
        with patch.object(server.FAISS_STORE, 'search', return_value=[]):
            result = self.client.post('/api/research-assistant', json={'message': 'zzzzxyxyxy'}).get_json()
        self.assertEqual(result['recommendations'], [])

    def test_browsing_never_starts_crawler(self):
        with patch.object(server, 'update_data') as update, patch.object(server, 'get_data_status', return_value={}):
            self.assertEqual(self.client.get('/').status_code, 200)
        update.assert_not_called()

    def test_refresh_requires_operator_token(self):
        with patch.object(server, 'update_data') as update:
            self.assertEqual(self.client.post('/refresh').status_code, 403)
        update.assert_not_called()

    def test_catalog_api_works_without_homepage(self):
        result = self.client.get('/api/catalog')
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.get_json()['summary']['totalCount'], 1)

    def test_catalog_page_filters_and_paginates_full_catalog(self):
        server.articles_data = [dict(PAPER, doi=f'10.1234/{i}', title=f'urban record {i}', publishDate=f'2026-01-{i:02d}') for i in range(1, 16)] + [dict(PAPER, doi='10.1234/other', title='genome', abstract='genome', publishDate='2025-01-01')]
        result = self.client.get('/api/catalog/page?q=urban&page=2&size=10').get_json()
        self.assertEqual(result['summary']['totalCount'], 16)
        self.assertEqual(result['pagination']['total'], 15)
        self.assertEqual(len(result['articles']), 5)
        self.assertEqual(result['pagination']['page'], 2)
        self.assertEqual(self.client.get('/api/catalog/page?year=2025').get_json()['pagination']['total'], 1)

    def test_catalog_lookup_returns_only_requested_articles(self):
        server.articles_data = [dict(PAPER), dict(PAPER, doi='10.1234/other')]
        result = self.client.post('/api/catalog/lookup', json={'keys': ['10.1234/other']}).get_json()
        self.assertEqual([a['doi'] for a in result['articles']], ['10.1234/other'])
        self.assertEqual(self.client.post('/api/catalog/lookup', json={'keys': ['x'] * 501}).status_code, 400)

    def test_specificity_gate_rejects_unrelated_china_frog_genome_noise(self):
        frog_paper = {
            'doi': '10.1038/frog-genome',
            'title': 'A chromosome-level genome and haplotype assembly of Quasipaa robertingeri',
            'titleCn': '罗氏棘蛙染色体水平基因组与单倍型组装',
            'abstract': 'This dataset covers an endemic frog species distributed in western China.',
            'Subject': '生物与组学',
            'publishDate': '2026-11-29',
        }
        expansion_paper = {
            'doi': '10.5194/urban-expansion',
            'title': 'Mapping three decades of urban growth in China: 30m annual building height dataset',
            'titleCn': '绘制中国三十年城市增长：30米年度建筑高度数据集',
            'abstract': 'Satellite remote sensing observations of built-up urban expansion across Chinese cities.',
            'Subject': '地理与环境',
            'publishDate': '2026-07-24',
        }
        lst_paper = {
            'doi': '10.5194/china-lst',
            'title': 'Downscaled land surface temperature dataset over China from FY-4A satellite',
            'titleCn': '基于FY-4A卫星的中国降尺度地表温度数据集',
            'abstract': 'Daily land surface temperature derived from thermal infrared remote sensing in China.',
            'Subject': '地理与环境',
            'publishDate': '2026-08-26',
        }
        server.articles_data = [frog_paper, expansion_paper, lst_paper]
        query = '我想研究城市扩张与地表温度的关系，有哪些覆盖中国城市的遥感数据？'
        with patch.object(server.FAISS_STORE, 'search', return_value=[]), patch.object(server, 'generate_ai_recommendation', return_value=None):
            result = self.client.post('/api/research-assistant', json={'message': query}).get_json()
        dois = [r['doi'] for r in result['recommendations']]
        self.assertIn('10.5194/urban-expansion', dois)
        self.assertIn('10.5194/china-lst', dois)
        self.assertNotIn('10.1038/frog-genome', dois)
        self.assertTrue(result['answer'])
        self.assertTrue(all(r.get('reason') for r in result['recommendations']))

    def test_word_boundary_prevents_substring_false_positives(self):
        fdg_pet = {
            'doi': '10.1038/fdg-pet',
            'title': 'Whole-body FDG PET/CT dataset in oncology',
            'abstract': 'Fluorodeoxyglucose imaging across generated cohorts.',
            'Subject': '医学与健康',
            'publishDate': '2026-09-01',
        }
        diabetes = {
            'doi': '10.1038/t1d-cohort',
            'title': 'Longitudinal clinical blood glucose monitoring in type 1 diabetes patients',
            'abstract': 'Follow-up clinical dataset of diabetes patients.',
            'Subject': '医学与健康',
            'publishDate': '2026-08-01',
        }
        server.articles_data = [fdg_pet, diabetes]
        with patch.object(server.FAISS_STORE, 'search', return_value=[]):
            found = server.retrieve_research_candidates('糖尿病患者的长期随访与临床测量数据')
        self.assertEqual([c['article']['doi'] for c in found], ['10.1038/t1d-cohort'])

    def test_streaming_ndjson_emits_preliminary_candidates_answer_deltas_and_final(self):
        import json as _json
        fake_events = [
            ('delta', '建议采用卫星地表温度数据集，'),
            ('delta', '结合原文确认分辨率。'),
            ('result', {
                'answer': '建议采用卫星地表温度数据集，结合原文确认分辨率。',
                'recommendations': [{'id': PAPER['doi'], 'reason': '摘要报告中国卫星温度观测。'}],
            }),
        ]
        with patch.object(server.FAISS_STORE, 'search', return_value=[]), patch.object(server, 'stream_ai_recommendation_events', return_value=iter(fake_events)):
            resp = self.client.post('/api/research-assistant', json={
                'message': '中国城市温度观测数据',
                'followUps': ['优先卫星观测'],
                'stream': True,
            })
            body_text = resp.get_data(as_text=True)
        self.assertEqual(resp.status_code, 200)
        self.assertIn('application/x-ndjson', resp.content_type)
        frames = [_json.loads(line) for line in body_text.splitlines() if line.strip()]
        self.assertEqual(frames[0]['type'], 'candidates')
        self.assertEqual(frames[0]['recommendations'][0]['doi'], PAPER['doi'])
        deltas = [f['delta'] for f in frames if f['type'] == 'answer_delta']
        self.assertEqual(''.join(deltas), '建议采用卫星地表温度数据集，结合原文确认分辨率。')
        final = frames[-1]
        self.assertEqual(final['type'], 'final')
        self.assertEqual(final['mode'], 'ai')
        self.assertEqual(final['followUps'], ['优先卫星观测'])
        self.assertEqual(final['recommendations'][0]['reason'], '摘要报告中国卫星温度观测。')
        # Invalid followUps rejected with 400
        bad = self.client.post('/api/research-assistant', json={'message': '中国城市温度', 'followUps': ['x'] * 7})
        self.assertEqual(bad.status_code, 400)

    def test_recommendation_reason_is_paper_specific_and_never_fabricates_narrow_labels(self):
        auto_climate_corpus = {
            'doi': '10.1038/auto-climate',
            'title': 'Machine-learning annotated corpus of Canadian climate articles',
            'titleCn': '加拿大气候文章机器学习标注语料库',
            'abstract': 'An annotated benchmark corpus of 280,000 English climate news articles.',
            'interpretationCn': '该数据集构建了加拿大英语气候新闻语料库，采用机器学习自动标注，可用于气候传播分析。',
            'tags': ['气候传播', '新闻语料库', '机器学习标注'],
            'Subject': 'AI与计算',
            'publishDate': '2026-09-10',
        }
        zh_legal_paper = {
            'doi': '10.1038/zh-legal',
            'title': 'Chinese Legal Conflict Review Dataset with Human-Annotated Provisions',
            'titleCn': '中文法律冲突审查与文本分类数据集',
            'abstract': 'A human-annotated Chinese text classification dataset containing 6,995 provisions.',
            'interpretationCn': '该数据集构建了中文法律冲突审查数据集，包含6,995条人工标注的立法条款并设冲突分类任务，可用于自动化法律冲突审查研究。',
            'tags': ['法律冲突审查', '中文法律数据集', '文本分类'],
            'Subject': 'AI与计算',
            'publishDate': '2026-09-12',
        }
        server.articles_data = [auto_climate_corpus, zh_legal_paper]
        with patch.object(server.FAISS_STORE, 'search', return_value=[]), patch.object(server, 'generate_ai_recommendation', return_value=None):
            result = self.client.post('/api/research-assistant', json={'message': '中文文本分类与人工标注数据'}).get_json()
        recs = result['recommendations']
        self.assertEqual(recs[0]['doi'], '10.1038/zh-legal')
        self.assertIn('6,995', recs[0]['reason'])
        self.assertIn('法律冲突审查', recs[0]['reason'])
        if len(recs) > 1:
            self.assertNotEqual(recs[0]['reason'], recs[1]['reason'])
            # Must NOT falsely claim the English machine-annotated climate corpus has "人工标注" or "文本分类"
            self.assertIn('未直接提及', recs[1]['reason'])


if __name__ == '__main__':
    unittest.main()
