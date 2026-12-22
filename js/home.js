/* Homepage text from data/home.json (edited in Pages CMS). The HTML keeps its own copy as a fallback,
   so the page reads fine before this runs or if the file can't be loaded. */
(function () {
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safe = h => window.DOMPurify ? DOMPurify.sanitize(h, { FORBID_TAGS: ['style', 'form', 'input'], FORBID_ATTR: ['style'] }) : esc(h);
  const md = t => window.marked ? safe(marked.parse(String(t || ''))) : '<p>' + esc(t) + '</p>';
  const inline = t => window.marked ? safe(marked.parseInline(String(t || ''))) : esc(t);
  const okUrl = u => /^(https:\/\/|mailto:|[a-z0-9_\-./]+\.(html|pdf)(#.*)?$)/i.test(u || '');
  const ext = u => /^https:\/\//i.test(u) ? ' target="_blank" rel="noopener"' : '';
  const $ = k => document.querySelector(`[data-home="${k}"]`);
  fetch('data/home.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(h => {
    if (!h) return;
    const HL = ['gold', 'teal', 'pink']; let i = 0;
    if (h.headline && $('headline')) $('headline').innerHTML = esc(h.headline).replace(/==(.+?)==/g, (m, w) => `<span class="hl hl--${HL[i++ % 3]}">${w}</span>`);
    if (h.intro && $('intro')) $('intro').innerHTML = md(h.intro);
    if (Array.isArray(h.research) && $('research')) $('research').innerHTML = h.research.filter(r => r && r.title).map(r => {
      const t = okUrl(r.url) ? `<a href="${esc(r.url)}"${ext(r.url)}>${esc(r.title)}</a>` : esc(r.title);
      const links = (r.links || []).filter(l => l && l.label && okUrl(l.url)).map(l => `<a href="${esc(l.url)}"${ext(l.url)}>${esc(l.label)}</a>`).join('');
      return `<article class="paper"><p class="meta${r.in_progress ? ' meta--wip' : ''}">${esc(r.label)}</p><h3>${t}</h3>${r.summary ? `<p>${inline(r.summary)}</p>` : ''}${links ? `<p class="links">${links}</p>` : ''}</article>`;
    }).join('');
    if ($('tools_coming_soon')) $('tools_coming_soon').style.display = h.tools_coming_soon === false ? 'none' : '';
    if (h.tools_text && $('tools_text')) $('tools_text').innerHTML = inline(h.tools_text);
    if ($('tools_note')) { if (h.tools_note) $('tools_note').innerHTML = inline(h.tools_note); else $('tools_note').remove(); }
    if (Array.isArray(h.positions) && $('positions')) $('positions').innerHTML = h.positions.filter(p => p && (p.role || p.text)).map(p =>
      `<span class="yr">${esc(p.years)}</span><span><strong>${esc(p.role)}</strong>${p.text ? (/^(to |with )/i.test(p.text) ? ' ' : ', ') + inline(p.text) : ''}</span>`).join('');
    if (h.education && $('education')) $('education').innerHTML = (Array.isArray(h.education) ? h.education : String(h.education).split(/\n+/)).map(String).map(l => l.trim()).filter(Boolean).map(l => `<p>${inline(l)}</p>`).join('');
    document.querySelectorAll('.main a[href^="https://"]').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
  }).catch(() => {});
})();
