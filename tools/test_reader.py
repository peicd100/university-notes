"""Regression checks for nav order, privacy and rendering of copied notes."""
from types import SimpleNamespace as Node
import unittest

from tools.reader import catalogue, configured_nav, directory, prepare


class ReaderTest(unittest.TestCase):
    def test_nav_keeps_order_labels_depth_and_only_declared_pages(self):
        def page(name):
            return Node(file=Node(src_uri=name+'.md'), title=name, url=name+'.html', is_page=True,
                        meta={}, content='')
        a, b, private, orphan = map(page, ['a', 'b', 'secret', 'draft'])
        a.content = '<a href="b.html#section">B</a>'
        private.meta = {'search': {'exclude': True}}
        private.content = '<a href="b.html">B</a>'
        config = {'nav': ['index.md', {'自訂': [{'分類': [{'深層': [{'別名': 'b.md'}, 'a.md']}]}]},
                          'secret.md', 'handout.pdf', 'javascript:noop()']}
        nav = configured_nav(Node(pages=[page('index'), a, b, orphan, private]), config)
        tree = catalogue(nav.items)
        self.assertEqual([x['title'] for x in tree], ['自訂','secret','handout.pdf'])
        self.assertEqual(tree[0]['count'], 2)
        entries = directory(nav)
        self.assertEqual(entries[0]['title'], '別名')
        self.assertEqual(entries[0]['path'], ['自訂','分類','深層'])
        self.assertEqual(entries[0]['refs'], ['a.html'])
        self.assertEqual([x['review'] for x in entries], [True,True,False,False])

    def test_control_signature_and_code_safety(self):
        fence = '<div class="highlight"><pre><span></span><code>{}\n</code></pre></div>'
        for code in ['Phase A — Internal Control Surface | TURN=1 | PROMPT=V',
                     'TEXT HANDOFF | STATE={GOAL=read}']:
            source = fence.format(code)
            html = prepare(source)
            self.assertIn('data-search-exclude', html)
            self.assertIn(source,html)
        for code in ['PROMPT=hello', 'TEXT HANDOFF', 'STATE=1', 'TURN=2 | PROMPT=ok', 'class A: pass']:
            self.assertEqual(prepare(fence.format(code)),fence.format(code))

    def test_review_targets_preserve_existing_anchors(self):
        source = '<details id="mine" class="danger"><pre class="arithmatex">x</pre></details>'
        result = prepare(source + '<div class="admonition danger">abc</div>')
        self.assertEqual(result.count('id="mine"'),1)
        self.assertIn('id="peicd-danger-block-2"',result)
        self.assertIn('id="peicd-formula-block-1"',result)
        self.assertEqual(result.count('data-review='),3)
        collision = prepare('<p id="peicd-danger-block-1"></p><details class="danger"></details>')
        self.assertIn('id="peicd-danger-block-2"',collision)
