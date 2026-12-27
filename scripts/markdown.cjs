// A small Markdown-to-HTML converter for the guides in docs/guides (built into shop/guides by
// scripts/build-storefront.cjs). It handles what the guides use: headings, paragraphs, lists
// (one level), tables, notes ("> "), bold, code and links. Every piece of text is escaped first,
// and links may only be relative or https, so a guide can't put a script on the page.
const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const slug = text => text.toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

function safeHref(href) {
  const h = href.trim();
  if (/^https:\/\//i.test(h)) return h;
  if (/^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith('//')) return null;   // javascript:, data:, http:, protocol-relative
  return h;
}
function inline(text) {
  let out = escape(text);
  out = out.replace(/`([^`]+)`/g, (m, c) => '<code>' + c + '</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => {
    const raw = href.replace(/&amp;/g, '&'), safe = safeHref(raw);
    if (!safe) return label;
    const outside = /^https:/i.test(safe);
    return '<a href="' + escape(safe) + '"' + (outside ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + label + (outside ? '<span class="visually-hidden"> (opens in a new tab)</span>' : '') + '</a>';
  });
  return out;
}

// Returns { html, title, toc }: the first "# " heading is the title (not in html); "## " headings make the contents list
function markdown(source) {
  const lines = String(source).replace(/\r/g, '').split('\n'), html = [], toc = [], used = {};
  let title = '', para = [], list = null, quote = [];
  const flushPara = () => { if (para.length) { html.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } };
  const flushList = () => { if (list) { html.push('<' + list.tag + '>' + list.items.map(i => '<li>' + inline(i) + '</li>').join('') + '</' + list.tag + '>'); list = null; } };
  const flushQuote = () => { if (quote.length) { html.push('<p class="notice">' + inline(quote.join(' ')) + '</p>'); quote = []; } };
  const flush = () => { flushPara(); flushList(); flushQuote(); };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], t = line.trim();
    if (!t) { flush(); continue; }
    if (/^<!--/.test(t)) { while (i < lines.length && !lines[i].includes('-->')) i++; continue; }
    let m = /^(#{1,4})\s+(.*)$/.exec(t);
    if (m) {
      flush();
      if (m[1].length === 1 && !title) { title = m[2].trim(); continue; }
      const level = Math.min(4, m[1].length), text = inline(m[2].trim());
      let id = slug(m[2]) || 'section'; while (used[id]) id += '-x'; used[id] = true;
      if (level === 2) toc.push({ id, text });
      html.push('<h' + level + ' id="' + id + '">' + text + '</h' + level + '>');
      continue;
    }
    if (/^\|.*\|$/.test(t) && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
      flush();
      const cells = row => row.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(t); i += 2; const body = [];
      while (i < lines.length && /^\|.*\|$/.test(lines[i].trim())) body.push(cells(lines[i++]));
      i--;
      html.push('<div class="cmp" role="region" tabindex="0" aria-label="Table (scrolls sideways)"><table><thead><tr>' + head.map(h => '<th scope="col">' + inline(h) + '</th>').join('') + '</tr></thead><tbody>' +
        body.map(r => '<tr>' + r.map((c, k) => k ? '<td>' + inline(c) + '</td>' : '<th scope="row">' + inline(c) + '</th>').join('') + '</tr>').join('') + '</tbody></table></div>');
      continue;
    }
    m = /^([-*]|\d+\.)\s+(.*)$/.exec(t);
    if (m) {
      flushPara(); flushQuote();
      const tag = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (list && list.tag !== tag) flushList();
      if (!list) list = { tag, items: [] };
      list.items.push(m[2]);
      continue;
    }
    if (/^>\s?/.test(t)) { flushPara(); flushList(); quote.push(t.replace(/^>\s?/, '')); continue; }
    if (list && /^\s{2,}/.test(line)) { list.items[list.items.length - 1] += ' ' + t; continue; }
    flushList(); flushQuote(); para.push(t);
  }
  flush();
  return { html: html.join('\n'), title, toc };
}
module.exports = { markdown, escape };
