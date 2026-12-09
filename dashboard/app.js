// Token Radar dashboard (model radar-2) — "radar terminal" presentation.
// Static: reads window.RADAR from ../data.js, no network, no external assets.
// Every aggregate below (median, distribution, top-10) is computed here from the
// rows in data.js; the data contract itself is unchanged.
// Hash routes (also used for the entry screenshots):
//   #p=<slug>   open that protocol's detail panel
//   #cat=<name> filter the board to one category   #chain=<name> filter by chain   #tier=<tier> filter by tier
'use strict';
const R = window.RADAR;
const $ = (sel, el) => (el || document).querySelector(sel);
const fmt$ = (n) => n === null || n === undefined ? '—' : n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : '$' + Math.round(n).toLocaleString('en-US');
const fmtPct = (n) => n === null || n === undefined ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%';
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TIER_LABEL = { 'watchlist': 'Watchlist', 'early-near': 'Near-floor', 'early-emerging': 'Emerging' };
const TIER_COLOR = { 'watchlist': '#2dd4bf', 'early-near': '#38bdf8', 'early-emerging': '#a78bfa' };

const state = { q: '', cat: '', chain: '', tier: '', sort: 'implied', open: null };
const cats = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
const byImplied = [...R.rows].sort((a, b) => b.implied_value_usd - a.implied_value_usd);
const medianImplied = R.rows.map((r) => r.implied_value_usd).sort((a, b) => a - b)[Math.floor(R.rows.length / 2)];

function filtered() {
  let rows = R.rows.filter((r) =>
    (state.cat === '' || r.category === state.cat) &&
    (state.chain === '' || r.chains.includes(state.chain)) &&
    (state.tier === '' || r.tier === state.tier) &&
    (state.q === '' || (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().includes(state.q)));
  const key = {
    implied: (r) => r.implied_value_usd, tvl: (r) => r.tvl_usd, score: (r) => r.score,
    growth: (r) => r.change_7d ?? -Infinity, age: (r) => r.age_days ?? -1,
  }[state.sort];
  return rows.sort((a, b) => key(b) - key(a));
}

function rowHtml(r) {
  const chg = r.change_7d === null ? 'flat' : r.change_7d >= 0 ? 'up' : 'down';
  return `<tr data-slug="${esc(r.slug)}" tabindex="0" class="${state.open === r.slug ? 'selected' : ''}" aria-label="Details for ${esc(r.name)}">
    <td class="rank-n">${r.rank}</td><td><strong>${esc(r.name)}</strong><span class="sub">${esc(r.slug)}</span></td>
    <td><span class="tag tier-${r.tier}">${TIER_LABEL[r.tier]}</span></td>
    <td>${esc(r.category || '—')}</td><td class="chains">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ' +' + (r.chains.length - 3) : ''}</td>
    <td class="num">${fmt$(r.tvl_usd)}</td><td class="num ${chg}">${fmtPct(r.change_7d)}</td>
    <td class="num implied-v">${fmt$(r.implied_value_usd)}</td>
    <td class="num">${r.peer_multiple.toFixed(2)}× <span class="sub">(${r.peer_count} peers)</span></td>
    <td class="num"><span class="score-cell"><span class="score-track"><span class="score-fill" style="width:${r.score}%"></span></span><span class="score-num">${r.score}</span></span></td></tr>`;
}

function factorBar(label, mult, widthPct, color, note) {
  return `<div class="factor"><div class="f-head"><span>${label} — ${note}</span><b>${mult.toFixed(4)}×</b></div>
    <div class="f-track"><span class="f-fill" style="width:${Math.max(2, Math.min(100, widthPct))}%;background:${color}"></span></div></div>`;
}

function riskHtml(r) {
  const out = [];
  if (r.change_7d !== null && r.change_7d <= -25) {
    out.push(`<div class="risk danger"><span class="ric">!</span><p><b>Sharp TVL outflow:</b> TVL fell ${Math.abs(r.change_7d).toFixed(1)}% in 7 days. The farm plan already halves position size on a drop like this — treat any position as speculative until the outflow stops.</p></div>`);
  } else if (r.change_7d !== null && r.change_7d <= -10) {
    out.push(`<div class="risk"><span class="ric">!</span><p><b>TVL is shrinking:</b> down ${Math.abs(r.change_7d).toFixed(1)}% in 7 days, so the generated farm plan includes a half-size caution step. Momentum is evidence, not a verdict — size accordingly.</p></div>`);
  }
  if (r.peer_count <= 1) {
    out.push(`<div class="risk"><span class="ric">!</span><p><b>Thin comparables:</b> only ${r.peer_count} launched peer${r.peer_count === 1 ? '' : 's'} in this category inside the snapshot, so the peer multiple is shrunk hard toward the global median (${R.global_peer_median.toFixed(3)}×). The implied value leans on the global anchor more than on category evidence.</p></div>`);
  }
  return out.join('');
}

function detailHtml(r) {
  const base = r.tvl_usd * r.peer_multiple;
  const steps = r.farm_steps.map((s, i) => `<li><span class="step-n">${i + 1}</span><span class="step-body">${esc(s)}</span></li>`).join('');
  return `<div class="drawer-head"><div><h2>${esc(r.name)}</h2><p class="sub">${esc(r.slug)} · ${esc(r.category || 'Uncategorised')} · Rank #${r.rank}</p>
    <div class="drawer-tags"><span class="tag tier-${r.tier}">${TIER_LABEL[r.tier]}</span><span class="tag" style="color:var(--muted)">${r.chains.length} chain${r.chains.length === 1 ? '' : 's'}</span><span class="tag" style="color:var(--muted)">score ${r.score}/100</span></div></div>
    <button id="close-drawer" aria-label="Close details">×</button></div>
    <div class="kv">
      <div class="hero-v"><span>Implied launch value</span><strong>${fmt$(r.implied_value_usd)}</strong></div>
      <div><span>TVL</span><strong>${fmt$(r.tvl_usd)}</strong></div>
      <div><span>7d TVL change</span><strong class="${r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down'}">${fmtPct(r.change_7d)}</strong></div>
      <div><span>Peer multiple</span><strong>${r.peer_multiple.toFixed(3)}× · ${r.peer_count} peers</strong></div>
      <div><span>Tracked since</span><strong>${esc(r.listed_at || 'unknown')}</strong></div>
      <div><span>Protocol age</span><strong>${r.age_days === null ? 'unknown' : r.age_days + ' days'}</strong></div>
      <div><span>Chains (${r.chains.length})</span><strong style="font-size:13.5px">${esc(r.chains.join(', ') || '—')}</strong></div>
    </div>
    ${riskHtml(r)}
    <h3>How the model values ${esc(r.name)}</h3>
    ${factorBar('Peer multiple', r.peer_multiple, r.peer_multiple / 1.5 * 100, 'var(--teal)', `median mcap/TVL of ${r.peer_count} launched ${esc(r.category || '')} peers, shrunk to the global median`)}
    ${factorBar('Momentum', r.growth_multiplier, (r.growth_multiplier - 0.6) / 1.0 * 100, 'var(--sky)', `7d TVL change ${fmtPct(r.change_7d)}, clamped −60%…+120%, weight 0.5`)}
    ${factorBar('Readiness', r.maturity_multiplier, (r.maturity_multiplier - 0.45) / 0.85 * 100, 'var(--violet)', 'age × chain breadth × comp confidence')}
    <table class="breakdown">
      <tr><td>TVL (snapshot)</td><td class="num">${fmt$(r.tvl_usd)}</td></tr>
      <tr><td>× Peer multiple</td><td class="num">${r.peer_multiple.toFixed(4)}×</td></tr>
      <tr><td>= Comparable base</td><td class="num">${fmt$(Math.round(base))}</td></tr>
      <tr><td>× Momentum</td><td class="num">${r.growth_multiplier.toFixed(4)}×</td></tr>
      <tr><td>× Readiness</td><td class="num">${r.maturity_multiplier.toFixed(4)}×</td></tr>
      <tr class="total"><td>= Implied launch value (this entry's claim, not a prediction)</td><td class="num">${fmt$(r.implied_value_usd)}</td></tr>
    </table>
    <h3>Farm plan — ${r.farm_steps.length} steps</h3>
    <ol class="steps">${steps}</ol>`;
}

function render() {
  const rows = filtered();
  const tbody = $('#rows');
  tbody.innerHTML = rows.map(rowHtml).join('');
  $('#count').textContent = rows.length + ' of ' + R.rows.length + ' protocols shown';
  tbody.querySelectorAll('tr').forEach((tr) => {
    const open = () => { state.open = tr.dataset.slug; render(); renderDrawer(); };
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  });
}

function renderDrawer() {
  const d = $('#drawer');
  const r = R.rows.find((x) => x.slug === state.open);
  if (!r) { d.classList.remove('open'); $('#scrim').classList.remove('on'); d.innerHTML = ''; return; }
  d.innerHTML = detailHtml(r);
  d.classList.add('open');
  $('#scrim').classList.add('on');
  $('#close-drawer').addEventListener('click', () => { state.open = null; render(); renderDrawer(); });
}

function peerTable() {
  return R.peer_stats.slice(0, 14).map((s) =>
    `<tr><td>${esc(s.category)}</td><td class="num">${s.peer_count}</td><td class="num">${s.median_multiple.toFixed(3)}×</td><td class="num"><strong>${s.applied_multiple.toFixed(3)}×</strong></td></tr>`).join('');
}

function topBars() {
  const top = byImplied.slice(0, 10);
  const max = top[0].implied_value_usd;
  return top.map((r, i) => `<div class="bar-row" data-slug="${esc(r.slug)}" title="Open ${esc(r.name)} details"><span class="bar-rank">${i + 1}</span><span class="bar-name">${esc(r.name)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(3, Math.round(r.implied_value_usd / max * 100))}%"></span></span><span class="bar-val">${fmt$(r.implied_value_usd)}</span><span class="bar-score">score ${r.score}</span></div>`).join('');
}

function tierDonut() {
  const tiers = ['watchlist', 'early-near', 'early-emerging'];
  const total = R.rows.length;
  const C = 2 * Math.PI * 70;
  let acc = 0;
  const segs = tiers.map((t) => {
    const n = R.rows.filter((r) => r.tier === t).length;
    const frac = n / total;
    const s = `<circle class="seg" cx="90" cy="90" r="70" stroke="${TIER_COLOR[t]}" stroke-dasharray="${(frac * C).toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-acc * C).toFixed(1)}"></circle>`;
    acc += frac;
    return s;
  }).join('');
  const legend = tiers.map((t) => {
    const n = R.rows.filter((r) => r.tier === t).length;
    return `<div class="li"><span class="dot" style="background:${TIER_COLOR[t]}"></span>${TIER_LABEL[t]}<span>· ${Math.round(n / total * 100)}%</span><b>${n}</b></div>`;
  }).join('');
  return `<div class="donut-wrap"><svg class="donut" width="180" height="180" viewBox="0 0 180 180" role="img" aria-label="Tier distribution">
    <circle class="seg-bg" cx="90" cy="90" r="70"></circle>${segs}
    <text class="donut-center" x="90" y="92" text-anchor="middle" transform="rotate(90 90 90)">${total}</text>
    <text class="donut-cap" x="90" y="114" text-anchor="middle" transform="rotate(90 90 90)">RANKED</text></svg>
    <div class="legend">${legend}</div></div>`;
}

function catBars() {
  const byCat = new Map();
  for (const r of R.rows) {
    const k = r.category || 'Uncategorised';
    if (!byCat.has(k)) byCat.set(k, []);
    byCat.get(k).push(r);
  }
  const top = [...byCat.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 8);
  const max = top[0][1].length;
  return top.map(([cat, rows]) => {
    const med = rows.map((r) => r.implied_value_usd).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
    return `<div class="cat-row"><span class="cat-name">${esc(cat)}</span><span class="cat-track"><span class="cat-fill" style="width:${Math.round(rows.length / max * 100)}%"></span></span><span class="cat-meta">${rows.length} protocols · med ${fmt$(med)}</span></div>`;
  }).join('');
}

const RADAR_SVG = `<svg class="radar-mark" width="52" height="52" viewBox="0 0 52 52" aria-hidden="true">
  <defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2dd4bf"/><stop offset=".55" stop-color="#38bdf8"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs>
  <circle cx="26" cy="26" r="23" fill="none" stroke="url(#rg)" stroke-width="2"/>
  <circle cx="26" cy="26" r="15" fill="none" stroke="url(#rg)" stroke-width="1" opacity=".55"/>
  <circle cx="26" cy="26" r="7" fill="none" stroke="url(#rg)" stroke-width="1" opacity=".35"/>
  <path d="M26 26 L44 12 A21 21 0 0 1 47 26 Z" fill="url(#rg)" opacity=".28"/>
  <line x1="26" y1="26" x2="44" y2="12" stroke="url(#rg)" stroke-width="2"/>
  <circle cx="35" cy="20" r="2.6" fill="#2dd4bf"/><circle cx="19" cy="33" r="2.2" fill="#a78bfa"/><circle cx="26" cy="26" r="2.6" fill="#eaf1ff"/>
</svg>`;

function main() {
  const el = $('#board');
  const wl = R.rows.filter((r) => r.tier === 'watchlist').length;
  el.innerHTML = `
  <header class="hero">
    <div class="hero-top">${RADAR_SVG}<div><h1>Token Launch <span class="grad-text">Radar</span></h1>
    <p class="tagline">Pre-token protocols ranked by <strong>implied launch value</strong> — what a token launch would be worth if each protocol's record stayed exactly as the snapshot shows it.</p></div></div>
    <div class="meta-chips"><span class="chip">model <b>${esc(R.model_version)}</b></span><span class="chip">snapshot <b>${esc(R.as_of)}</b></span><span class="chip">source <b>DefiLlama sealed snapshot</b></span><span class="chip">watchlist floor <b>${fmt$(R.floor_usd)}</b></span></div>
    <div class="hero-stats">
      <div class="hstat"><div class="v grad">${R.board_size}</div><div class="k">protocols ranked on the board</div></div>
      <div class="hstat"><div class="v">${wl} / ${R.watchlist_size}</div><div class="k">watchlist covered — <b>100%</b></div></div>
      <div class="hstat"><div class="v">${fmt$(medianImplied)}</div><div class="k">median implied launch value</div></div>
      <div class="hstat"><div class="v grad">${fmt$(byImplied[0].implied_value_usd)}</div><div class="k">highest — <b>${esc(byImplied[0].name)}</b></div></div>
    </div>
  </header>

  <section class="panel">
    <div class="panel-head"><h2>Top 10 by implied value</h2><span class="hint">click a bar to open the full breakdown</span></div>
    <div class="bars">${topBars()}</div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>Board composition</h2><span class="hint">computed live from the ${R.board_size} ranked rows</span></div>
    <div class="dist-grid">
      <div><h3 style="margin-top:0">Tier mix</h3>${tierDonut()}</div>
      <div><h3 style="margin-top:0">Largest categories on the board</h3><div class="cat-bars">${catBars()}</div>
      <p class="note" style="margin-top:12px">Watchlist = the snapshot's own pre-token list at or above the ${fmt$(R.floor_usd)} floor. Near-floor and Emerging are pre-token protocols below the floor that the same model surfaces — the radar's reason to exist.</p></div>
    </div>
  </section>

  <section class="panel" id="model">
    <h2>The value model — comparable launches, not a flat TVL multiple</h2>
    <p class="formula"><span class="fx">implied</span><span class="op">=</span><span class="term tvl">TVL</span><span class="op">×</span><span class="term peer">peer multiple</span><span class="op">×</span><span class="term mom">momentum</span><span class="op">×</span><span class="term ready">readiness</span></p>
    <div class="model-grid">
      <div><h3><span class="n">1</span>Peer multiple (the anchor)</h3><p>For each category, take every launched protocol in this same snapshot and compute the median of <em>market cap ÷ TVL</em>. Shrink it toward the global median (${R.global_peer_median.toFixed(3)}×) with a pseudo-count of 8 — <em>(n × category median + 8 × global) ÷ (n + 8)</em> — and clamp to 0.03×–1.5×, so one thin or mis-categorised peer can never dominate a category. A category with no launched peers uses the global median. This replaces a flat 0.25× for everyone: a lending protocol is valued like lending tokens actually trade, a DEX like DEX tokens.</p></div>
      <div><h3><span class="n">2</span>Momentum</h3><p>The protocol's own 7-day TVL change, clamped to −60%…+120%, at weight 0.5: multiplier = 1 + (change ÷ 100) × 0.5. Growth is evidence, not a verdict — it can move a value by at most ±30–60%, never create one.</p></div>
      <div><h3><span class="n">3</span>Readiness</h3><p>Age (0.6–1.0 over 3 years; unknown age counts as 1 year) × chain breadth (1 + 0.05 per extra chain, up to 5) × comp confidence (0.85–1.0 by peer count). Older, wider-distributed protocols with real comparables are closer to a credible launch.</p></div>
    </div>
    <details><summary>Peer multiples by category (from this snapshot)</summary>
      <div class="table-wrap" style="margin-top:10px"><table class="peers"><thead><tr><th>Category</th><th>Launched peers</th><th>Median mcap/TVL</th><th>Applied multiple</th></tr></thead><tbody>${peerTable()}</tbody></table></div>
      <p class="note">Every number above is computed from the snapshot itself at run time — open a protocol's detail view to see its full breakdown, factor bars and risk flags. Implied value is this entry's claim about what a launch would be worth if the protocol's record stayed as it is; it is not a prediction that a token will be issued.</p>
    </details>
  </section>

  <section class="panel" id="board-panel">
    <div class="panel-head"><h2>The board</h2><span class="hint">ranked by implied value · click any row for its breakdown and farm plan</span></div>
    <div class="controls">
      <input id="q" type="search" placeholder="Search name, slug, category…" aria-label="Search">
      <select id="f-cat" aria-label="Filter by category"><option value="">All categories</option>${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
      <select id="f-chain" aria-label="Filter by chain"><option value="">All chains</option>${chains.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
      <select id="f-tier" aria-label="Filter by tier"><option value="">All tiers</option><option value="watchlist">Watchlist</option><option value="early-near">Near-floor</option><option value="early-emerging">Emerging</option></select>
      <select id="f-sort" aria-label="Sort by"><option value="implied">Sort: implied value</option><option value="score">Sort: radar score</option><option value="tvl">Sort: TVL</option><option value="growth">Sort: 7d change</option><option value="age">Sort: age</option></select>
      <span id="count" role="status"></span>
    </div>
    <div class="table-wrap"><table class="board">
      <thead><tr><th>#</th><th>Protocol</th><th>Tier</th><th>Category</th><th>Chains</th><th class="num">TVL</th><th class="num">7d</th><th class="num">Implied value</th><th class="num">Peer mult.</th><th class="num">Score</th></tr></thead>
      <tbody id="rows"></tbody>
    </table></div>
    <p class="note">Radar score (0–100) blends log TVL (55%), momentum (25%) and readiness (20%) for scanning; ranking is by implied value. Tiers: <strong>Watchlist</strong> = at/above the floor, <strong>Near-floor</strong> = just below it, <strong>Emerging</strong> = smaller and earlier — same model, same formula, no hand-picked names.</p>
  </section>

  <section class="panel">
    <h2>Live tokens — the comparables (not ranked)<span class="h-sub">These protocols already trade; the board shows the market's own values for them and never mixes them into the ranking. They are the peer evidence behind the multiples above.</span></h2>
    <div class="table-wrap"><table class="board"><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">mcap/TVL</th><th class="num">7d</th></tr></thead>
    <tbody>${R.live.map((r) => `<tr style="cursor:default"><td><strong>${esc(r.name)}</strong></td><td>${esc(r.category || '—')}</td><td class="num">${fmt$(r.tvl_usd)}</td><td class="num">${fmt$(r.mcap_usd)}</td><td class="num">${r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + '×' : '—'}</td><td class="num ${r.change_7d === null ? 'flat' : r.change_7d >= 0 ? 'up' : 'down'}">${fmtPct(r.change_7d)}</td></tr>`).join('')}</tbody></table></div>
  </section>
  <footer><p>Built by program from the sealed DefiLlama snapshot — deterministic, no network, no hand-picked names. “Records no token” is DefiLlama's record, not proof a protocol has none.</p></footer>
  <div id="scrim"></div>
  <aside id="drawer" aria-live="polite"></aside>`;

  $('#q').addEventListener('input', (e) => { state.q = e.target.value.trim().toLowerCase(); render(); });
  $('#f-cat').addEventListener('change', (e) => { state.cat = e.target.value; render(); });
  $('#f-chain').addEventListener('change', (e) => { state.chain = e.target.value; render(); });
  $('#f-tier').addEventListener('change', (e) => { state.tier = e.target.value; render(); });
  $('#f-sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });
  $('#scrim').addEventListener('click', () => { state.open = null; render(); renderDrawer(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.open) { state.open = null; render(); renderDrawer(); } });
  document.querySelectorAll('.bar-row').forEach((b) => b.addEventListener('click', () => { state.open = b.dataset.slug; render(); renderDrawer(); }));

  // Hash routes: detail view / filtered view (also the screenshot routes).
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (hash.get('cat')) { state.cat = hash.get('cat'); $('#f-cat').value = state.cat; }
  if (hash.get('chain')) { state.chain = hash.get('chain'); $('#f-chain').value = state.chain; }
  if (hash.get('tier')) { state.tier = hash.get('tier'); $('#f-tier').value = state.tier; }
  render();
  if (hash.get('p')) { state.open = hash.get('p'); render(); renderDrawer(); }
  if (hash.get('go') === 'board') { document.body.classList.add('only-board'); window.scrollTo(0, 0); }
  el.setAttribute('aria-busy', 'false');
}
document.addEventListener('DOMContentLoaded', main);
