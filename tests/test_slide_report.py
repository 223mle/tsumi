"""Exercise the same CLI on current runs and an archived, offline report."""
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).parents[1] / 'skills/slide-skill-compare/scripts/report.py'


@unittest.skipUnless(importlib.util.find_spec('pymupdf') and importlib.util.find_spec('PIL'),
                     'requires PyMuPDF and Pillow')
class ReportTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.runs = self.root / 'runs'
        self.config = self.root / 'config.json'
        self.config.write_text(json.dumps(dict(name='demo', deck=['*.pdf'], place={}, variants='.', fixtures='.',
                                               title='A & B', cases={'demo': {'name': '</script>資料'}})))

    def add_run(self, variant, tag, deck=True):
        import pymupdf
        folder = self.runs / variant / ('demo_' + tag)
        folder.mkdir(parents=True)
        row = dict(variant=variant, case='demo', tag=tag, skill_used=True, finished_at='2026-01-01')
        (folder / 'metrics.json').write_text(json.dumps(row))
        if deck:
            with pymupdf.open() as pdf:
                pdf.new_page(width=400, height=300).insert_text((25, 80), 'Test', fontsize=18)
                pdf.save(folder / 'deck.pdf')

    def build(self, *args):
        subprocess.run([sys.executable, str(SCRIPT), str(self.config), *args], check=True,
                       env=dict(os.environ, SLIDE_COMPARE_RUNS=str(self.runs)), stdout=subprocess.PIPE)
        html = (self.root / 'report/index.html').read_text(encoding='utf-8')
        body = re.search(r'id="review-data">(.*?)</script>', html).group(1)
        return json.loads(body)['columns']

    def test_archive_retains_page_typography_and_paths(self):
        self.add_run('v10', 'r1')
        self.add_run('v2', 'r1')
        cols = self.build()
        self.assertEqual([c['variant'] for c in cols], ['v2', 'v10'])
        self.assertEqual(cols[0]['case_name'], '</script>資料')
        page = cols[0]['pages'][0]
        self.assertTrue((self.root / 'report' / page['src']).is_file())
        self.assertTrue(Path(cols[0]['sheets'][0]).is_file())
        self.assertEqual(page['type']['fonts'][0]['size'], 18)
        self.runs.rename(self.root / 'archived')
        self.assertEqual(self.build(), cols)
        # 画像フォルダ直下には資料の一覧画像だけを出力する。
        images = {p for p in (self.root / 'report/img').iterdir() if p.is_file()}
        self.assertEqual(images, {Path(p) for col in cols for p in col['sheets']})
        # 旧レポートの一覧画像しか残っていない場合もページを復元できる。
        path = self.root / 'report' / page['src']
        path.unlink()
        (path.parent / 'typography.json').unlink()
        path.parent.rmdir()
        legacy = self.build()[0]['pages'][0]
        self.assertIsNone(legacy['type'])
        self.assertEqual(legacy['page'], 1)
        self.assertTrue(path.is_file())

    def test_missing_latest_run_does_not_show_stale_pages(self):
        self.add_run('v1', 'r2')
        folder = self.runs / 'v1/demo_r2'
        self.assertTrue(self.build()[0]['pages'])
        (folder / 'deck.pdf').unlink()
        self.add_run('v1', 'r1')
        cols = self.build('--show', 'v1,v1:r1,v1:r2,v2')
        self.assertEqual([c['tag'] for c in cols], ['r2', 'r1', None])
        self.assertFalse(cols[0]['pages'])
        self.assertTrue(cols[1]['pages'])
        self.assertFalse(cols[2]['pages'])
        self.assertFalse((self.root / 'report/img/pages/v1_demo_r2').exists())
