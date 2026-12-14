"""uv run --with pymupdf --with pillow python -m unittest discover -s tests -p 'test_slide_*.py'"""
import importlib.util
import pathlib
import unittest

try:
    import pymupdf
except ImportError:
    pymupdf = None

script = pathlib.Path(__file__).parents[1] / 'skills/slide-skill-compare/scripts/typography.py'
spec = importlib.util.spec_from_file_location('typography', script)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


@unittest.skipUnless(pymupdf, 'requires PyMuPDF')
class TypographyTests(unittest.TestCase):
    def setUp(self):
        self.doc = pymupdf.open()
        self.addCleanup(self.doc.close)
        self.page = self.doc.new_page(width=960, height=540)

    def test_sizes_locations_and_no_raw_text(self):
        self.page.insert_text((40, 100), 'Alpha', fontsize=19.99)
        self.page.insert_text((40, 140), 'B C', fontsize=20)
        self.page.insert_text((40, 170), '注記', fontsize=10, fontname='japan')
        self.page.insert_text((40, 200), 'Hidden', fontsize=8, render_mode=3)
        self.page.insert_text((40, 250), '   ', fontsize=7)
        result = module.summarize_page(self.page)
        self.assertEqual([f['size'] for f in result['fonts']], [10, 20])
        note, body = result['fonts']
        self.assertEqual(note['chars'], 2)
        self.assertEqual((body['name'], body['chars']), ('Helvetica', 7))
        self.assertEqual(len(body['boxes']), 2)
        self.assertNotIn('Alpha', str(result))

    def test_rotation_matches_rendered_coordinates(self):
        self.page.insert_text((40, 100), 'Example', fontsize=18)
        self.page.set_rotation(90)
        data = module.summarize_page(self.page)
        self.assertEqual((data['width'], data['height']), (540, 960))
        x, y, w, h = data['fonts'][0]['boxes'][0]
        self.assertLess(x, 440)
        self.assertGreater(x + w, 440)
        self.assertAlmostEqual(y, 40)
        self.assertGreater(h, w)

    def test_image_only_page(self):
        self.page.insert_image(self.page.rect, pixmap=self.page.get_pixmap())
        self.assertEqual(module.summarize_page(self.page)['fonts'], [])
