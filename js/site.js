/* Page switches. data/site.json says which optional pages are shown:
   { "pages": { "library": true, "mindmap": false, "writing": false } }
   - nav links marked data-page="…" disappear when their page is off
   - a page whose <body data-page="…"> is off shows a short "coming soon" note instead */
(function () {
  const ONE = window.SITE_ROOT || '';
  window.siteSettings = fetch(ONE + 'data/site.json', { cache: 'no-cache' })
    .then(r => r.ok ? r.json() : { pages: {} })
    .catch(() => ({ pages: {} }));
  window.siteSettings.then(s => {
    const pages = (s && s.pages) || {};
    document.querySelectorAll('[data-page-link]').forEach(a => {
      if (pages[a.dataset.pageLink] === false) a.remove();
    });
    const me = document.body.dataset.page;
    if (me && pages[me] === false) {
      document.body.classList.add('page-off');
      const box = document.createElement('div');
      box.className = 'page-off-note';
      box.innerHTML = '<p class="k">Coming soon</p><p>This page isn\'t open yet.</p><p><a href="index.html">← Back to the homepage</a></p>';
      document.body.appendChild(box);
    }
  });
})();
