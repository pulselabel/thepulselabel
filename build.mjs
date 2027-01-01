/* ==========================================================================
   Pulse Label — build.mjs
   Générateur du site, sans aucune dépendance à installer.
     node build.mjs            → site public (contenus publiés uniquement)
     node build.mjs --drafts   → inclut les brouillons (aperçus)
   Sur Vercel, les aperçus (branches autres que la production) incluent
   automatiquement les brouillons, marqués « Brouillon » et non indexés.

   Entrées : content/ (attractions, parcs, articles, en JSON, édités depuis
   /admin), pages/ (pages fixes), assets/, site.config.json.
   Sortie : dist/
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { marked } from './lib/marked.esm.js';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(ROOT, 'dist');
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
const DRAFTS = process.argv.includes('--drafts') || (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production');
const SITE = CFG.url.replace(/\/$/, '');
const BUILT = new Date();

/* Le gabarit des cartes est partagé avec le navigateur */
const sandbox = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'assets/js/card.js'), 'utf8'), sandbox);
const { card, esc, xp: fmtXP, monthYear, placeholder } = sandbox.PLCard;

/* ── Lecture et contrôle des contenus ───────────────────────────────────── */
const errors = [];
const warnings = [];
function readCollection(dir) {
  const full = path.join(ROOT, 'content', dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full).filter(f => f.endsWith('.json')).sort().map(f => {
    const slug = f.replace(/\.json$/, '');
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errors.push(`content/${dir}/${f} : nom de fichier invalide (minuscules, chiffres et tirets uniquement).`);
    try { return { ...JSON.parse(fs.readFileSync(path.join(full, f), 'utf8')), slug, _file: `content/${dir}/${f}` }; }
    catch (e) { errors.push(`content/${dir}/${f} : JSON illisible (${e.message}).`); return null; }
  }).filter(Boolean);
}
const parks = readCollection('parcs');
const attractions = readCollection('attractions');
const articles = readCollection('articles');
const parkBySlug = Object.fromEntries(parks.map(p => [p.slug, p]));

const round = (n, step) => Math.round(n / step) * step;
const tierIndex = x => CFG.tiers.findIndex(t => x >= t.min);

for (const a of attractions) {
  if (!a.title) errors.push(`${a._file} : le nom de l’attraction est vide.`);
  if (!parkBySlug[a.park]) errors.push(`${a._file} : parc « ${a.park} » introuvable dans content/parcs.`);
  if (a.type && !CFG.types[a.type]) errors.push(`${a._file} : type « ${a.type} » inconnu.`);
  const s = a.scores = { ...(a.scores || {}) };
  // L'interface de publication peut enregistrer un nombre sous forme de texte : on le convertit
  for (const k of Object.keys(s)) if (typeof s[k] === 'string') s[k] = s[k].trim() === '' ? null : Number(s[k].replace(',', '.'));
  if (typeof a.legacy_score === 'string') a.legacy_score = a.legacy_score.trim() === '' ? null : Number(a.legacy_score.replace(',', '.'));
  const vals = CFG.criteria.map(c => s[c.key]);
  const filled = vals.filter(v => v !== null && v !== undefined && v !== '');
  for (const c of CFG.criteria) {
    const v = s[c.key];
    if (v !== null && v !== undefined && v !== '' && !(typeof v === 'number' && v >= 0 && v <= 20)) errors.push(`${a._file} : ${c.label} doit être un nombre de 0 à 20.`);
  }
  if (filled.length === CFG.criteria.length) {
    a.xp = round(CFG.criteria.reduce((sum, c) => sum + (s[c.key] / 20) * c.max, 0), CFG.xp_round);
    a.provisional = false;
    a.criteriaComplete = true;
  } else if (typeof a.legacy_score === 'number') {
    // Ancienne note sur 20, convertie à l'identique (20 = 10 000 XP) en attendant la notation par critère
    a.xp = round((a.legacy_score / 20) * CFG.xp_max, CFG.xp_round);
    a.provisional = true;
    if (filled.length) warnings.push(`${a._file} : critères incomplets, XP provisoires conservés.`);
  } else {
    a.xp = null;
  }
  // Règle éditoriale : on ne note que ce que l'évaluateur a fait lui-même
  a.untested = a.tested !== true;
  if (a.untested) { a.xp = null; a.provisional = false; a.criteriaComplete = false; }
  else if (!a.evaluated_on) warnings.push(`${a._file} : testée mais sans date de visite.`);
  if (a.published && a.xp == null && !a.untested) warnings.push(`${a._file} : publiée sans note.`);
  a.operation = a.operation || 'en-service';
  if (!CFG.operation[a.operation]) errors.push(`${a._file} : statut d’exploitation « ${a.operation} » inconnu.`);
  a.closed = a.operation === 'fermee-definitivement';
  // Fermée et jamais testée : rien à dire au lecteur, la fiche n'est jamais publiée
  if (a.closed && a.untested && a.published) { a.published = false; warnings.push(`${a._file} : fermée et non testée, fiche non publiée.`); }
  // Notes pas encore publiées (réglage « scores_live » de site.config.json) : aucun score affiché
  if (CFG.scores_live === false) { a.coming = true; a.xp = null; a.provisional = false; a.criteriaComplete = false; }
  a.ti = a.xp == null ? null : tierIndex(a.xp);
  // Fiche sans note ni texte : utile au lecteur, mais trop pauvre pour Google tant que les notes ne sont pas publiées
  a.thin = a.xp == null && !a.verdict && !a.body;
  a.parkObj = parkBySlug[a.park] || { title: a.park, slug: a.park };
}
for (const p of articles) {
  if (!p.title) errors.push(`${p._file} : le titre est vide.`);
  if (!p.date || isNaN(new Date(p.date))) errors.push(`${p._file} : date absente ou invalide.`);
  if (p.category && !CFG.categories[p.category]) errors.push(`${p._file} : rubrique « ${p.category} » inconnue.`);
  if (CFG.categories[p.slug] || p.slug === 'rss') errors.push(`${p._file} : ce nom de fichier est réservé à une rubrique, choisissez-en un autre.`);
}
if (errors.length) {
  console.error('\nLe site n’a pas été construit. À corriger :\n- ' + errors.join('\n- ') + '\n');
  process.exit(1);
}

/* ── Sélection et classement ────────────────────────────────────────────── */
const visible = x => x.published || DRAFTS;
const A = attractions.filter(visible);
for (const a of attractions) {
  if (a.replaced_by && !attractions.some(x => x.slug === a.replaced_by)) errors.push(`${a._file} : « Remplacée par » vise une attraction inconnue (${a.replaced_by}).`);
}
const P = parks.filter(p => p.published !== false);
const N = articles.filter(visible).sort((a, b) => new Date(b.date) - new Date(a.date));

// Rang : par XP décroissants ; à XP égaux, la note Sensations départage ; égalité parfaite = même rang
const sens = a => Number(a.scores?.sensations) || 0;
const ranked = A.filter(a => a.xp != null && !a.closed).sort((a, b) => b.xp - a.xp || sens(b) - sens(a) || a.title.localeCompare(b.title, 'fr'));
ranked.forEach((a, i) => { const p = ranked[i - 1]; a.rank = i > 0 && p.xp === a.xp && sens(p) === sens(a) ? p.rank : i + 1; });
const unrated = A.filter(a => a.xp == null || a.closed).sort((a, b) => (b.closed && b.xp != null) - (a.closed && a.xp != null) || a.title.localeCompare(b.title, 'fr'));
const ORDERED = [...ranked, ...unrated];

const D = { coming: CFG.scores_live === false, operation: CFG.operation, scoreName: CFG.score_name, tiers: CFG.tiers, criteria: CFG.criteria.map(({ key, label }) => ({ key, label })), types: CFG.types, regions: CFG.regions, pageSize: CFG.page_size };
const compact = a => {
  const p = a.parkObj;
  const o = { s: a.slug, n: a.title, p: p.title, ps: p.slug, c: p.city, co: p.country, r: p.region, t: a.type, m: a.model, mf: a.manufacturer, y: a.year || null, xp: a.xp, ti: a.ti, rk: a.rank || null };
  if (a.provisional) o.pv = 1;
  if (a.untested) o.ut = 1;
  if (a.coming) o.cs = 1;
  if (a.operation !== 'en-service') o.op = a.operation;
  if (a.criteriaComplete) o.sc = Object.fromEntries(CFG.criteria.map(c => [c.key, a.scores[c.key]]));
  if (a.evaluated_on) o.ev = a.evaluated_on;
  if (a.photo) o.ph = a.photo;
  if (a.photo_credit) o.pc = a.photo_credit;
  if (!a.published) o.d = 1;
  return o;
};

/* ── Outils de mise en page ─────────────────────────────────────────────── */
marked.setOptions({ gfm: true, breaks: false });
// Typographie française : espace insécable avant : ; ? ! (évite un « : » seul en début de ligne)
const frTypo = h => h.replace(/ ([:;?!»])(?=[\s<]|$)/g, '\u00a0$1').replace(/« /g, '«\u00a0');
// « © » seulement pour un auteur ou une agence, pas pour une illustration IA ou une mention déjà complète
const credit = c => (/^(©|illustration|image|photo|crédit)|\bIA\b/i.test(c) ? esc(c) : `© ${esc(c)}`);
// Les tableaux défilent horizontalement sur mobile au lieu de déborder
/* Tableaux : chaque cellule reçoit le nom de sa colonne (data-label) pour s'afficher en fiches empilées sur mobile */
const labelTables = h => h.replace(/<table>([\s\S]*?)<\/table>/g, (m, inner) => {
  const heads = [...(inner.match(/<thead>[\s\S]*?<\/thead>/) || [''])[0].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(x => x[1].replace(/<[^>]+>/g, '').replace(/"/g, '&quot;'));
  const body = inner.replace(/<tr>([\s\S]*?)<\/tr>/g, (r, cells) => { let i = 0; return `<tr>${cells.replace(/<td([^>]*)>/g, (t, a) => `<td${a} data-label="${heads[i++] || ''}">`)}</tr>`; });
  return `<div class="table-wrap"><table>${body}</table></div>`;
});
// Description Google : 155 caractères au plus, coupée sur un mot
const clip = (t, n = 155) => { if (!t) return ''; t = String(t).replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; const c = t.slice(0, n - 1); return c.slice(0, c.lastIndexOf(' ')).replace(/[,;:.\s]+$/, '') + '…'; };
// Photo fondue dans la bannière du titre (parcs et articles)
const headPhoto = (src, alt, cr) => src ? `<div class="head-photo"><img src="${esc(src)}" alt="${esc(alt || '')}" fetchpriority="high">${cr ? `<span class="head-credit">${credit(cr)}</span>` : ''}</div>` : '';
const md = s => (s ? labelTables(frTypo(marked.parse(String(s)))) : '');
const slugText = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/* Ajoute un identifiant à chaque intertitre et construit le sommaire (si au moins 3 intertitres) */
function withToc(html) {
  const used = new Set(); const items = [];
  const out = html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (m, lvl, inner) => {
    let id = slugText(inner) || 'section'; let n = 2; while (used.has(id)) id = `${slugText(inner)}-${n++}`; used.add(id);
    const text = inner.replace(/<[^>]+>/g, '');
    if (lvl === '2') items.push({ id, text, sub: [] }); else if (items.length) items[items.length - 1].sub.push({ id, text });
    return `<h${lvl} id="${id}">${inner}</h${lvl}>`;
  });
  if (items.length < 3) return { html: out, toc: '' };
  const toc = `<nav class="toc" aria-labelledby="toc-title"><details open><summary id="toc-title">Sommaire</summary><ol>${items.map(i =>
    `<li><a href="#${i.id}">${i.text}</a>${i.sub.length ? `<span class="toc-sub">${i.sub.map(j => `<a href="#${j.id}">${j.text}</a>`).join('')}</span>` : ''}</li>`).join('')}</ol></details></nav>`;
  return { html: out, toc };
}
const dateFR = d => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const isoDate = d => new Date(d).toISOString().slice(0, 10);
const tierOf = a => (a.ti != null ? CFG.tiers[a.ti] : null);
const xpRange = i => {
  const t = CFG.tiers[i];
  const hi = i === 0 ? CFG.xp_max : CFG.tiers[i - 1].min - CFG.xp_round;
  return `${fmtXP(t.min)} – ${fmtXP(hi)} XP`;
};
const json = o => JSON.stringify(o).replace(/</g, '\\u003c');

const NAV = [
  { id: 'accueil', href: '/', t: 'Accueil', d: `Le label et le ${CFG.top_label}` },
  { id: 'classement', href: '/classement', t: 'Classement', d: 'Toutes les attractions, à filtrer et à comparer', quick: true },
  { id: 'articles', href: '/articles', t: CFG.section_name, d: Object.values(CFG.categories).join(', '), quick: true },
  { id: 'parcs', href: '/parcs', t: 'Parcs', d: 'Les parcs et leurs attractions notées' },
  { id: 'methodologie', href: '/methodologie', t: 'Méthode', d: 'Comment nous attribuons les XP', quick: true },
  { id: 'contact', href: '/contact', t: 'Contact', d: 'Une question, une suggestion, une correction' },
];
const LOGO = `<svg viewBox="0 0 216 160" aria-hidden="true" fill="none"><path d="M20 128 C30 128 38 118 50 100 C60 84 68 64 80 44 C90 28 100 18 114 14 C128 10 140 18 152 34 C164 50 170 76 176 104 C180 118 184 128 196 128" stroke="#A855F7" stroke-width="10" stroke-linecap="round"/><line x1="20" y1="148" x2="196" y2="148" stroke="currentColor" stroke-width="7" stroke-linecap="round" opacity=".28"/><circle cx="114" cy="14" r="12" fill="#A855F7"/></svg>`;

function layout({ id = '', title, description = CFG.description, urlPath, css = [], js = [], body, crumbs = [], jsonld = [], noindex = false, ogType = 'website', image }) {
  const cur = x => (x === id ? ' aria-current="page"' : '');
  const fullTitle = id === 'accueil' || title.length > 50 ? title : `${title} — ${CFG.name}`;
  const canonical = SITE + (urlPath === '/' ? '/' : urlPath);
  const og = image ? (image.startsWith('http') ? image : SITE + image) : `${SITE}/assets/img/og-image.png`;
  const crumbLD = crumbs.length ? [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ name: 'Accueil', href: '/' }, ...crumbs].map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, ...(c.href ? { item: SITE + (c.href === '/' ? '/' : c.href) } : {}) })) }] : [];
  const ld = [...crumbLD, ...jsonld];
  return `<!DOCTYPE html>
<html lang="fr" data-site="${esc(CFG.name)}">
<head>
<meta charset="UTF-8">
<script>document.documentElement.classList.add('js')</script>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">\n' : ''}<meta name="theme-color" content="#17141F">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${esc(CFG.name)}">
<meta property="og:locale" content="fr_FR">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(og)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/assets/img/logo.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="alternate" type="application/rss+xml" title="${esc(CFG.name)} — ${esc(CFG.section_name)}" href="/articles/rss.xml">
<link rel="preconnect" href="https://fonts.bunny.net">
<link href="https://fonts.bunny.net/css?family=syne:500,600,700%7Coutfit:300,400,500,600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/css/base.css">
${css.map(c => `<link rel="stylesheet" href="/assets/css/${c}.css">`).join('\n')}
${ld.map(o => `<script type="application/ld+json">${json(o)}</script>`).join('\n')}
</head>
<body>
<header class="pl-header">
  <a class="skip-link" href="#contenu">Aller au contenu</a>
  <div class="pl-wrap pl-header-inner">
    <a class="pl-brand" href="/" aria-label="${esc(CFG.name)}, retour à l’accueil">${LOGO}<span class="pl-brand-name">${esc(CFG.name)}</span></a>
    <nav class="pl-quick" aria-label="Accès rapide">
      ${NAV.filter(n => n.quick).map(n => `<a href="${n.href}"${cur(n.id)}>${n.t}</a>`).join('\n      ')}
    </nav>
    <div class="pl-menu">
      <button class="pl-menu-btn" type="button" aria-expanded="false" aria-controls="pl-menu-panel"><span class="bars" aria-hidden="true"><i></i><i></i><i></i></span> Menu</button>
      <ul class="pl-menu-panel" id="pl-menu-panel">
        ${NAV.map(n => `<li><a href="${n.href}"${cur(n.id)}><span class="t">${n.t}</span><span class="d">${n.d}</span></a></li>`).join('\n        ')}
      </ul>
    </div>
  </div>
</header>
${DRAFTS ? '<div class="preview-bar">Aperçu de travail : les brouillons sont visibles ici, pas sur le site public.</div>\n' : ''}${crumbs.length ? `<nav class="pl-crumbs pl-wrap" aria-label="Fil d’Ariane"><ol><li><a href="/">Accueil</a></li>${crumbs.map(c => c.href ? `<li><a href="${c.href}">${esc(c.name)}</a></li>` : `<li><span aria-current="page">${esc(c.name)}</span></li>`).join('')}</ol></nav>\n` : ''}${body}
<footer class="pl-footer">
  <div class="pl-wrap pl-footer-inner">
    <div>
      <h2>${esc(CFG.name)}</h2>
      <p>${esc(CFG.description)}</p>
      <a class="pl-social" href="${CFG.instagram.url}" target="_blank" rel="noopener" aria-label="${esc(CFG.name)} sur Instagram, ${CFG.instagram.handle} (nouvel onglet)">
        <img src="/assets/img/instagram.png" alt="" width="20" height="20"><span>Instagram <b>${CFG.instagram.handle}</b></span>
      </a>
    </div>
    <div>
      <h2>Explorer</h2>
      <ul>${NAV.filter(n => n.id !== 'contact').map(n => `<li><a href="${n.href}">${n.t}</a></li>`).join('')}<li><a href="/articles/rss.xml">Flux RSS</a></li></ul>
    </div>
    <div>
      <h2>Informations</h2>
      <ul><li><a href="/contact">Contact</a></li><li><a href="/mentions-legales">Mentions légales</a></li><li><a href="/charte">Charte et données personnelles</a></li></ul>
    </div>
  </div>
  <div class="pl-wrap pl-footer-legal">
    <span>© ${BUILT.getFullYear()} ${esc(CFG.name)}. Tous droits réservés.</span>
    <span>Les notes publiées sont des avis : elles ne constituent ni une certification ni une garantie de sécurité.</span>
  </div>
</footer>
<script src="/assets/js/layout.js" defer></script>
${js.map(j => `<script src="/assets/js/${j}.js" defer></script>`).join('\n')}
</body>
</html>
`;
}

/* ── Écriture ───────────────────────────────────────────────────────────── */
const pages = []; // pour le plan du site
function write(urlPath, html, { sitemap = true, lastmod } = {}) {
  const file = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '') + '.html';
  const dest = path.join(OUT, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, html);
  if (sitemap) pages.push({ loc: SITE + (urlPath === '/' ? '/' : urlPath), lastmod });
}
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const item of ['assets', 'admin', 'favicon.ico', 'apple-touch-icon.png']) {
  const src = path.join(ROOT, item);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(OUT, item), { recursive: true });
}

/* ── Éléments partagés ──────────────────────────────────────────────────── */
const tierList = (cls = 'level-list') => `<ul class="${cls}">
${CFG.tiers.map((t, i) => `  <li style="--c:var(${t.var})"><b>${t.name}</b><span class="range">${xpRange(i)}</span><span class="meaning">${esc(t.meaning)}</span></li>`).join('\n')}
</ul>`;
const where = a => [a.parkObj.title, a.parkObj.city && a.parkObj.city !== a.parkObj.title ? a.parkObj.city : '', a.parkObj.country].filter(Boolean).join(', ');
const miniList = list => `<ol class="mini-list">${list.map(a => {
  const t = tierOf(a);
  return `<li><a href="/attractions/${a.slug}"><span class="mini-name">${esc(a.title)}</span><span class="mini-park">${esc(where(a))}</span>${a.xp != null ? `<span class="mini-xp" style="--lv:var(${t.var})">${fmtXP(a.xp)} XP</span>` : `<span class="mini-xp none">${a.coming ? 'Note à venir' : 'À évaluer'}</span>`}</a></li>`;
}).join('')}</ol>`;
const articleCard = p => `<li class="post-card${p.published ? '' : ' draft'}">
  <a href="/articles/${p.slug}">
    ${p.cover ? `<span class="post-img"><img src="${esc(p.cover)}" alt="" loading="lazy" decoding="async"></span>` : `<span class="post-img post-img-none" aria-hidden="true"><span>${esc(CFG.categories[p.category] || CFG.section_name)}</span></span>`}
    <span class="post-meta">${esc(CFG.categories[p.category] || 'Article')} · <time datetime="${isoDate(p.date)}">${dateFR(p.date)}</time>${p.published ? '' : ' · Brouillon'}</span>
    <span class="post-title">${frTypo(esc(p.title))}</span>
    ${p.excerpt ? `<span class="post-excerpt">${esc(p.excerpt)}</span>` : ''}
  </a>
</li>`;

/* ── Accueil ────────────────────────────────────────────────────────────── */
{
  const top = ranked.slice(0, CFG.top_count);
  /* Un « Top Monde » n'a de sens qu'avec plusieurs parcs notés : en dessous du seuil, on parle de premières notes */
  const topParks = new Set(top.map(a => a.park)).size;
  const topReady = topParks >= (CFG.top_min_parks || 1);
  const topTitle = topReady ? `Le ${esc(CFG.top_label)}` : 'Premières attractions notées';
  const topLead = !top.length ? 'Bientôt en ligne.' : topReady ? `Les attractions les mieux notées par ${esc(CFG.name)}.` : `Le ${esc(CFG.top_label)} sera publié quand ${CFG.top_min_parks} parcs auront été notés. En attendant, voici nos premières notes.`;
  /* Carrousel : articles « à la une » d'abord (case cochée dans l'admin), puis les plus récents */
  const carouselPicks = [...N.filter(n => n.featured), ...N.filter(n => !n.featured)].slice(0, 8);
  const topHTML = top.length ? `<ol class="top-list">
${top.map(a => `  <li class="top-item"><a href="/attractions/${a.slug}"><span class="top-rank">${a.rank}</span><span><span class="top-name">${esc(a.title)}</span><span class="top-park">${esc(a.parkObj.title)}, ${esc(a.parkObj.country)}</span></span><span class="top-xp" style="--lv:var(${tierOf(a).var})">${fmtXP(a.xp)} XP</span></a></li>`).join('\n')}
</ol>` : `<div class="coming"><p class="coming-title">${esc(CFG.coming_message || '')}</p><p><a class="btn btn-outline" href="/methodologie">Découvrir le barème</a></p></div>`;
  const body = `<main id="contenu">
  <section class="hero">
    <svg class="hero-track" viewBox="0 0 220 150" aria-hidden="true"><path class="ties" d="M10 140 H210"/><path pathLength="1" d="M10 128 C22 128 32 118 46 100 C58 84 66 64 78 44 C88 28 98 18 112 14 C126 10 138 18 150 34 C162 50 168 76 174 104 C178 118 184 128 210 128"/><path id="pl-lift" class="lift" d="M10 128 C22 128 32 118 46 100 C58 84 66 64 78 44 C88 28 98 18 112 14"/><g class="car"><rect x="-5" y="-7" width="10" height="5" rx="1.4"/><circle cx="-2.6" cy="-1.3" r="1.1"/><circle cx="2.6" cy="-1.3" r="1.1"/><animateMotion begin="2.5s" dur="2.4s" fill="freeze" rotate="auto" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines=".45 0 .25 1"><mpath href="#pl-lift"/></animateMotion></g></svg>
    <div class="wrap hero-inner">
      <p class="hero-kicker">${esc(CFG.name)}, la note des attractions</p>
      <h1 class="hero-title">${esc(CFG.tagline)}</h1>
      <p class="lead">${esc(CFG.name)} note les attractions des parcs à thème du monde entier sur une même échelle de 0 à 10 000 XP : le ${CFG.score_name}. Montagnes russes, dark rides, simulateurs ou spectacles, toutes sont évaluées avec la même grille, pour être comparées d’un parc et d’un continent à l’autre.</p>
      <div class="hero-actions">
        <a class="btn btn-primary" href="/classement">Voir le classement</a>
        <a class="btn btn-outline" href="/methodologie">Comment nous notons</a>
      </div>
    </div>
  </section>

  <section class="wrap brief band-white" aria-label="En bref">
    <div><h2>10 000 XP au maximum</h2><p>Cinq critères notés séparément, dont les points s’additionnent pour donner le ${CFG.score_name}.</p></div>
    <div><h2>Six Tiers</h2><p>De Dead Zone à Legendary, le Tier situe une attraction en un coup d’œil.</p></div>
    <div><h2>Une méthode publiée</h2><p>Critères, barème et règles sont expliqués en détail sur la page Méthode.</p></div>
  </section>

  <section class="top band band-dark" aria-labelledby="top-title">
    <div class="wrap">
      <div class="section-head">
        <div>
          <h2 class="h-sec" id="top-title">${topTitle}</h2>
          <p class="lead">${topLead}</p>
        </div>
        <a class="btn btn-outline" href="/classement">Classement complet</a>
      </div>
      ${topHTML}
      ${top.length ? `<p class="top-note">Sélection établie selon l’avis de ${esc(CFG.name)} à la date de publication.${top.some(a => a.provisional) ? ' Les XP marqués provisoires reprennent l’ancienne note sur 20, en attendant la notation par critère.' : ''}</p>` : ''}
    </div>
  </section>

  ${N.length ? `<section class="wrap latest band band-tint" aria-labelledby="latest-title">
    <div class="section-head">
      <div><h2 class="h-sec" id="latest-title">${esc(CFG.section_name)}</h2><p class="lead">${N.some(n => n.featured) ? 'À la une et derniers articles.' : 'Les derniers articles.'}</p></div>
      <a class="btn btn-outline" href="/articles">Tous les articles</a>
    </div>
    <div class="carousel" data-carousel>
      <ul class="post-grid carousel-track" aria-label="Articles">${carouselPicks.map(articleCard).join('')}</ul>
      <div class="carousel-nav" hidden>
        <button type="button" class="carousel-btn" data-dir="-1" aria-label="Articles précédents"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
        <button type="button" class="carousel-btn" data-dir="1" aria-label="Articles suivants"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>
      </div>
    </div>
  </section>` : ''}

  <section class="wrap levels band" aria-labelledby="levels-title">
    <h2 class="h-sec" id="levels-title">Les six Tiers</h2>
    <p class="lead">Ce que signifie un score, en un coup d’œil.</p>
    ${tierList()}
  </section>
</main>`;
  write('/', layout({
    id: 'accueil', urlPath: '/', title: `${CFG.name} — ${CFG.tagline}`,
    description: `${CFG.name} note les attractions des parcs à thème sur 10 000 XP, selon une méthode publiée. Classement mondial, fiches et articles.`,
    css: ['home', 'content'], js: ['carousel'], body,
    jsonld: [{ '@context': 'https://schema.org', '@type': 'WebSite', url: SITE + '/', name: CFG.name, inLanguage: 'fr-FR', description: CFG.description }],
  }));
}

/* ── Classement ─────────────────────────────────────────────────────────── */
{
  const items = ORDERED.map(compact);
  // Tant que les notes sont publiées, on ne compte que les parcs et pays où au moins une attraction est notée
  const counted = D.coming ? A : ranked;
  const countries = new Set(counted.map(a => a.parkObj.country)).size;
  const parksN = new Set(counted.map(a => a.park)).size;
  const sel = (id, label) => `<div class="field"><label for="${id}">${label}</label><select id="${id}"><option value="all">Tous</option></select></div>`;
  const body = `<main id="contenu">
  <section class="wrap rk-head band-tint">
    <h1 class="h-page">Classement mondial des attractions</h1>
    <p class="lead">Chaque attraction reçoit un ${CFG.score_name}, de 0 à 10 000 XP, établi selon une <a href="/methodologie">méthode publiée</a>. Seules les attractions testées par notre évaluateur sont notées.</p>
    <details class="guide">
      <summary>Comment lire ce classement</summary>
      <dl>
        <div><dt>Rang</dt><dd>Position selon le ${CFG.score_name}. Deux scores égaux partagent le même rang.</dd></div>
        <div><dt>XP</dt><dd>Somme des points obtenus sur cinq critères : Sensations, Immersion, Technicité, Qualité globale et Impact. Le Tier (Legendary, Ultimate…) découle du total.</dd></div>
        <div><dt>Fermée</dt><dd>Une attraction fermée définitivement garde sa fiche et sa note, mais sort du classement.</dd></div>
        <div><dt>Pas encore testée</dt><dd>Attraction que notre évaluateur n’a pas encore faite : elle a sa fiche, mais pas de score.</dd></div>
        ${A.some(a => a.provisional) ? '<div><dt>Provisoire</dt><dd>Ancienne note sur 20 convertie en XP, en attendant la notation critère par critère.</dd></div>' : ''}
        <div><dt>Filtres et tris</dt><dd>Filtrez par type, zone, pays, parc, constructeur ou Tier. Le tri par critère classe les attractions sur ce seul critère ; il ne change pas le rang.</dd></div>
      </dl>
    </details>
    ${D.coming ? `<p class="coming-note">${esc(CFG.coming_message || '')}</p>` : ''}
    <div class="rk-stats">${D.coming ? `<span><b>${A.length}</b> attractions</span>` : `<span><b>${ranked.length}</b> ${ranked.length > 1 ? 'attractions testées et notées' : 'attraction testée et notée'}</span>`}<span><b>${parksN}</b> ${parksN > 1 ? 'parcs' : 'parc'}</span><span><b>${countries}</b> pays</span></div>
  </section>

  <div class="rk-tools" hidden>
    <div class="wrap">
      <div class="rk-tools-row">
        <div class="field search">
          <label for="q">Rechercher</label>
          <input id="q" type="search" placeholder="Attraction, parc, constructeur…" autocomplete="off" enterkeyhint="search">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5.2" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M11 11l3.5 3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        </div>
        <button type="button" class="filters-toggle" id="filters-toggle" aria-expanded="false" aria-controls="filters-panel">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M4.5 8h7M7 12h2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          Filtres<span class="filters-count" id="filters-count"></span>
        </button>
        <div class="filters-panel" id="filters-panel">
          ${sel('f-zone', 'Zone')}
          ${sel('f-country', 'Pays')}
          ${sel('f-park', 'Parc')}
          ${sel('f-maker', 'Constructeur')}
          ${D.coming ? '' : sel('f-tier', 'Tier')}
          ${D.coming ? '' : sel('f-status', 'Statut')}
          ${sel('f-op', 'Exploitation')}
          <div class="field sort">
            <label for="f-sort">Trier par</label>
            <select id="f-sort">
              ${D.coming ? '' : `<option value="xp">${CFG.score_short} (XP)</option>
              ${CFG.criteria.map(c => `<option value="${c.key}">${c.label}</option>`).join('\n              ')}`}
              <option value="recent">Plus récentes</option>
              <option value="name">Nom (A à Z)</option>
            </select>
          </div>
          <div class="chips" id="types" role="group" aria-label="Type d’attraction"></div>
          <button type="button" class="btn btn-primary filters-apply" id="filters-apply">Voir les résultats</button>
        </div>
      </div>
    </div>
  </div>

  <section class="wrap" aria-label="Résultats">
    <div class="rk-summary">
      <span id="summary-count" aria-live="polite">${items.length} attractions</span>
      <button type="button" class="linkish" id="reset" hidden>Retirer les filtres</button>
    </div>
    <ol class="rk-list" id="list">${items.length ? items.map(a => card(a, D)).join('') : '<li class="state"><h2>Le classement arrive bientôt</h2><p>Les premières attractions notées seront publiées ici très prochainement.</p></li>'}</ol>
    <div class="more" id="more" hidden><button type="button" class="btn btn-outline" id="more-btn">Afficher plus</button></div>
  </section>
</main>
<script type="application/json" id="rk-data">${json({ ...D, items })}</script>`;
  write('/classement', layout({
    id: 'classement', urlPath: '/classement', title: 'Classement mondial des attractions',
    description: `Classement mondial des attractions par ${CFG.name} : ${CFG.score_name} en XP, Tiers, filtres par type, zone, pays, parc et constructeur.`,
    css: ['classement'], js: items.length ? ['card', 'classement'] : [], body, crumbs: [{ name: 'Classement' }],
  }));
}

/* ── Fiches attraction ──────────────────────────────────────────────────── */
for (const a of A) {
  const t = tierOf(a);
  const p = a.parkObj;
  const s = a.scores || {};
  const sameParc = A.filter(x => x.park === a.park && x !== a).sort((x, y) => (y.xp ?? -1) - (x.xp ?? -1)).slice(0, 6);
  const similar = a.xp == null ? [] : ranked.filter(x => x !== a && x.type === a.type && x.park !== a.park)
    .sort((x, y) => Math.abs(x.xp - a.xp) - Math.abs(y.xp - a.xp)).slice(0, 4).sort((x, y) => y.xp - x.xp);
  const related = N.filter(n => (n.attractions || []).includes(a.slug));
  const scorePanel = a.xp == null
    ? (a.coming
      ? `<div class="sheet-score none"><div class="lbl">${CFG.score_name}</div><div class="val">Note à venir</div><p>${esc(CFG.coming_message || '')} <a href="/methodologie">Le barème</a></p></div>`
      : a.untested
      ? `<div class="sheet-score none"><div class="lbl">${CFG.score_name}</div><div class="val">Pas encore testée</div><p>Nous ne notons que les attractions que notre évaluateur a faites lui-même. Celle-ci n’a pas encore de score. <a href="/methodologie#processus">Notre règle</a></p></div>`
      : `<div class="sheet-score none"><div class="lbl">${CFG.score_name}</div><div class="val">À évaluer</div><p>Cette attraction a été testée, sa note n’est pas encore publiée.</p></div>`)
    : `<div class="sheet-score" style="--lv:var(${t.var})">
        <div class="lbl">${CFG.score_name}</div>
        <div class="val">${fmtXP(a.xp)}<small> / ${fmtXP(CFG.xp_max)} XP</small></div>
        <div class="tier"><i aria-hidden="true"></i>Tier ${t.name}</div>
        <div class="meter" aria-hidden="true"><span style="width:${(a.xp / CFG.xp_max * 100).toFixed(1)}%"></span></div>
        <p class="facts">${a.closed ? 'Hors classement : attraction fermée' : `Rang <b>${a.rank}</b> sur ${ranked.length} au <a href="/classement">classement</a>`}${a.evaluated_on ? ` · testée en ${monthYear(a.evaluated_on)}` : ''}</p>
        ${a.provisional ? '<p class="prov">XP provisoires : ancienne note sur 20 convertie, en attendant la notation critère par critère.</p>' : ''}
      </div>`;
  const criteriaTable = a.criteriaComplete ? `<section class="sheet-sec" aria-labelledby="t-crit">
      <h2 id="t-crit">Le détail par critère</h2>
      <table class="crit-table">
        <thead><tr><th scope="col">Critère</th><th scope="col">Note</th><th scope="col" class="r">XP</th></tr></thead>
        <tbody>
        ${CFG.criteria.map(c => { const pts = Math.round(s[c.key] / 20 * c.max); return `<tr><th scope="row">${c.label}</th><td><span class="bar" style="--w:${s[c.key] / 20 * 100}%"></span>${String(s[c.key]).replace('.', ',')}/20</td><td class="r">${fmtXP(pts)} <small>/ ${fmtXP(c.max)}</small></td></tr>`; }).join('\n        ')}
        </tbody>
      </table>
      <p class="fine">Le total est arrondi à ${CFG.xp_round} XP. <a href="/methodologie#bareme">Voir le barème</a></p>
    </section>` : '';
  const badges = (a.badges || []).filter(b => CFG.badges[b]);
  const lists = (a.likes?.length || a.dislikes?.length) ? `<section class="sheet-sec pros-cons">
      ${a.likes?.length ? `<div><h2>On a aimé</h2><ul>${a.likes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${a.dislikes?.length ? `<div><h2>On a moins aimé</h2><ul>${a.dislikes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    </section>` : '';
  const spec = (k, v) => v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '';
  const body = `<main id="contenu" class="wrap sheet">
  ${a.published ? '' : '<p class="draft-banner">Brouillon : cette fiche n’est pas publiée. Elle n’apparaît que dans les aperçus.</p>'}
  <header class="sheet-head band-tint">
    <p class="kicker">${esc(CFG.types[a.type] || '')} · <a href="/parcs/${p.slug}">${esc(p.title)}</a>, ${esc(p.country || '')}</p>
    <h1 class="h-page">${esc(a.title)}</h1>
    ${a.operation !== 'en-service' ? `<p class="op-tag op-${a.operation}">${esc(CFG.operation[a.operation])}${a.operation_note ? ` · ${esc(a.operation_note)}` : ''}</p>` : ''}
    ${(() => {
      const next = a.replaced_by && A.find(x => x.slug === a.replaced_by);
      const prev = A.filter(x => x.replaced_by === a.slug);
      const out = [];
      if (next) out.push(`Remplacée par <a href="/attractions/${next.slug}">${esc(next.title)}</a>${next.operation === 'a-venir' && next.operation_note ? ` (${esc(next.operation_note)})` : ''}`);
      else if (a.replaced_by_note) out.push(`Remplacée par ${esc(a.replaced_by_note)}`);
      if (prev.length) out.push(`Remplace ${prev.map(x => `<a href="/attractions/${x.slug}">${esc(x.title)}</a>`).join(', ')}`);
      return out.length ? `<p class="lineage">${out.join(' · ')}</p>` : '';
    })()}
    ${a.verdict ? `<p class="lead">${esc(a.verdict)}</p>` : ''}
  </header>
  <div class="sheet-grid">
    <div class="sheet-main">
      ${a.photo ? `<figure class="sheet-photo"><img src="${esc(a.photo)}" alt="${esc(a.title)}, ${esc(p.title)}">${a.photo_credit ? `<figcaption>${credit(a.photo_credit)}</figcaption>` : ''}</figure>` : ''}
      ${criteriaTable}
      ${lists}
      ${a.body ? `<section class="sheet-sec prose">${md(a.body)}</section>` : ''}
      ${a.disclosure ? `<p class="disclosure">${esc(a.disclosure)}</p>` : ''}
    </div>
    <aside class="sheet-side">
      ${scorePanel}
      ${badges.length ? `<ul class="badges-list">${badges.map(b => `<li><b>${CFG.badges[b].label}</b><span>${esc(CFG.badges[b].desc)}</span></li>`).join('')}</ul>` : ''}
      <dl class="sheet-specs">
        ${spec('Parc', `<a href="/parcs/${p.slug}">${esc(p.title)}</a>`)}
        ${spec('Lieu', esc([p.city, p.country].filter(Boolean).join(', ')))}
        ${spec('Type', esc(CFG.types[a.type] || ''))}
        ${spec('Modèle', esc(a.model || ''))}
        ${spec('Constructeur', esc(a.manufacturer || ''))}
        ${spec('Ouverture', a.year ? String(a.year) : '')}
      </dl>
      <p class="fine">Une erreur sur cette fiche ? <a href="/contact?sujet=correction">Signalez-la</a>.</p>
    </aside>
  </div>
  ${similar.length ? `<section class="sheet-sec wide"><h2>À comparer</h2><p class="sub">${similar.every(x => Math.abs(x.xp - a.xp) <= 1500) ? 'Des' : 'Les autres'} ${esc((CFG.types[a.type] || 'attractions').toLowerCase())}s ${similar.every(x => Math.abs(x.xp - a.xp) <= 1500) ? 'au score proche' : 'notés'}, dans d’autres parcs.</p>${miniList(similar)}</section>` : ''}
  ${sameParc.length ? `<section class="sheet-sec wide"><h2>Dans le même parc</h2>${miniList(sameParc)}</section>` : ''}
  ${related.length ? `<section class="sheet-sec wide"><h2>Articles liés</h2><ul class="post-grid">${related.map(articleCard).join('')}</ul></section>` : ''}
</main>`;
  const desc = clip(a.verdict) || `${a.title} (${p.title}, ${p.country}) : ${a.xp != null ? `${CFG.score_name} de ${fmtXP(a.xp)} XP, Tier ${t.name}` : 'fiche'}, selon ${CFG.name}. Type, modèle, constructeur et détail de la note.`;
  write(`/attractions/${a.slug}`, layout({
    id: 'classement', urlPath: `/attractions/${a.slug}`, title: (a.title.length + p.title.length) > 46 ? a.title : `${a.title} (${p.title})`, description: desc, image: a.photo || undefined,
    css: ['sheet', 'content'], body, noindex: !a.published || a.thin, image: a.photo || undefined, ogType: 'article',
    crumbs: [{ name: 'Classement', href: '/classement' }, { name: a.title }],
    jsonld: [{ '@context': 'https://schema.org', '@type': 'TouristAttraction', name: a.title, url: `${SITE}/attractions/${a.slug}`, containedInPlace: { '@type': 'AmusementPark', name: p.title, address: { '@type': 'PostalAddress', addressLocality: p.city, addressCountry: p.country } } }],
  }), { sitemap: a.published && !a.thin, lastmod: a.evaluated_on });
}

/* ── Parcs ──────────────────────────────────────────────────────────────── */
{
  const withCount = P.map(p => ({ ...p, list: A.filter(a => a.park === p.slug) })).filter(p => p.list.length || p.body || N.some(n => (n.parks || []).includes(p.slug)));  // un parc a une fiche s'il a des attractions, une présentation ou des articles
  const parkCard = p => `<li><a href="/parcs/${p.slug}"><span class="park-name">${esc(p.title)}</span><span class="park-where">${esc([p.city, p.country].filter(Boolean).join(', '))}</span><span class="park-count">${(() => { const n = p.list.filter(a => a.xp != null && !D.coming).length; return n ? `${n} attraction${n > 1 ? 's' : ''} notée${n > 1 ? 's' : ''}` : 'Notes à venir'; })()}</span></a></li>`;
  const byRegion = Object.keys(CFG.regions).map(r => [r, withCount.filter(p => p.region === r).sort((a, b) => a.title.localeCompare(b.title, 'fr'))]).filter(([, l]) => l.length);
  const body = `<main id="contenu" class="wrap listing">
  <header class="listing-head band-tint"><h1 class="h-page">Les parcs</h1><p class="lead">Les parcs suivis par ${esc(CFG.name)}, classés par zone géographique, avec le nombre d’attractions déjà notées.</p></header>
  ${byRegion.map(([r, list]) => `<section class="park-region"><h2>${CFG.regions[r]}</h2><ul class="park-grid">${list.map(parkCard).join('')}</ul></section>`).join('\n  ')}
</main>`;
  write('/parcs', layout({ id: 'parcs', urlPath: '/parcs', title: 'Les parcs', description: `Les parcs d’attractions et parcs à thème évalués par ${CFG.name}, par zone géographique, avec leurs attractions notées en XP.`, css: ['content'], body, crumbs: [{ name: 'Parcs' }] }));

  for (const p of withCount) {
    const list = p.list.sort((x, y) => (y.xp ?? -1) - (x.xp ?? -1));
    const related = N.filter(n => (n.parks || []).includes(p.slug));
    // Les autres parcs du même resort (champ « Resort » dans l'admin), s'ils ont une fiche
    const siblings = p.resort ? withCount.filter(o => o.resort === p.resort && o.slug !== p.slug).sort((a, b) => a.title.localeCompare(b.title, 'fr')) : [];
    const body = `<main id="contenu" class="wrap listing">
  <header class="listing-head band-tint${p.photo ? ' has-photo' : ''}">
    ${headPhoto(p.photo, p.photo_alt, p.photo_credit)}
    <p class="kicker">${esc(CFG.regions[p.region] || '')}</p>
    <h1 class="h-page">${esc(p.title)}</h1>
    <p class="lead">${esc([p.city, p.country].filter(Boolean).join(', '))}${p.website ? ` · <a href="${esc(p.website)}" rel="noopener" target="_blank">site officiel</a>` : ''}</p>
  </header>
  ${p.body ? `<div class="prose">${md(p.body)}</div>` : ''}
  ${list.length ? `<section class="sheet-sec wide"><h2>${list.some(a => a.xp != null) && !D.coming ? 'Attractions notées' : 'Attractions'}</h2>${miniList(list)}</section>` : `<p class="lead" style="margin-top:32px">Les attractions de ce parc n’ont pas encore été testées par ${esc(CFG.name)}.</p>`}
  ${related.length ? `<section class="sheet-sec wide"><h2>Articles</h2><ul class="post-grid">${related.map(articleCard).join('')}</ul></section>` : ''}
  ${siblings.length ? `<section class="sheet-sec wide"><h2>Les autres parcs ${esc(p.resort)}</h2><ul class="park-grid">${siblings.map(parkCard).join('')}</ul></section>` : ''}
</main>`;
    write(`/parcs/${p.slug}`, layout({ id: 'parcs', urlPath: `/parcs/${p.slug}`, title: `${p.title} : attractions notées`, description: `${p.title} (${[p.city, p.country].filter(Boolean).join(', ')}) : les attractions du parc et leur ${CFG.score_name} en XP, selon ${CFG.name}.`, css: ['content'], body, image: p.photo || undefined, crumbs: [{ name: 'Parcs', href: '/parcs' }, { name: p.title }], noindex: !p.body && !list.some(a => a.published && !a.thin) }), { sitemap: !!p.body || list.some(a => a.published && !a.thin) });
  }
}

/* ── L'Univers des Parcs (articles) ─────────────────────────────────────── */
{
  const catHref = k => `/articles/${k}`;
  const chips = cur => `<nav class="chips cat-chips" aria-label="Rubriques"><a class="chip" href="/articles"${cur ? '' : ' aria-current="page"'}>Toutes</a>${Object.entries(CFG.categories).map(([k, v]) => `<a class="chip" href="${catHref(k)}"${cur === k ? ' aria-current="page"' : ''}>${esc(v)}</a>`).join('')}</nav>`;
  const list = items => items.length ? `<ul class="post-grid">${items.map(articleCard).join('')}</ul>` : '<p class="empty">Les premiers articles de cette rubrique arrivent bientôt.</p>';
  const S_NAME = CFG.section_name;

  write('/articles', layout({ id: 'articles', urlPath: '/articles', title: S_NAME, description: `${S_NAME} : ${CFG.section_intro}`, css: ['content'], crumbs: [{ name: S_NAME }],
    body: `<main id="contenu" class="wrap listing">
  <header class="listing-head band-tint"><h1 class="h-page">${esc(S_NAME)}</h1><p class="lead">${esc(CFG.section_intro)}</p></header>
  ${chips(null)}
  ${list(N)}
</main>` }));

  for (const [k, v] of Object.entries(CFG.categories)) {
    const items = N.filter(n => n.category === k);
    write(catHref(k), layout({ id: 'articles', urlPath: catHref(k), title: `${v} — ${S_NAME}`, description: CFG.category_intro?.[k] || `${v} : les articles de ${CFG.name}.`, css: ['content'],
      crumbs: [{ name: S_NAME, href: '/articles' }, { name: v }], noindex: !items.some(n => n.published),
      body: `<main id="contenu" class="wrap listing">
  <header class="listing-head band-tint"><p class="kicker"><a href="/articles">${esc(S_NAME)}</a></p><h1 class="h-page">${esc(v)}</h1>${CFG.category_intro?.[k] ? `<p class="lead">${esc(CFG.category_intro[k])}</p>` : ''}</header>
  ${chips(k)}
  ${list(items)}
</main>` }), { sitemap: items.some(n => n.published) });
  }

  /* Après chaque article : 3 articles de la même rubrique (les plus récents), complétés par d'autres rubriques si besoin */
  const nextReads = p => {
    const others = N.filter(n => n.slug !== p.slug);
    const same = others.filter(n => n.category === p.category).slice(0, 3);
    const more = others.filter(n => n.category !== p.category).slice(0, 3 - same.length);
    const picks = [...same, ...more];
    if (!picks.length) return '';
    const cat = CFG.categories[p.category];
    const title = same.length && cat ? `Dans la même rubrique : ${esc(cat)}` : 'À lire aussi';
    const all = cat ? `<a class="more-link" href="${catHref(p.category)}">Tous les articles ${esc(cat)}</a>` : '';
    return `<section class="next-reads wide" aria-labelledby="next-reads-t"><div class="next-head"><h2 id="next-reads-t">${frTypo(title)}</h2>${all}</div><ul class="post-grid">${picks.map(articleCard).join('')}</ul><p class="next-all"><a href="/articles">Tous les articles de L’Univers des Parcs</a></p></section>`;
  };

  for (const p of N) {
    const linked = (p.attractions || []).map(s => A.find(a => a.slug === s)).filter(Boolean);
    const cat = CFG.categories[p.category];
    const toc = withToc(md(p.body));
    const body = `<main id="contenu" class="wrap article">
  ${p.published ? '' : '<p class="draft-banner">Brouillon : cet article n’est pas publié. Il n’apparaît que dans les aperçus.</p>'}
  <header class="article-head band-tint${p.cover ? ' has-photo' : ''}">
    ${headPhoto(p.cover, p.cover_alt, p.cover_credit)}
    <p class="kicker">${cat ? `<a href="${catHref(p.category)}">${esc(cat)}</a>` : `<a href="/articles">${esc(S_NAME)}</a>`} · <time datetime="${isoDate(p.date)}">${dateFR(p.date)}</time>${p.updated && isoDate(p.updated) !== isoDate(p.date) ? ` · mis à jour le <time datetime="${isoDate(p.updated)}">${dateFR(p.updated)}</time>` : ''}</p>
    <h1 class="h-page">${frTypo(esc(p.title))}</h1>
    ${p.excerpt ? `<p class="lead">${frTypo(esc(p.excerpt))}</p>` : ''}
  </header>
  ${toc.toc}
  <div class="prose">${toc.html}</div>
  ${linked.length ? `<section class="sheet-sec"><h2>Les attractions de cet article</h2>${miniList(linked)}</section>` : ''}
  ${nextReads(p)}
</main>`;
    write(`/articles/${p.slug}`, layout({
      id: 'articles', urlPath: `/articles/${p.slug}`, title: p.title, description: p.excerpt || p.title, css: ['content', 'sheet'], body, ogType: 'article', image: p.cover || undefined,
      noindex: !p.published, crumbs: [{ name: S_NAME, href: '/articles' }, ...(cat ? [{ name: cat, href: catHref(p.category) }] : []), { name: p.title }],
      jsonld: [{ '@context': 'https://schema.org', '@type': 'Article', headline: p.title, articleSection: cat || S_NAME, datePublished: isoDate(p.date), dateModified: isoDate(p.updated || p.date), author: { '@type': 'Person', name: 'ElyKeuch' }, publisher: { '@type': 'Organization', name: CFG.name }, ...(p.cover ? { image: p.cover.startsWith('http') ? p.cover : SITE + p.cover } : {}) }],
    }), { sitemap: p.published, lastmod: isoDate(p.updated || p.date) });
  }

  // Flux RSS (articles publiés uniquement)
  const pub = N.filter(p => p.published).slice(0, 30);
  fs.mkdirSync(path.join(OUT, 'articles'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'articles/rss.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${esc(CFG.name)} — ${esc(CFG.section_name)}</title><link>${SITE}/articles</link><description>${esc(CFG.description)}</description><language>fr-FR</language>
${pub.map(p => `<item><title>${esc(p.title)}</title><link>${SITE}/articles/${p.slug}</link><guid>${SITE}/articles/${p.slug}</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate><description>${esc(p.excerpt || '')}</description></item>`).join('\n')}
</channel></rss>
`);
}

/* ── Pages fixes (pages/*.html) ─────────────────────────────────────────── */
// Noms remplacés partout : {{site}}, {{score}}, {{grid}}, {{email}}, {{domain}}, {{instagram}}, {{instagram_url}}
const brand = s => s
  .replaceAll('{{site}}', CFG.name).replaceAll('{{score}}', CFG.score_name).replaceAll('{{grid}}', CFG.grid_name)
  .replaceAll('{{email}}', CFG.contact).replaceAll('{{domain}}', new URL(SITE).hostname)
  .replaceAll('{{instagram_url}}', CFG.instagram.url).replaceAll('{{instagram}}', CFG.instagram.handle);
const criteriaTable = `<div class="table-wrap"><table class="m-table">
<thead><tr><th scope="col">Critère</th><th scope="col">Ce que nous regardons</th><th scope="col" class="w">Points</th></tr></thead>
<tbody>
${CFG.criteria.map(c => `<tr><td>${c.label}</td><td>${esc(c.desc)}</td><td class="w">${fmtXP(c.max)}<small> XP</small></td></tr>`).join('\n')}
<tr class="total"><td>Total</td><td></td><td class="w">${fmtXP(CFG.xp_max)}<small> XP</small></td></tr>
</tbody></table></div>`;
const badgesHTML = `<div class="badges">${Object.values(CFG.badges).map(b => `<article class="badge"><h3>${b.label}</h3><p>${esc(b.desc)}</p></article>`).join('')}</div>`;
for (const f of fs.readdirSync(path.join(ROOT, 'pages')).filter(f => f.endsWith('.html'))) {
  const raw = brand(fs.readFileSync(path.join(ROOT, 'pages', f), 'utf8'));
  const m = raw.match(/^<!--(\{[\s\S]*?\})-->\n?/);
  if (!m) { console.error(`pages/${f} : en-tête JSON manquant.`); process.exit(1); }
  const meta = JSON.parse(m[1]);
  const body = raw.slice(m[0].length)
    .replaceAll('{{criteria_table}}', criteriaTable)
    .replaceAll('{{tiers_list}}', tierList())
    .replaceAll('{{badges}}', badgesHTML)
    .replaceAll('{{xp_round}}', String(CFG.xp_round));
  const urlPath = '/' + meta.path;
  write(urlPath, layout({ id: meta.id, urlPath, title: meta.title, description: meta.description || CFG.description, css: meta.css, js: meta.js, body, crumbs: meta.crumb ? [{ name: meta.crumb }] : [], noindex: meta.path === '404' }), { sitemap: meta.path !== '404' });
}

/* ── Plan du site et robots.txt ─────────────────────────────────────────── */
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(p => `  <url><loc>${p.loc}</loc>${p.lastmod && !isNaN(new Date(p.lastmod)) ? `<lastmod>${isoDate(p.lastmod)}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`);
fs.writeFileSync(path.join(OUT, 'robots.txt'), DRAFTS
  ? 'User-agent: *\nDisallow: /\n'
  : `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${SITE}/sitemap.xml\n`);

console.log(`Site construit dans dist/ : ${pages.length} pages indexables, ${A.length} attractions (${ranked.length} notées), ${N.length} articles${DRAFTS ? ', brouillons inclus' : ''}.`);
if (warnings.length) console.log('À vérifier :\n- ' + warnings.join('\n- '));
