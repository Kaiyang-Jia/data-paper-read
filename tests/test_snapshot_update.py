import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import app as server
from research import refresh_snapshot
from research.retention import prune_update_artifacts


class SnapshotUpdateTest(unittest.TestCase):
    def test_merge_preserves_curated_content_and_adds_evidence(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            snapshot = root / 'site/public/data/articles.json'
            snapshot.parent.mkdir(parents=True)
            snapshot.write_text(json.dumps({'articles':[{'doi':'10.1/test','title':'Original','titleCn':'人工校对标题','Subject':'水文学','abstract':''}]}),encoding='utf-8')
            incoming = root / 'incoming.jsonl'
            incoming.write_text(json.dumps({'doi':'10.1/test','title':'Changed','abstract':'Source abstract'})+'\n'+json.dumps({'doi':'10.1/new','title':'New paper','publishDate':'2026-10-02'}),encoding='utf-8')
            with patch.object(refresh_snapshot, 'ROOT', root), patch('builtins.print'):
                refresh_snapshot.refresh(incoming)
            result = json.loads(snapshot.read_text(encoding='utf-8'))
            old = next(p for p in result['articles'] if p['doi']=='10.1/test')
            self.assertEqual(old['titleCn'], '人工校对标题')
            self.assertEqual(old['title'], 'Original')
            self.assertEqual(old['abstract'], 'Source abstract')
            self.assertEqual(result['summary']['newCount'],1)
            self.assertEqual(result['summary']['totalCount'],2)

    def test_explicit_snapshot_source_never_loads_stale_database(self):
        with patch.dict('os.environ',{'DATAPAPER_CATALOG_SOURCE':'snapshot'}), patch.object(server.DBHelper,'get_all_processed_papers') as read:
            self.assertFalse(server.load_from_database())
        read.assert_not_called()

    def test_retention_prunes_redundant_copies_and_protects_active_links_and_checkpoints(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            state = base / 'update'
            ckpt = state / 'checkpoints'
            vec = base / 'vector'
            ckpt.mkdir(parents=True)
            vec.mkdir(parents=True)

            # Protected JSONL checkpoints & raw Crossref exports must NEVER be deleted
            for sacred in ('abstract_backfill_v1.jsonl', 'chinese_cards_v1.jsonl', 'crossref_2020-01-01.jsonl'):
                (ckpt / sacred).write_text('{"ok":true}\n', encoding='utf-8')

            # Redundant full-catalog pre-step copies & published backups
            for i in range(6):
                p = state / f'published-2026110{i}-000000.json'
                p.write_text('x' * 50, encoding='utf-8')
                b = ckpt / f'before_chinese_2026110{i}_000000.json'
                b.write_text('y' * 50, encoding='utf-8')

            # Vector indices: index-00 is oldest, but imagine `current` points to it -> MUST survive!
            idx_dirs = []
            for i in range(5):
                d = vec / f'index-0{i}'
                d.mkdir()
                (d / 'papers.faiss').write_bytes(b'v' * 100)
                idx_dirs.append(d)
            try:
                (vec / 'current').symlink_to(idx_dirs[0], target_is_directory=True)
                has_symlink = True
            except OSError:
                has_symlink = False

            stats = prune_update_artifacts(state, vec, keep_published=2, keep_checkpoints=2, keep_vectors=2)
            self.assertGreater(stats['deletedFiles'], 0)
            self.assertEqual(len(list(state.glob('published-*.json'))), 2)
            self.assertEqual(len(list(ckpt.glob('before_chinese_*.json'))), 2)
            for sacred in ('abstract_backfill_v1.jsonl', 'chinese_cards_v1.jsonl', 'crossref_2020-01-01.jsonl'):
                self.assertTrue((ckpt / sacred).exists())
            if has_symlink:
                self.assertTrue(idx_dirs[0].exists(), 'Active symlinked vector directory must never be pruned')
                self.assertEqual(len([p for p in vec.iterdir() if p.is_dir() and p.name.startswith('index-')]), 3)


if __name__ == '__main__':
    unittest.main()
