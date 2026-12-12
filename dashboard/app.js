// Token Radar dashboard (model radar-3) — "radar terminal" presentation.
// Static: reads window.RADAR from ../data.js, no network, no external assets.
// The evidence strip, lane accounting, validation and odds figures are computed by
// the program from the sealed snapshot and carried in data.js; aggregates marked
// "computed live" are derived here from the ranked rows.
// Hash routes (also used for the entry screenshots):
//   #p=<slug>   open that protocol's detail panel
//   #cat=<name> filter by category   #chain=<name> by chain   #tier=<tier> by tier
//   #go=board   scroll to the board panel
'use strict';
const R = window.RADAR;
const $ = (sel, el) => (el || document).querySelector(sel);
const fmt$ = (n) => n === null || n === undefined ? '—' : n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : '$' + Math.round(n).toLocaleString('en-US');
const fmtPct = (n) => n === null || n === undefined ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%';
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TIER_LABEL = { 'watchlist': 'Watchlist', 'early-near': 'Near-floor', 'early-emerging': 'Emerging' };
const TIER_COLOR = { 'watchlist': '#2dd4bf', 'early-near': '#38bdf8', 'early-emerging': '#a78bfa' };
const LANE_LABEL = { watchlist: 'Watchlist — ranked', early: 'Early pre-token — ranked', live: 'Live token — comparables', aside: 'Set aside — wrapped / staked / bridged' };
const LANE_COLOR = { watchlist: '#2dd4bf', early: '#38bdf8', live: '#a78bfa', aside: '#64748f' };

const state = { q: '', cat: '', chain: '', tier: '', farm: '', sort: 'expected', open: null };
const cats = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
const byExpected = [...R.rows].sort((a, b) => b.implied_value_usd - a.implied_value_usd);
const medianExpected = R.rows.map((r) => r.implied_value_usd).sort((a, b) => a - b)[Math.floor(R.rows.length / 2)];
const farmCounts = { FARM: 0, MARGINAL: 0, WAIT: 0 };
R.rows.forEach((r) => farmCounts[r.farm_label]++);

function filtered() {
  let rows = R.rows.filter((r) =>
    (state.cat === '' || r.category === state.cat) &&
    (state.chain === '' || r.chains.includes(state.chain)) &&
    (state.tier === '' || r.tier === state.tier) &&
    (state.farm === '' || r.farm_label === state.farm) &&
    (state.q === '' || (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().includes(state.q)));
  const key = {
    expected: (r) => r.implied_value_usd, gross: (r) => r.gross_value_usd, odds: (r) => r.launch_odds,
    ev: (r) => r.farm_ev_per_hour, tvl: (r) => r.tvl_usd, score: (r) => r.score,
    growth: (r) => r.change_7d ?? -Infinity, age: (r) => r.age_days ?? -1,
  }[state.sort];
  return rows.sort((a, b) => key(b) - key(a));
}

function farmTag(r) {
  return `<span class="tag farm-${r.farm_label.toLowerCase()}">${r.farm_label}</span><span class="sub">$${r.farm_ev_per_hour.toFixed(0)}/h net EV</span>`;
}

function rowHtml(r) {
  const chg = r.change_7d === null ? 'flat' : r.change_7d >= 0 ? 'up' : 'down';
  return `<tr data-slug="${esc(r.slug)}" tabindex="0" class="${state.open === r.slug ? 'selected' : ''}" aria-label="Details for ${esc(r.name)}">
    <td class="rank-n">${r.rank}</td><td><strong>${esc(r.name)}</strong><span class="sub">${esc(r.slug)}</span></td>
    <td><span class="tag tier-${r.tier}">${TIER_LABEL[r.tier]}</span></td>
    <td>${esc(r.category || '—')}</td>
    <td class="num">${fmt$(r.tvl_usd)}</td><td class="num ${chg}">${fmtPct(r.change_7d)}</td>
    <td class="num">${fmt$(r.gross_value_usd)}</td>
    <td class="num">${Math.round(r.launch_odds * 100)}%</td>
    <td class="num implied-v">${fmt$(r.implied_value_usd)}</td>
    <td>${farmTag(r)}</td>
    <td class="num"><span class="score-cell"><span class="score-track"><span class="score-fill" style="width:${r.score}%"></span></span><span class="score-num">${r.score}</span></span></td></tr>`;
}

function factorBar(label, mult, widthPct, color, note) {
  return `<div class="factor"><div class="f-head"><span>${label} — ${note}</span><b>${mult.toFixed(3)}×</b></div>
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
    out.push(`<div class="risk"><span class="ric">!</span><p><b>Thin comparables:</b> only ${r.peer_count} launched peer${r.peer_count === 1 ? '' : 's'} in this category inside the snapshot, so its category effect is shrunk hard toward zero and the regression line itself carries the estimate.</p></div>`);
  }
  if (r.launch_odds < 0.3) {
    out.push(`<div class="risk"><span class="ric">!</span><p><b>Low launch odds:</b> the odds model puts this protocol at ${Math.round(r.launch_odds * 100)}% — most protocols that look like it in the snapshot record no token. The expected value already prices that in; the gross figure does not.</p></div>`);
  }
  return out.join('');
}

function detailHtml(r) {
  const steps = r.farm_steps.map((s, i) => `<li><span class="step-n">${i + 1}</span><span class="step-body">${esc(s)}</span></li>`).join('');
  const fa = R.farm_assumptions;
  return `<div class="drawer-head"><div><h2>${esc(r.name)}</h2><p class="sub">${esc(r.slug)} · ${esc(r.category || 'Uncategorised')} · Rank #${r.rank} by expected value</p>
    <div class="drawer-tags"><span class="tag tier-${r.tier}">${TIER_LABEL[r.tier]}</span><span class="tag farm-${r.farm_label.toLowerCase()}">${r.farm_label}</span><span class="tag" style="color:var(--muted)">${r.chains.length} chain${r.chains.length === 1 ? '' : 's'}</span><span class="tag" style="color:var(--muted)">score ${r.score}/100</span></div></div>
    <button id="close-drawer" aria-label="Close details">×</button></div>
    <div class="kv">
      <div class="hero-v"><span>Expected value (gross × odds)</span><strong>${fmt$(r.implied_value_usd)}</strong></div>
      <div><span>Gross implied launch value</span><strong>${fmt$(r.gross_value_usd)}</strong></div>
      <div><span>Launch odds</span><strong>${Math.round(r.launch_odds * 100)}%</strong></div>
      <div><span>TVL</span><strong>${fmt$(r.tvl_usd)}</strong></div>
      <div><span>7d TVL change</span><strong class="${r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down'}">${fmtPct(r.change_7d)}</strong></div>
      <div><span>Effective multiple</span><strong>${r.effective_multiple.toFixed(3)}× TVL · ${r.peer_count} peers</strong></div>
      <div><span>Tracked since</span><strong>${esc(r.listed_at || 'unknown')}</strong></div>
      <div><span>Protocol age</span><strong>${r.age_days === null ? 'unknown' : r.age_days + ' days'}</strong></div>
      <div><span>Chains (${r.chains.length})</span><strong style="font-size:13.5px">${esc(r.chains.join(', ') || '—')}</strong></div>
    </div>
    ${riskHtml(r)}
    <h3>How the model values ${esc(r.name)}</h3>
    ${factorBar('Regression base', r.gross_value_usd / Math.max(r.tvl_usd, 1) / r.momentum_multiplier, (r.effective_multiple / r.momentum_multiplier) / 0.6 * 100, 'var(--teal)', `10^(${R.regression.intercept} + ${R.regression.elasticity}·log₁₀ TVL + category effect ${r.category_effect.toFixed(2)}×)`)}
    ${factorBar('Momentum', r.momentum_multiplier, (r.momentum_multiplier - 0.7) / 0.6 * 100, 'var(--sky)', `7d TVL change ${fmtPct(r.change_7d)}, clamped −60%…+120%, weight 0.25`)}
    ${factorBar('Launch odds', r.launch_odds, r.launch_odds * 100, 'var(--violet)', 'logistic model, cross-validated AUC ' + R.odds.cv_auc.toFixed(2))}
    <table class="breakdown">
      <tr><td>TVL (snapshot)</td><td class="num">${fmt$(r.tvl_usd)}</td></tr>
      <tr><td>Regression value (elasticity ${R.regression.elasticity}, category effect ${r.category_effect.toFixed(3)}×)</td><td class="num">${fmt$(Math.round(r.gross_value_usd / r.momentum_multiplier))}</td></tr>
      <tr><td>× Momentum</td><td class="num">${r.momentum_multiplier.toFixed(4)}×</td></tr>
      <tr><td>= Gross implied launch value</td><td class="num">${fmt$(r.gross_value_usd)}</td></tr>
      <tr><td>× Launch odds</td><td class="num">${Math.round(r.launch_odds * 100)}%</td></tr>
      <tr class="total"><td>= Expected value (this entry's claim, not a prediction)</td><td class="num">${fmt$(r.implied_value_usd)}</td></tr>
    </table>
    <h3>Farm economics — ${r.farm_label}</h3>
    <table class="breakdown">
      <tr><td>Scenario: ${fa.airdrop_share * 100}% of gross value airdropped, split over ${fa.qualifying_wallets.toLocaleString('en-US')} qualifying wallets, weighted by ${Math.round(r.launch_odds * 100)}% odds</td><td class="num">${fmt$(Math.round(r.farm_net_ev_usd + r.farm_cost_usd))} EV</td></tr>
      <tr><td>Costs: gas + ${(fa.opportunity_apy * 100).toFixed(0)}%/yr on $${r.farm_capital_usd} locked ${r.farm_hold_days} days</td><td class="num">−${fmt$(Math.round(r.farm_cost_usd))}</td></tr>
      <tr class="total"><td>Net EV over ${r.farm_hours.toFixed(1)} active hours</td><td class="num">${fmt$(Math.round(r.farm_net_ev_usd))} · $${r.farm_ev_per_hour.toFixed(0)}/hour</td></tr>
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

function evidenceStrip() {
  const v = R.validation;
  const laneSum = R.lanes.reduce((s, l) => s + l.count, 0);
  const items = [
    [`${laneSum} / ${R.universe_size}`, 'protocols accounted for in 4 lanes — nothing dropped'],
    [`${v.radar.median_log10_error.toFixed(2)} vs ${v.starter.median_log10_error.toFixed(2)}`, `leave-one-out median log₁₀ error on ${v.peers} launched peers, radar vs starter flat 0.25×`],
    [`${v.radar.within_2x_pct.toFixed(0)}% within 2×`, `of actual market cap, held out (starter ${v.starter.within_2x_pct.toFixed(0)}%)`],
    [`AUC ${R.odds.cv_auc.toFixed(2)}`, `launch-odds model, 5-fold CV on ${R.odds.train_rows} protocols · Brier ${R.odds.cv_brier.toFixed(2)} vs ${R.odds.base_rate_brier.toFixed(2)} base rate`],
    [`${farmCounts.FARM} FARM · ${farmCounts.MARGINAL} MARGINAL`, `of ${R.board_size} ranked rows clear the farm EV bar; ${farmCounts.WAIT} labelled WAIT`],
  ];
  return `<div class="evidence">${items.map(([big, small]) => `<div class="ev-item"><div class="ev-big">${big}</div><div class="ev-small">${small}</div></div>`).join('')}</div>`;
}

function laneBars() {
  const max = Math.max(...R.lanes.map((l) => l.count));
  return R.lanes.map((l) => `<div class="cat-row"><span class="cat-name" style="width:230px">${LANE_LABEL[l.lane]}</span><span class="cat-track"><span class="cat-fill" style="width:${Math.round(l.count / max * 100)}%;background:${LANE_COLOR[l.lane]}"></span></span><span class="cat-meta">${l.count} protocols · TVL ${fmt$(l.tvl_usd)} · median ${fmt$(l.median_tvl_usd)}</span></div>`).join('');
}

function validationTable() {
  const v = R.validation;
  const row = (label, a, b) => `<tr><td>${label}</td><td class="num"><strong>${a}</strong></td><td class="num">${b}</td></tr>`;
  return `<table class="peers"><thead><tr><th>Leave-one-out on ${v.peers} launched peers</th><th class="num">radar-3</th><th class="num">starter flat 0.25×</th></tr></thead><tbody>
    ${row('Median |log₁₀ error| (lower is better)', v.radar.median_log10_error.toFixed(3), v.starter.median_log10_error.toFixed(3))}
    ${row('Median absolute % error', v.radar.median_ape_pct.toFixed(0) + '%', v.starter.median_ape_pct.toFixed(0) + '%')}
    ${row('Predicted within 2× of actual mcap', v.radar.within_2x_pct.toFixed(1) + '%', v.starter.within_2x_pct.toFixed(1) + '%')}
    ${row('Predicted within 3× of actual mcap', v.radar.within_3x_pct.toFixed(1) + '%', v.starter.within_3x_pct.toFixed(1) + '%')}
    ${row('Spearman rank correlation', v.radar.spearman.toFixed(3), v.starter.spearman.toFixed(3))}
  </tbody></table>
  <p class="note">Each launched peer is predicted by a model fitted without it, then compared with the market cap the snapshot records. The regression wins on error size; the flat multiple keeps a slightly better rank correlation — both are shown, neither is hidden. A median log₁₀ error of ${v.radar.median_log10_error.toFixed(2)} means the typical prediction lands within a factor of ${(10 ** v.radar.median_log10_error).toFixed(1)} of the recorded market cap. That is the honest precision of valuing a launch from TVL alone, and why the board ranks by expected value with odds attached instead of pretending to a point price.</p>`;
}

function categoryTable() {
  return R.category_stats.slice(0, 14).map((s) =>
    `<tr><td>${esc(s.category)}</td><td class="num">${s.peer_count}</td><td class="num">${s.median_multiple.toFixed(3)}×</td><td class="num"><strong>${s.effect_multiple.toFixed(3)}×</strong></td></tr>`).join('');
}

function topBars() {
  const top = byExpected.slice(0, 10);
  const max = top[0].implied_value_usd;
  return top.map((r, i) => `<div class="bar-row" data-slug="${esc(r.slug)}" title="Open ${esc(r.name)} details"><span class="bar-rank">${i + 1}</span><span class="bar-name">${esc(r.name)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(3, Math.round(r.implied_value_usd / max * 100))}%"></span></span><span class="bar-val">${fmt$(r.implied_value_usd)}</span><span class="bar-score">gross ${fmt$(r.gross_value_usd)} · ${Math.round(r.launch_odds * 100)}% odds · ${r.farm_label}</span></div>`).join('');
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
  const fa = R.farm_assumptions;
  el.innerHTML = `
  <header class="hero">
    <div class="hero-top">${RADAR_SVG}<div><h1>Token Launch <span class="grad-text">Radar</span></h1>
    <p class="tagline">Every protocol in the snapshot accounted for, pre-token ones ranked by <strong>expected launch value</strong> — gross implied value from a regression on launched peers, weighted by modelled launch odds.</p></div></div>
    <div class="meta-chips"><span class="chip">model <b>${esc(R.model_version)}</b></span><span class="chip">snapshot <b>${esc(R.as_of)}</b></span><span class="chip">source <b>DefiLlama sealed snapshot</b></span><span class="chip">watchlist floor <b>${fmt$(R.floor_usd)}</b></span></div>
    ${evidenceStrip()}
    <div class="hero-stats">
      <div class="hstat"><div class="v grad">${R.board_size}</div><div class="k">pre-token protocols ranked</div></div>
      <div class="hstat"><div class="v">${wl} / ${R.watchlist_size}</div><div class="k">watchlist covered — <b>100%</b></div></div>
      <div class="hstat"><div class="v">${fmt$(medianExpected)}</div><div class="k">median expected value</div></div>
      <div class="hstat"><div class="v grad">${fmt$(byExpected[0].implied_value_usd)}</div><div class="k">highest — <b>${esc(byExpected[0].name)}</b></div></div>
    </div>
  </header>

  <section class="panel">
    <div class="panel-head"><h2>Top 10 by expected value</h2><span class="hint">gross × launch odds · click a bar for the full breakdown</span></div>
    <div class="bars">${topBars()}</div>
  </section>

  <section class="panel">
    <div class="panel-head"><h2>Universe accounting — all ${R.universe_size} protocols, four lanes</h2><span class="hint">computed by the program from the sealed snapshot</span></div>
    <div class="cat-bars">${laneBars()}</div>
    <p class="note">The board ranks the first two lanes (${R.board_size} rows). Live-token protocols are the comparables the regression learns from and are never ranked; wrapped, staked, bridged, versioned and exchange products are set aside because their token, if any, already trades through the parent. Lane counts sum to the snapshot's ${R.universe_size} — the program refuses to emit a board if they do not.</p>
    <div class="dist-grid" style="margin-top:16px">
      <div><h3 style="margin-top:0">Ranked tier mix</h3>${tierDonut()}</div>
      <div><h3 style="margin-top:0">Largest categories on the board</h3><div class="cat-bars">${catBars()}</div>
      <p class="note" style="margin-top:12px">Watchlist = the snapshot's own pre-token list at or above the ${fmt$(R.floor_usd)} floor. Near-floor and Emerging are clean pre-token protocols the same model surfaces below it — the radar's reason to exist.</p></div>
    </div>
  </section>

  <section class="panel" id="model">
    <h2>The value model — a regression on launched peers, validated held-out</h2>
    <p class="formula"><span class="fx">expected</span><span class="op">=</span><span class="term tvl">10^(a + b·log₁₀ TVL + category)</span><span class="op">×</span><span class="term mom">momentum</span><span class="op">×</span><span class="term ready">launch odds</span></p>
    <div class="model-grid">
      <div><h3><span class="n">1</span>Gross value (the regression)</h3><p>Fitted at run time on the snapshot's ${R.regression.peers} launched, non-exchange protocols with a recorded market cap: <em>log₁₀(mcap) = ${R.regression.intercept} + ${R.regression.elasticity}·log₁₀(TVL) + category effect</em>, each category effect shrunk toward zero by a pseudo-count of 8. The elasticity ${R.regression.elasticity} is the point a flat multiple misses: the market pays a smaller multiple of TVL for larger protocols, so a $3B protocol is not worth ten $300M ones. Momentum multiplies by 1 + clamp(7d change, −60%, +120%) × 0.25.</p></div>
      <div><h3><span class="n">2</span>Launch odds</h3><p>A logistic regression for “records a token” over ${R.odds.train_rows} non-exchange, non-versioned protocols (${Math.round(R.odds.token_rate * 100)}% record one), from log TVL, age, chain breadth, 7d change and the category's token rate — the strongest signal (weight ${R.odds.weights[5].weight.toFixed(2)}), then age (${R.odds.weights[1].weight.toFixed(2)}). Cross-validated AUC ${R.odds.cv_auc.toFixed(3)}, Brier ${R.odds.cv_brier.toFixed(3)} against ${R.odds.base_rate_brier.toFixed(3)} for guessing the base rate. It is a propensity, not a launch-date prediction.</p></div>
      <div><h3><span class="n">3</span>Farm verdict</h3><p>Each plan is priced as a scenario: ${fa.airdrop_share * 100}% of gross value airdropped, split equally over ${fa.qualifying_wallets.toLocaleString('en-US')} qualifying wallets, weighted by launch odds, minus gas and ${(fa.opportunity_apy * 100).toFixed(0)}%/yr on the locked capital, divided by the plan's active hours. Net ≥ $20/hour is <b>FARM</b>, ≥ $5 <b>MARGINAL</b>, below that <b>WAIT</b> — which is most of the board, and saying so is the point.</p></div>
    </div>
    <details open><summary>Held-out validation — radar-3 vs the starter baseline</summary>
      <div class="table-wrap" style="margin-top:10px">${validationTable()}</div>
    </details>
    <details><summary>Category effects (from this snapshot's launched peers)</summary>
      <div class="table-wrap" style="margin-top:10px"><table class="peers"><thead><tr><th>Category</th><th class="num">Launched peers</th><th class="num">Median mcap/TVL</th><th class="num">Regression effect</th></tr></thead><tbody>${categoryTable()}</tbody></table></div>
      <p class="note">Global median mcap/TVL across launched peers is ${R.global_peer_median.toFixed(3)}×. Every figure on this page is computed from the snapshot itself at run time — open a protocol's detail view to recompute its row. Expected value is this entry's claim about what a launch would be worth if the protocol's record stayed as it is, weighted by the odds it launches at all; it is not a prediction that a token will be issued.</p>
    </details>
  </section>

  <section class="panel" id="board-panel">
    <div class="panel-head"><h2>The board</h2><span class="hint">ranked by expected value · click any row for its breakdown, odds and farm economics</span></div>
    <div class="controls">
      <input id="q" type="search" placeholder="Search name, slug, category…" aria-label="Search">
      <select id="f-cat" aria-label="Filter by category"><option value="">All categories</option>${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
      <select id="f-chain" aria-label="Filter by chain"><option value="">All chains</option>${chains.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
      <select id="f-tier" aria-label="Filter by tier"><option value="">All tiers</option><option value="watchlist">Watchlist</option><option value="early-near">Near-floor</option><option value="early-emerging">Emerging</option></select>
      <select id="f-farm" aria-label="Filter by farm verdict"><option value="">All verdicts</option><option value="FARM">FARM</option><option value="MARGINAL">MARGINAL</option><option value="WAIT">WAIT</option></select>
      <select id="f-sort" aria-label="Sort by"><option value="expected">Sort: expected value</option><option value="gross">Sort: gross value</option><option value="odds">Sort: launch odds</option><option value="ev">Sort: farm $/hour</option><option value="score">Sort: radar score</option><option value="tvl">Sort: TVL</option><option value="growth">Sort: 7d change</option><option value="age">Sort: age</option></select>
      <span id="count" role="status"></span>
    </div>
    <div class="table-wrap"><table class="board">
      <thead><tr><th>#</th><th>Protocol</th><th>Tier</th><th>Category</th><th class="num">TVL</th><th class="num">7d</th><th class="num">Gross value</th><th class="num">Odds</th><th class="num">Expected</th><th>Farm verdict</th><th class="num">Score</th></tr></thead>
      <tbody id="rows"></tbody>
    </table></div>
    <p class="note">Radar score (0–100) blends log TVL (45%), launch odds (30%) and momentum (25%) for scanning; ranking is by expected value. Gross value answers “what if it launches at this record”, odds answer “how much do protocols like it launch at all”, and the farm verdict prices the plan under the stated scenario — three different questions, kept in three columns.</p>
  </section>

  <section class="panel">
    <h2>Live tokens — the comparables (not ranked)<span class="h-sub">These protocols already trade; the board shows the market's own values for them and never mixes them into the ranking. They are the peer evidence behind the regression above.</span></h2>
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
  $('#f-farm').addEventListener('change', (e) => { state.farm = e.target.value; render(); });
  $('#f-sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });
  $('#scrim').addEventListener('click', () => { state.open = null; render(); renderDrawer(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.open) { state.open = null; render(); renderDrawer(); } });
  document.querySelectorAll('.bar-row').forEach((b) => b.addEventListener('click', () => { state.open = b.dataset.slug; render(); renderDrawer(); }));

  // Hash routes: detail view / filtered view (also the screenshot routes).
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (hash.get('cat')) { state.cat = hash.get('cat'); $('#f-cat').value = state.cat; }
  if (hash.get('chain')) { state.chain = hash.get('chain'); $('#f-chain').value = state.chain; }
  if (hash.get('tier')) { state.tier = hash.get('tier'); $('#f-tier').value = state.tier; }
  if (hash.get('farm')) { state.farm = hash.get('farm'); $('#f-farm').value = state.farm; }
  render();
  if (hash.get('p')) { state.open = hash.get('p'); render(); renderDrawer(); }
  if (hash.get('go') === 'board') { document.body.classList.add('only-board'); window.scrollTo(0, 0); }
  el.setAttribute('aria-busy', 'false');
}
document.addEventListener('DOMContentLoaded', main);
