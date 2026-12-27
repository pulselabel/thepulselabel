/* ==========================================================================
   Pulse Label — card.js
   Gabarit d'une carte du classement. Utilisé deux fois :
     - par build.mjs, pour écrire le classement dans la page (référencement,
       affichage immédiat, fonctionne sans JavaScript) ;
     - par classement.js, pour réafficher la liste quand on filtre.
   Un seul gabarit = les deux affichages restent identiques.
   ========================================================================== */
(function (g) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const xp = n => (n == null ? '–' : Number(n).toLocaleString('fr-FR').replace(/ | /g, ' '));
  const monthYear = d => {
    if (!d) return '';
    const t = new Date(d + (String(d).length <= 7 ? '-01' : ''));
    return isNaN(t) ? d : t.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  };

  /* Image de remplacement quand il n'y a pas encore de photo */
  function placeholder(label) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2A1F3D"/><stop offset="1" stop-color="#5B2E96"/></linearGradient></defs><rect width="300" height="200" fill="url(#g)"/><path d="M70 128 C84 128 94 118 106 100 C116 84 122 66 132 50 C140 38 148 32 158 31 C168 30 176 38 184 52 C194 68 198 92 204 114 C207 123 212 128 230 128" stroke="#C9A2FF" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".85"/><line x1="70" y1="140" x2="230" y2="140" stroke="#C9A2FF" stroke-width="1.5" opacity=".3"/><text x="150" y="170" font-family="Arial, sans-serif" font-size="12" fill="#E9DDFF" text-anchor="middle" opacity=".8">${esc(label)}</text></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  /* a : une attraction (format compact, voir build.mjs > compact()) ; D : dictionnaires du site */
  function card(a, D) {
    const tier = a.ti != null ? D.tiers[a.ti] : null;
    const type = D.types[a.t] || a.t;
    const where = [a.p, a.c && a.c !== a.p ? a.c : '', a.co].filter(Boolean).join(', ');
    const spec = (k, v) => `<div><dt>${k}</dt><dd>${v ? esc(v) : '–'}</dd></div>`;
    const bars = a.sc ? `<ul class="bars" aria-label="Détail par critère">${D.criteria.map(c =>
      `<li><span>${esc(c.label)}</span><i style="--w:${Math.round((a.sc[c.key] / 20) * 100)}%"></i></li>`).join('')}</ul>` : '';
    const img = a.ph || placeholder(type + ', photo à venir');
    const score = a.xp == null
      ? `<div class="score none"><div class="lbl">${esc(D.scoreName)}</div><div class="val">${a.cs ? 'Note à venir' : a.ut ? 'Pas encore testée' : 'À évaluer'}</div></div>`
      : `<div class="score" style="--lv:var(${tier.var})">
          <div class="lbl">${esc(D.scoreName)}</div>
          <div class="val">${xp(a.xp)}<small> XP</small></div>
          <div class="sub"><i aria-hidden="true"></i>Tier ${esc(tier.name)}${a.pv ? ' · <em>provisoire</em>' : ''}</div>
          ${a.ev ? `<div class="date">Testée en ${esc(monthYear(a.ev))}</div>` : ''}
          ${bars}
        </div>`;
    return `
      <li class="card${a.rk && a.rk <= 3 ? ' podium' : ''}${a.d ? ' draft' : ''}" data-s="${esc(a.s)}">
        <div class="rank"${a.rk ? ` aria-label="Rang ${a.rk}"` : ''}>${a.cs ? '' : `<b>${a.rk || '–'}</b><span>rang</span>`}</div>
        <div class="photo">
          <img src="${esc(img)}" alt="" loading="lazy" decoding="async" width="300" height="200">
          ${a.pc ? `<small>${/^(©|illustration|image|photo|crédit)|\bIA\b/i.test(a.pc) ? esc(a.pc) : `© ${esc(a.pc)}`}</small>` : ''}
        </div>
        <div class="info">
          <h2><a href="/attractions/${esc(a.s)}">${esc(a.n)}</a></h2>
          <p class="where">${esc(where)}</p>
          <dl class="specs">
            ${spec('Type', type)}
            ${spec('Modèle', a.m)}
            ${spec('Année', a.y)}
            ${spec('Constructeur', a.mf)}
          </dl>
          ${a.op ? `<p class="op-tag op-${a.op}">${esc(D.operation[a.op])}</p>` : ''}
          ${a.d ? '<p class="draft-tag">Brouillon, visible uniquement en aperçu</p>' : ''}
        </div>
        ${score}
      </li>`;
  }

  g.PLCard = { card, esc, xp, monthYear, placeholder };
})(typeof window !== 'undefined' ? window : globalThis);
