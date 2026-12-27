// The guide converter (scripts/markdown.cjs): structure, escaping and safe links
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { markdown } = require('../scripts/markdown.cjs');

test('headings, contents, lists, tables and notes', () => {
  const r = markdown('# Title\n\nIntro **bold** and `code`.\n\n## First part\n\n- one\n- two\n  continued\n\n1. a\n2. b\n\n| A | B |\n| --- | --- |\n| x | y |\n\n> A note\n\n## First part\n');
  assert.strictEqual(r.title, 'Title');
  assert.deepStrictEqual(r.toc.map(t => t.id), ['first-part', 'first-part-x']);
  assert.match(r.html, /<p>Intro <strong>bold<\/strong> and <code>code<\/code>\.<\/p>/);
  assert.match(r.html, /<ul><li>one<\/li><li>two continued<\/li><\/ul>/);
  assert.match(r.html, /<ol><li>a<\/li><li>b<\/li><\/ol>/);
  assert.match(r.html, /<th scope="col">A<\/th>.*<th scope="row">x<\/th><td>y<\/td>/s);
  assert.match(r.html, /<p class="notice">A note<\/p>/);
  assert.doesNotMatch(r.html, /Title/);
});

test('text is escaped and unsafe links are dropped', () => {
  const r = markdown('# T\n\n<script>alert(1)</script> <img src=x onerror=alert(1)>\n\n[bad](javascript:alert(1)) [data](data:text/html,x) [http](http://example.com) [ok](help.html#returns) [out](https://example.com/a?b=1&c=2)\n');
  assert.doesNotMatch(r.html, /<script|<img/);
  assert.match(r.html, /&lt;script&gt;/);
  assert.doesNotMatch(r.html, /javascript:|data:text|http:\/\//);
  assert.match(r.html, /<a href="help.html#returns">ok<\/a>/);
  assert.match(r.html, /<a href="https:\/\/example.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">out<span class="visually-hidden"> \(opens in a new tab\)<\/span><\/a>/);
  assert.match(r.html, /<p>bad\) data http /);
});

test('the published guides have a title, a description and contents', () => {
  for (const file of ['docs/guides/buyer-guide.md', 'docs/guides/seller-manual.md']) {
    const src = fs.readFileSync(file, 'utf8'), r = markdown(src);
    assert.ok(r.title, file + ' title');
    assert.match(src, /<!--\s*description:/, file + ' description');
    assert.ok(r.toc.length >= 5, file + ' contents');
    assert.doesNotMatch(src, /<!--\s*description:[^>]*-->[\s\S]*<!--\s*description:/, file + ' one description');
  }
});
