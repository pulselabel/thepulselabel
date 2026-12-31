/* ==========================================================================
   Pulse Label — classement.js
   Filtres (recherche, type, zone, pays, parc, constructeur, Tier) et tris
   (XP, critère, année, nom), sur les données écrites dans la page par
   build.mjs. Aucun appel réseau : tout est instantané.
   Les filtres sont reflétés dans l'URL pour pouvoir partager une vue :
   /classement?type=darkride&zone=europe&tri=immersion
   ========================================================================== */
(function () {
  const D = JSON.parse(document.getElementById('rk-data').textContent);
  const ALL = D.items;
  const PAGE = D.pageSize || 30;
  const { card, esc } = window.PLCard;
  const $ = s => document.querySelector(s);
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const uniq = (list, key) => [...new Set(list.map(key).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'fr'));
  ALL.forEach(a => { a._hay = norm([a.n, a.p, a.c, a.co, a.mf, a.m, a.y].join(' ')); });

  // Filtres : clé dans l'état, paramètre d'URL, propriété de l'attraction, sélecteur
  const FILTERS = [
    { k: 'zone', url: 'zone', prop: 'r', el: '#f-zone', all: 'Toutes les zones', label: v => D.regions[v] || v },
    { k: 'country', url: 'pays', prop: 'co', el: '#f-country', all: 'Tous les pays' },
    { k: 'park', url: 'parc', prop: 'ps', el: '#f-park', all: 'Tous les parcs', label: v => (ALL.find(a => a.ps === v) || {}).p || v },
    { k: 'maker', url: 'constructeur', prop: 'mf', el: '#f-maker', all: 'Tous les constructeurs' },
    { k: 'tier', url: 'tier', prop: 'tn', el: '#f-tier', all: 'Tous les Tiers' },
    { k: 'status', url: 'statut', prop: 'st', el: '#f-status', all: 'Toutes', def: 'Testées' },
    { k: 'op', url: 'exploitation', prop: 'opn', el: '#f-op', all: 'Toutes' },
  ];
  // Mode « notes à venir » : les filtres de score n'existent pas dans la page
  for (let i = FILTERS.length - 1; i >= 0; i--) if (!document.querySelector(FILTERS[i].el)) FILTERS.splice(i, 1);
  const DEFAULT_SORT = D.coming ? 'name' : 'xp';
  ALL.forEach(a => { a.tn = a.ti != null ? D.tiers[a.ti].name : ''; a.st = a.ut ? 'Pas encore testées' : 'Testées'; a.opn = D.operation[a.op || 'en-service']; });

  const params = new URLSearchParams(location.search);
  const state = { q: params.get('q') || '', type: params.get('type') || 'all', sort: params.get('tri') || DEFAULT_SORT, limit: PAGE };
  // Par défaut, le classement n'affiche que les attractions testées (« ?statut=toutes » pour tout voir)
  const DEF = f => f.def || 'all';
  FILTERS.forEach(f => { const v = params.get(f.url); state[f.k] = v === 'toutes' ? 'all' : (v || DEF(f)); });

  function matches(a, ignore) {
    if (state.q && !a._hay.includes(norm(state.q))) return false;
    if (ignore !== 'type' && state.type !== 'all' && a.t !== state.type) return false;
    for (const f of FILTERS) {
      if (ignore !== f.k && state[f.k] !== 'all' && String(a[f.prop]) !== state[f.k]) return false;
    }
    return true;
  }

  const crit = k => (a, b) => (b.sc ? b.sc[k] : -1) - (a.sc ? a.sc[k] : -1) || byXP(a, b);
  // À XP égaux, le rang (départagé par la note Sensations) fixe l'ordre
  const byXP = (a, b) => (b.xp ?? -1) - (a.xp ?? -1) || (a.rk ?? 1e9) - (b.rk ?? 1e9) || a.n.localeCompare(b.n, 'fr');
  const SORTS = {
    xp: byXP,
    recent: (a, b) => (b.y || 0) - (a.y || 0) || byXP(a, b),
    name: (a, b) => a.n.localeCompare(b.n, 'fr'),
  };
  D.criteria.forEach(c => { SORTS[c.key] = crit(c.key); });

  /* ── Contrôles : chaque liste ne propose que les valeurs encore possibles ── */
  function renderControls() {
    const focused = document.activeElement && document.activeElement.closest('#types') ? document.activeElement.dataset.type : null;
    const base = ALL.filter(a => matches(a, 'type'));
    const present = Object.keys(D.types).filter(t => ALL.some(a => a.t === t));
    $('#types').innerHTML = [['all', 'Tous les types', base.length]]
      .concat(present.map(t => [t, D.types[t], base.filter(a => a.t === t).length]))
      .map(([v, t, n]) => `<button type="button" class="chip" data-type="${v}" aria-pressed="${state.type === v}"${n === 0 && state.type !== v ? ' disabled' : ''}>${esc(t)} <span class="n">${n}</span></button>`)
      .join('');
    if (focused) { const c = document.querySelector(`#types [data-type="${focused}"]`); if (c) c.focus({ preventScroll: true }); }

    for (const f of FILTERS) {
      const pool = ALL.filter(a => matches(a, f.k));
      let values = uniq(pool, a => a[f.prop]);
      if (f.k === 'tier') values = D.tiers.map(t => t.name).filter(n => values.includes(n));
      if (state[f.k] !== 'all' && !values.includes(state[f.k])) values.unshift(state[f.k]);
      $(f.el).innerHTML = `<option value="all">${f.all}</option>` + values.map(v =>
        `<option value="${esc(v)}"${state[f.k] === String(v) ? ' selected' : ''}>${esc(f.label ? f.label(v) : v)}</option>`).join('');
    }
    $('#f-sort').value = state.sort;
    if ($('#q').value !== state.q) $('#q').value = state.q;
  }

  function syncURL() {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.type !== 'all') p.set('type', state.type);
    FILTERS.forEach(f => { if (state[f.k] !== DEF(f)) p.set(f.url, state[f.k] === 'all' ? 'toutes' : state[f.k]); });
    if (state.sort !== DEFAULT_SORT) p.set('tri', state.sort);
    const qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }

  const activeCount = () => [state.q, state.type !== 'all', ...FILTERS.map(f => state[f.k] !== DEF(f))].filter(Boolean).length;

  function render() {
    renderControls();
    syncURL();
    const list = ALL.filter(a => matches(a)).sort(SORTS[state.sort] || byXP);
    const shown = list.slice(0, state.limit);
    const n = activeCount();
    const untested = state.status === 'Testées' ? ALL.filter(a => a.st !== 'Testées' && matches(a, 'status')).length : 0;
    $('#summary-count').innerHTML = `${list.length} attraction${list.length > 1 ? 's' : ''} ${state.status === 'Testées' ? (list.length > 1 ? 'notées' : 'notée') : ''}${n ? ' pour ces filtres' : ''}`
      + (untested ? ` · <button type="button" class="link-btn" data-show-untested>voir aussi les ${untested} à évaluer</button>` : '');
    $('#reset').hidden = !n;
    $('#filters-count').textContent = (n + (state.sort !== DEFAULT_SORT ? 1 : 0)) || '';
    $('#filters-apply').textContent = list.length ? `Voir ${list.length === 1 ? 'le résultat' : `les ${list.length} résultats`}` : 'Aucun résultat';

    if (!list.length) {
      $('#list').innerHTML = `<li class="state"><h2>Aucune attraction ne correspond</h2>
        <p>Élargissez la recherche ou retirez un filtre pour retrouver des résultats.</p>
        <button type="button" class="btn btn-outline" data-reset>Retirer les filtres</button></li>`;
      $('#more').hidden = true;
      return;
    }
    // Animation : les cartes glissent vers leur nouvelle place (filtre, tri)
    const animate = render.ready && shown.length <= 60 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const before = {};
    if (animate) document.querySelectorAll('#list > li[data-s]').forEach(li => {
      const r = li.getBoundingClientRect(); if (r.bottom > -200 && r.top < innerHeight + 200) before[li.dataset.s] = r.top;
    });
    $('#list').innerHTML = shown.map(a => card(a, D)).join('');
    if (animate) document.querySelectorAll('#list > li[data-s]').forEach(li => {
      const top = li.getBoundingClientRect().top;
      if (top > innerHeight + 200 || top < -200) return;
      const old = before[li.dataset.s];
      if (old == null) li.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
      else if (Math.abs(old - top) > 1) li.animate([{ transform: `translateY(${old - top}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.2,.7,.2,1)' });
    });
    render.ready = true;
    $('#more').hidden = list.length <= state.limit;
    $('#more-btn').textContent = `Afficher plus (${list.length - shown.length} restantes)`;
  }

  /* ── Événements ── */
  let t;
  $('#q').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value.trim(); state.limit = PAGE; render(); }, 140); });
  $('#types').addEventListener('click', e => {
    const b = e.target.closest('[data-type]'); if (!b) return;
    state.type = b.dataset.type; state.limit = PAGE; render();
  });
  FILTERS.forEach(f => $(f.el).addEventListener('change', e => { state[f.k] = e.target.value; state.limit = PAGE; render(); }));
  $('#f-sort').addEventListener('change', e => { state.sort = e.target.value; render(); });
  $('#more-btn').addEventListener('click', () => { state.limit += PAGE; render(); });

  /* ── Mobile : panneau de filtres repliable ── */
  const panel = $('#filters-panel'), toggle = $('#filters-toggle');
  const setPanel = open => { panel.classList.toggle('open', open); toggle.setAttribute('aria-expanded', String(open)); };
  toggle.addEventListener('click', () => setPanel(!panel.classList.contains('open')));
  $('#filters-apply').addEventListener('click', () => {
    setPanel(false); toggle.focus({ preventScroll: true });
    const top = $('#list').getBoundingClientRect().top;
    if (top < 0 || top > innerHeight) {
      const offset = document.querySelector('.pl-header').offsetHeight + document.querySelector('.rk-tools').offsetHeight + 12;
      scrollTo({ top: scrollY + top - offset, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && panel.classList.contains('open')) { setPanel(false); toggle.focus(); } });
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-show-untested]')) return;
    state.status = 'all'; state.limit = PAGE; render();
  });
  function reset() { Object.assign(state, { q: '', type: 'all', limit: PAGE }); FILTERS.forEach(f => { state[f.k] = DEF(f); }); render(); }
  $('#reset').addEventListener('click', reset);
  document.addEventListener('click', e => { if (e.target.closest('[data-reset]')) reset(); });

  document.querySelector('.rk-tools').hidden = false;
  render();
})();
