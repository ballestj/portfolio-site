/* Reads the site's content. Books, thoughts and posts are folders of small JSON files (one per entry,
   edited in Pages CMS). A static site can't list a folder, so the file list comes from GitHub's public
   API, cached for ten minutes per visit. If that fails, the older combined files in data/ are used. */
(function () {
  const REPO = 'ballestj/portfolio-site', BRANCH = 'main';
  const idOf = v => String(v || '').split('/').pop().replace(/\.json$/i, '');
  async function listFiles() {
    try {
      const c = JSON.parse(sessionStorage.getItem('contentTree') || 'null');
      if (c && Date.now() - c.t < 10 * 60 * 1000) return c.paths;
    } catch (e) {}
    const r = await fetch(`https://api.github.com/repos/${REPO}/git/trees/${BRANCH}?recursive=1`);
    if (!r.ok) throw new Error('tree ' + r.status);
    const j = await r.json();
    const paths = (j.tree || []).filter(x => x.type === 'blob' && /^data\/(books|thoughts|posts)\/[^/]+\.json$/i.test(x.path)).map(x => x.path);
    try { sessionStorage.setItem('contentTree', JSON.stringify({ t: Date.now(), paths })); } catch (e) {}
    return paths;
  }
  async function lastEdit(path) {
    const key = 'edited:' + path;
    try { const c = JSON.parse(sessionStorage.getItem(key) || 'null'); if (c && Date.now() - c.t < 10 * 60 * 1000) return c.d; } catch (e) {}
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/commits?path=${encodeURIComponent(path)}&sha=${BRANCH}&per_page=1`);
      const j = r.ok ? await r.json() : [];
      const d = (j[0] && j[0].commit && j[0].commit.committer && j[0].commit.committer.date) || '';
      try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), d })); } catch (e) {}
      return d;
    } catch (e) { return ''; }
  }
  async function readJSON(path) {
    let r = await fetch(path, { cache: 'no-cache' }).catch(() => null);
    if (!r || !r.ok) r = await fetch(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/${path}`).catch(() => null);   // just saved, not deployed yet
    if (!r || !r.ok) return null;
    return r.json().catch(() => null);
  }
  async function folder(paths, dir) {
    const mine = paths.filter(p => p.startsWith(`data/${dir}/`));
    const out = await Promise.all(mine.map(async p => { const o = await readJSON(p); return o ? { ...o, _id: idOf(p) } : null; }));
    return out.filter(Boolean);
  }
  async function fromFolders() {
    const paths = await listFiles();
    const [books, nodes, posts, themesFile] = await Promise.all([folder(paths, 'books'), folder(paths, 'thoughts'), folder(paths, 'posts'), readJSON('data/themes.json')]);
    const items = books.map(b => ({ ...b, id: idOf(b.id || b._id) }));
    // more than one reading paper ticked "On my desk": the one edited last wins, so look up when each was saved
    const cands = items.filter(b => b.kind === 'paper' && b.status === 'reading' && b.desk !== false);
    if (cands.length > 1) await Promise.all(cands.map(async b => { b._edited = await lastEdit(`data/books/${b._id}.json`); }));
    const ns = nodes.map(n => ({ ...n, id: idOf(n.id || n._id), theme: idOf(n.theme), book: idOf(n.book) }));
    const links = [];
    ns.forEach(n => (n.connects || []).forEach(c => { const to = idOf(c && (c.to || c)); if (to) links.push({ from: n.id, to, kind: (c && c.label) || 'links to' }); }));
    const ps = posts.map(p => ({ ...p, slug: idOf(p.slug || p._id), thoughts: (p.thoughts || []).map(idOf), books: (p.books || []).map(idOf) }));
    return { library: { items }, thoughts: { themes: (themesFile && themesFile.themes) || [], nodes: ns, links }, writing: { posts: ps } };
  }
  async function fromCombined() {
    const [library, thoughts, writing] = await Promise.all(['data/library.json', 'data/thoughts.json', 'data/writing.json'].map(readJSON));
    return { library: library || { items: [] }, thoughts: thoughts || { themes: [], nodes: [], links: [] }, writing: writing || { posts: [] } };
  }
  let once = null;
  window.loadContent = () => once || (once = fromFolders().catch(err => { console.warn('content: using combined files', err); return fromCombined(); }));
})();
