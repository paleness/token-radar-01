// Token Radar dashboard (model radar-2). Static: reads window.RADAR from ../data.js, no network.
// Hash routes (also used for the entry screenshots):
//   #p=<slug>   open that protocol's detail panel
//   #cat=<name> filter the board to one category   #chain=<name> filter by chain   #tier=<tier> filter by tier
'use strict';
const R = window.RADAR;
const $ = (sel, el) => (el || document).querySelector(sel);
const fmt$ = (n) => n === null || n === undefined ? '—' : n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : '$' + Math.round(n).toLocaleString('en-US');
const fmtPct = (n) => n === null || n === undefined ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%';
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TIER_LABEL = { 'watchlist': 'Watchlist', 'early-near': 'Early · near floor', 'early-emerging': 'Early · emerging' };

const state = { q: '', cat: '', chain: '', tier: '', sort: 'implied', open: null };
const cats = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();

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
  return `<tr data-slug="${esc(r.slug)}" tabindex="0" aria-label="Details for ${esc(r.name)}">
    <td class="num">${r.rank}</td><td><strong>${esc(r.name)}</strong><span class="sub">${esc(r.slug)}</span></td>
    <td><span class="tag tier-${r.tier}">${TIER_LABEL[r.tier]}</span></td>
    <td>${esc(r.category || '—')}</td><td class="chains">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ' +' + (r.chains.length - 3) : ''}</td>
    <td class="num">${fmt$(r.tvl_usd)}</td><td class="num ${chg}">${fmtPct(r.change_7d)}</td>
    <td class="num"><strong>${fmt$(r.implied_value_usd)}</strong></td>
    <td class="num">${r.peer_multiple.toFixed(2)}× <span class="sub">(${r.peer_count} peers)</span></td>
    <td class="num"><span class="score">${r.score}</span></td></tr>`;
}

function detailHtml(r) {
  const base = r.tvl_usd * r.peer_multiple;
  const steps = r.farm_steps.map((s, i) => `<li><span class="step-n">${i + 1}</span><span>${esc(s)}</span></li>`).join('');
  return `<div class="drawer-head"><div><h2>${esc(r.name)}</h2><p class="sub">${esc(r.slug)} · ${esc(r.category || 'Uncategorised')} · Rank #${r.rank} · ${TIER_LABEL[r.tier]}</p></div>
    <button id="close-drawer" aria-label="Close details">×</button></div>
    <div class="kv">
      <div><span>TVL</span><strong>${fmt$(r.tvl_usd)}</strong></div>
      <div><span>Implied value</span><strong>${fmt$(r.implied_value_usd)}</strong></div>
      <div><span>7d TVL change</span><strong>${fmtPct(r.change_7d)}</strong></div>
      <div><span>Radar score</span><strong>${r.score} / 100</strong></div>
      <div><span>Chains (${r.chains.length})</span><strong>${esc(r.chains.join(', ') || '—')}</strong></div>
      <div><span>Tracked since</span><strong>${esc(r.listed_at || 'unknown')} (${r.age_days === null ? 'age unknown' : r.age_days + ' days'})</strong></div>
    </div>
    <h3>How the model values ${esc(r.name)}</h3>
    <table class="breakdown">
      <tr><td>TVL (snapshot)</td><td class="num">${fmt$(r.tvl_usd)}</td></tr>
      <tr><td>× Peer multiple — median mcap/TVL of ${r.peer_count} launched ${esc(r.category || '')} peers, shrunk to the global median</td><td class="num">${r.peer_multiple.toFixed(4)}×</td></tr>
      <tr><td>= Comparable base</td><td class="num">${fmt$(Math.round(base))}</td></tr>
      <tr><td>× Momentum (7d change, clamped −60%…+120%, weight 0.5)</td><td class="num">${r.growth_multiplier.toFixed(4)}×</td></tr>
      <tr><td>× Readiness (age × chain breadth × comp confidence)</td><td class="num">${r.maturity_multiplier.toFixed(4)}×</td></tr>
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
    const open = () => { state.open = tr.dataset.slug; renderDrawer(); };
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  });
}

function renderDrawer() {
  const d = $('#drawer');
  const r = R.rows.find((x) => x.slug === state.open);
  if (!r) { d.classList.remove('open'); d.innerHTML = ''; return; }
  d.innerHTML = detailHtml(r);
  d.classList.add('open');
  $('#close-drawer').addEventListener('click', () => { state.open = null; renderDrawer(); });
}

function peerTable() {
  return R.peer_stats.slice(0, 14).map((s) =>
    `<tr><td>${esc(s.category)}</td><td class="num">${s.peer_count}</td><td class="num">${s.median_multiple.toFixed(3)}×</td><td class="num"><strong>${s.applied_multiple.toFixed(3)}×</strong></td></tr>`).join('');
}

function topBars() {
  const top = [...R.rows].sort((a, b) => b.implied_value_usd - a.implied_value_usd).slice(0, 8);
  const max = top[0].implied_value_usd;
  return top.map((r) => `<div class="bar-row" data-slug="${esc(r.slug)}"><span class="bar-name">${esc(r.name)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(3, Math.round(r.implied_value_usd / max * 100))}%"></span></span><span class="bar-val">${fmt$(r.implied_value_usd)}</span></div>`).join('');
}

function main() {
  const el = $('#board');
  const wl = R.rows.filter((r) => r.tier === 'watchlist').length;
  el.innerHTML = `
  <header>
    <div class="brand"><span class="radar-dot"></span><div><h1>Token Launch Radar</h1>
    <p>Pre-token protocols ranked by implied launch value — model <strong>${esc(R.model_version)}</strong> · Snapshot ${esc(R.as_of)} · ${esc(R.source)}</p></div></div>
    <div class="stats">
      <div><strong>${R.board_size}</strong><span>ranked rows</span></div>
      <div><strong>${wl}</strong><span>watchlist covered</span></div>
      <div><strong>${R.early_size}</strong><span>early finds</span></div>
      <div><strong>${fmt$(R.floor_usd)}</strong><span>watchlist floor</span></div>
    </div>
  </header>

  <section class="panel" id="model">
    <h2>The value model — comparable launches, not a flat TVL multiple</h2>
    <p class="formula">implied = TVL × <b>peer multiple</b> × <b>momentum</b> × <b>readiness</b></p>
    <div class="model-grid">
      <div><h3>1 · Peer multiple (the anchor)</h3><p>For each category, take every launched protocol in this same snapshot and compute the median of <em>market cap ÷ TVL</em>. Shrink it toward the global median (${R.global_peer_median.toFixed(3)}×) with a pseudo-count of 8 — <em>(n × category median + 8 × global) ÷ (n + 8)</em> — and clamp to 0.03×–1.5×, so one thin or mis-categorised peer can never dominate a category. A category with no launched peers uses the global median. This replaces a flat 0.25× for everyone: a lending protocol is valued like lending tokens actually trade, a DEX like DEX tokens.</p></div>
      <div><h3>2 · Momentum</h3><p>The protocol's own 7-day TVL change, clamped to −60%…+120%, at weight 0.5: multiplier = 1 + (change ÷ 100) × 0.5. Growth is evidence, not a verdict — it can move a value by at most ±30–60%, never create one.</p></div>
      <div><h3>3 · Readiness</h3><p>Age (0.6–1.0 over 3 years; unknown age counts as 1 year) × chain breadth (1 + 0.05 per extra chain, up to 5) × comp confidence (0.85–1.0 by peer count). Older, wider-distributed protocols with real comparables are closer to a credible launch.</p></div>
    </div>
    <details open><summary>Peer multiples by category (from this snapshot)</summary>
      <table class="peers"><thead><tr><th>Category</th><th>Launched peers</th><th>Median mcap/TVL</th><th>Applied multiple</th></tr></thead><tbody>${peerTable()}</tbody></table>
      <p class="note">Every number above is computed from the snapshot itself at run time — open a protocol's detail view to see its full breakdown. Implied value is this entry's claim about what a launch would be worth if the protocol's record stayed as it is; it is not a prediction that a token will be issued.</p>
    </details>
  </section>

  <section class="panel">
    <h2>Top of the board</h2>
    <div class="bars">${topBars()}</div>
  </section>

  <section class="panel" id="board-panel">
    <div class="controls">
      <input id="q" type="search" placeholder="Search name, slug, category…" aria-label="Search">
      <select id="f-cat" aria-label="Filter by category"><option value="">All categories</option>${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
      <select id="f-chain" aria-label="Filter by chain"><option value="">All chains</option>${chains.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
      <select id="f-tier" aria-label="Filter by tier"><option value="">All tiers</option><option value="watchlist">Watchlist</option><option value="early-near">Early · near floor</option><option value="early-emerging">Early · emerging</option></select>
      <select id="f-sort" aria-label="Sort by"><option value="implied">Sort: implied value</option><option value="score">Sort: radar score</option><option value="tvl">Sort: TVL</option><option value="growth">Sort: 7d change</option><option value="age">Sort: age</option></select>
      <span id="count" role="status"></span>
    </div>
    <div class="table-wrap"><table class="board">
      <thead><tr><th>#</th><th>Protocol</th><th>Tier</th><th>Category</th><th>Chains</th><th>TVL</th><th>7d</th><th>Implied value</th><th>Peer mult.</th><th>Score</th></tr></thead>
      <tbody id="rows"></tbody>
    </table></div>
    <p class="note">Tiers: <strong>Watchlist</strong> = the snapshot's own pre-token list at or above the ${fmt$(R.floor_usd)} floor (all covered). <strong>Early</strong> = pre-token protocols below the floor, found by the same model — the radar's reason to exist. Click any row for its model breakdown and farm plan. Radar score (0–100) blends log TVL (55%), momentum (25%) and readiness (20%) for scanning; ranking is by implied value.</p>
  </section>

  <section class="panel">
    <h2>Live tokens — the comparables (not ranked)</h2>
    <p class="note">These protocols already trade; the board shows the market's own values for them and never mixes them into the ranking. They are the peer evidence behind the multiples above.</p>
    <div class="table-wrap"><table class="board"><thead><tr><th>Protocol</th><th>Category</th><th>TVL</th><th>Market cap</th><th>mcap/TVL</th><th>7d</th></tr></thead>
    <tbody>${R.live.map((r) => `<tr><td><strong>${esc(r.name)}</strong></td><td>${esc(r.category || '—')}</td><td class="num">${fmt$(r.tvl_usd)}</td><td class="num">${fmt$(r.mcap_usd)}</td><td class="num">${r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + '×' : '—'}</td><td class="num">${fmtPct(r.change_7d)}</td></tr>`).join('')}</tbody></table></div>
  </section>
  <footer><p>Built by program from the sealed DefiLlama snapshot — deterministic, no network, no hand-picked names. “Records no token” is DefiLlama's record, not proof a protocol has none.</p></footer>
  <aside id="drawer" aria-live="polite"></aside>`;

  $('#q').addEventListener('input', (e) => { state.q = e.target.value.trim().toLowerCase(); render(); });
  $('#f-cat').addEventListener('change', (e) => { state.cat = e.target.value; render(); });
  $('#f-chain').addEventListener('change', (e) => { state.chain = e.target.value; render(); });
  $('#f-tier').addEventListener('change', (e) => { state.tier = e.target.value; render(); });
  $('#f-sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });
  document.querySelectorAll('.bar-row').forEach((b) => b.addEventListener('click', () => { state.open = b.dataset.slug; renderDrawer(); }));

  // Hash routes: detail view / filtered view (also the screenshot routes).
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (hash.get('cat')) { state.cat = hash.get('cat'); $('#f-cat').value = state.cat; }
  if (hash.get('chain')) { state.chain = hash.get('chain'); $('#f-chain').value = state.chain; }
  if (hash.get('tier')) { state.tier = hash.get('tier'); $('#f-tier').value = state.tier; }
  render();
  if (hash.get('p')) { state.open = hash.get('p'); renderDrawer(); }
  if (hash.get('go') === 'board') { document.body.classList.add('only-board'); window.scrollTo(0, 0); }
  el.setAttribute('aria-busy', 'false');
}
document.addEventListener('DOMContentLoaded', main);
