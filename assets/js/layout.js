/* ==========================================================================
   Pulse Label — layout.js
   L'en-tête, le fil d'Ariane et le pied de page sont écrits dans chaque page
   par build.mjs. Ce fichier n'ajoute que les comportements :
   menu déroulant, bouton « retour en haut », préchargement des pages.
   ========================================================================== */
(function () {
  /* ── Menu ── */
  const btn = document.querySelector('.pl-menu-btn');
  const panel = document.querySelector('.pl-menu-panel');
  if (btn && panel) {
    const setOpen = open => { btn.setAttribute('aria-expanded', String(open)); panel.classList.toggle('open', open); };
    btn.addEventListener('click', e => { e.stopPropagation(); setOpen(btn.getAttribute('aria-expanded') !== 'true'); });
    document.addEventListener('click', e => { if (!e.target.closest('.pl-menu')) setOpen(false); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && panel.classList.contains('open')) { setOpen(false); btn.focus(); }
    });
    addEventListener('pagehide', () => setOpen(false));
  }

  /* ── Bouton « retour en haut », visible après deux écrans de défilement ── */
  function backToTop() {
    if (document.documentElement.scrollHeight < innerHeight * 3) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pl-top'; b.setAttribute('aria-label', 'Revenir en haut de la page');
    b.innerHTML = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 14V4M4.5 8.5L9 4l4.5 4.5" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    document.body.appendChild(b);
    let ticking = false;
    addEventListener('scroll', () => {
      if (ticking) return; ticking = true;
      requestAnimationFrame(() => { b.classList.toggle('show', scrollY > innerHeight * 2); ticking = false; });
    }, { passive: true });
    b.addEventListener('click', () => {
      scrollTo({ top: 0 });
      document.querySelector('.pl-brand')?.focus({ preventScroll: true });
    });
  }

  /* ── Préchargement : la page visée se prépare dès le survol (navigateurs Chromium) ── */
  function prefetch() {
    if (location.protocol === 'file:' || !HTMLScriptElement.supports || !HTMLScriptElement.supports('speculationrules')) return;
    const s = document.createElement('script');
    s.type = 'speculationrules';
    s.textContent = JSON.stringify({ prerender: [{ where: { and: [{ href_matches: '/*' }, { not: { href_matches: '/admin/*' } }, { not: { selector_matches: '[target=_blank]' } }] }, eagerness: 'moderate' }] });
    document.head.appendChild(s);
  }

  /* ── Wagon de la courbe d'accueil : posé au sommet si les animations sont réduites ── */
  function stillWagon() {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    document.querySelectorAll('.hero-track .car').forEach(g => {
      g.querySelector('animateMotion')?.remove();
      g.setAttribute('transform', 'translate(112 14)');
    });
  }

  const ready = () => { stillWagon(); backToTop(); prefetch(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
