/* Carrousel d'articles : défilement natif (doigt, trackpad), flèches au clavier et à la souris */
(() => {
  for (const root of document.querySelectorAll('[data-carousel]')) {
    const track = root.querySelector('.carousel-track');
    const nav = root.querySelector('.carousel-nav');
    const [prev, next] = nav.querySelectorAll('button');
    const step = () => { const li = track.querySelector('li'); return li ? li.getBoundingClientRect().width + parseFloat(getComputedStyle(track).columnGap || 24) : track.clientWidth; };
    const update = () => {
      const max = track.scrollWidth - track.clientWidth;
      nav.hidden = max <= 4;
      prev.disabled = track.scrollLeft <= 4;
      next.disabled = track.scrollLeft >= max - 4;
    };
    nav.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      track.scrollBy({ left: step() * Number(b.dataset.dir), behavior: reduce ? 'auto' : 'smooth' });
    });
    track.addEventListener('scroll', update, { passive: true });
    addEventListener('resize', update);
    update();
  }
})();
