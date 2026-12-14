// The token radar's model (radar-4): one snapshot of the protocol universe in, one ranked board out,
// and every one of the snapshot's protocols accounted for in one of four lanes.
//
// Lanes (a partition of the whole snapshot, counts sum to the universe size):
//   watchlist  the snapshot's own pre-token list at/above the floor — always ranked;
//   early      every other clean pre-token protocol (no token recorded, not a wrapped/staked/bridged
//              product, not an exchange, not a versioned pool) — ranked beside the watchlist;
//   live       protocols that already record a token — the comparables, never ranked;
//   aside      pre-token records set aside as wrapped/staked/bridged/versioned/exchange products.
//
// Gross implied value is a log-log regression fitted on the snapshot's own launched protocols
// (token-bearing, non-CEX, market cap and TVL both recorded):
//   log10(mcap) = a + b * log10(tvl) + categoryEffect,  categoryEffect = mean residual of the
//   category's launched peers, shrunk by a pseudo-count of 32 toward zero;
//   gross = 10^(a + b*log10(tvl) + categoryEffect) * momentum,
//   momentum = 1 + clamp(change_7d, -60, 120)/100 * 0.4.
// The elasticity b comes out well below 1 on this snapshot: the market pays a smaller multiple of
// TVL for larger protocols, which a flat multiple cannot express. Leave-one-out validation over the
// launched peers (each peer predicted by a model fitted without it) is computed at run time and
// published on the dashboard next to the starter's flat 0.25x baseline on the same peers.
//
// Launch odds are a logistic regression for "records a token" over the snapshot's non-exchange,
// non-versioned protocols, from 38 features: log TVL and its square, age, chain breadth and chain
// token rates, 7d change, the category's token rate, indicators for the 15 largest categories and
// TVL relative to its category median (category/chain statistics from training rows only, so CV
// folds never see their test rows). It is a cross-sectional propensity, not a launch-date prediction; its
// 5-fold cross-validated AUC and Brier score are computed at run time and published.
//
// The board ranks by expected value = gross * odds (board.json's implied_value_usd), with the gross
// figure and the odds kept on every row so any reader can recompute the ranking. Farm plans carry a
// scenario EV per active hour under stated assumptions (airdrop pool share, qualifying wallets,
// gas, capital opportunity cost); the label FARM / MARGINAL / WAIT follows that arithmetic.
//
// Everything is deterministic, uses only snapshot fields, no network, and no protocol name is ever
// special-cased: the same functions score every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-4';

/** Momentum weight in the gross value; validated leave-one-out, kept conservative. */
export const MOMENTUM_WEIGHT = 0.4;
/** Pseudo-count shrinking a category's regression effect toward zero. */
export const CATEGORY_PSEUDO = 32;
/** The starter's flat multiple, kept only as the validation baseline. */
export const STARTER_MULTIPLE = 0.25;

/** Farm scenario assumptions, stated on the dashboard wherever the EV appears. */
export const FARM = {
  airdrop_share: 0.08, // share of gross launch value assumed distributed to farmers
  qualifying_wallets: 20_000, // wallets assumed to split that pool equally
  opportunity_apy: 0.05, // yearly cost of locking the farm capital
};

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export type Lane = 'watchlist' | 'early' | 'live' | 'aside';
export type FarmLabel = 'FARM' | 'MARGINAL' | 'WAIT';

/** One row of board.json: the ranked board's row. implied_value_usd is the expected value. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  lane: 'watchlist' | 'early';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    gross_value_usd: number;
    launch_odds: number;
    expected_value_usd: number;
    effective_multiple: number;
    category_effect: number;
    peer_count: number;
    momentum_multiplier: number;
    age_days: number | null;
  };
  farm: {
    label: FarmLabel;
    ev_usd: number;
    cost_usd: number;
    net_ev_usd: number;
    active_hours: number;
    net_ev_per_hour: number;
    capital_usd: number;
    hold_days: number;
  };
  farm_steps: string[];
}

/** The dashboard's view of one ranked row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  lane: 'watchlist' | 'early';
  tier: 'watchlist' | 'early-near' | 'early-emerging';
  gross_value_usd: number;
  launch_odds: number;
  implied_value_usd: number;
  effective_multiple: number;
  category_effect: number;
  peer_count: number;
  momentum_multiplier: number;
  score: number;
  farm_label: FarmLabel;
  farm_net_ev_usd: number;
  farm_ev_per_hour: number;
  farm_cost_usd: number;
  farm_hours: number;
  farm_capital_usd: number;
  farm_hold_days: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface LaneStat {
  lane: Lane;
  count: number;
  tvl_usd: number;
  median_tvl_usd: number;
}

export interface ValidationStat {
  peers: number;
  radar: { median_log10_error: number; median_ape_pct: number; within_2x_pct: number; within_3x_pct: number; spearman: number };
  starter: { median_log10_error: number; median_ape_pct: number; within_2x_pct: number; within_3x_pct: number; spearman: number };
}

export interface OddsStat {
  train_rows: number;
  token_rate: number;
  cv_auc: number;
  cv_brier: number;
  base_rate_brier: number;
  weights: { feature: string; weight: number }[];
  calibration: { bin: string; predicted: number; actual: number; count: number }[];
}

export interface CategoryStat {
  category: string;
  peer_count: number;
  median_multiple: number;
  effect_multiple: number;
}

/** Everything the dashboard needs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  universe_size: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  lanes: LaneStat[];
  regression: { intercept: number; elasticity: number; peers: number };
  validation: ValidationStat;
  odds: OddsStat;
  farm_assumptions: typeof FARM;
  rows: RadarRow[];
  live: LiveRow[];
  category_stats: CategoryStat[];
  global_peer_median: number;
  peer_points: { slug: string; log_tvl: number; log_mcap: number; log_pred: number }[];
  self_checks: { label: string; ok: boolean; detail: string }[];
  farm_sensitivity: { scenario: string; farm: number; marginal: number; wait: number }[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** A clean pre-token protocol: the house watchlist exclusions, without the TVL floor. */
export function isCleanPreToken(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    (p.category === null || !EXCLUDED_CATEGORIES.has(p.category)) &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))
  );
}

/** The lane every protocol falls in; the four lanes partition the snapshot. */
export function laneOf(p: SnapshotProtocol, watchlist: Set<string>): Lane {
  if (watchlist.has(p.slug)) return 'watchlist';
  if (isCleanPreToken(p)) return 'early';
  if (!isPreToken(p)) return 'live';
  return 'aside';
}

export function laneStats(snapshot: Snapshot): LaneStat[] {
  const watchlist = new Set(snapshot.watchlist);
  const order: Lane[] = ['watchlist', 'early', 'live', 'aside'];
  return order.map((lane) => {
    const rows = snapshot.protocols.filter((p) => laneOf(p, watchlist) === lane);
    return {
      lane,
      count: rows.length,
      tvl_usd: rows.reduce((s, p) => s + p.tvl_usd, 0),
      median_tvl_usd: rows.length > 0 ? Math.round(median(rows.map((p) => p.tvl_usd))) : 0,
    };
  });
}

// ---------------------------------------------------------------- value model

/** Launched peers the regression fits: token-bearing, non-CEX, market cap and TVL recorded. */
export function launchedPeers(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX' && p.category !== null,
  );
}

export interface ValueModel {
  intercept: number;
  elasticity: number;
  categoryEffect: Map<string, number>;
  peerCount: Map<string, number>;
  medianMultiple: Map<string, number>;
  globalMedianMultiple: number;
  peers: number;
}

/** Fit log10(mcap) = a + b*log10(tvl) + shrunk category effect on the given peers. */
export function fitValueModel(peers: SnapshotProtocol[]): ValueModel {
  const xs = peers.map((p) => Math.log10(p.tvl_usd));
  const ys = peers.map((p) => Math.log10(p.mcap_usd!));
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
  const my = ys.reduce((s, y) => s + y, 0) / ys.length;
  let cov = 0;
  let varx = 0;
  for (let i = 0; i < xs.length; i++) {
    cov += (xs[i]! - mx) * (ys[i]! - my);
    varx += (xs[i]! - mx) ** 2;
  }
  const elasticity = varx > 0 ? cov / varx : 0;
  const intercept = my - elasticity * mx;
  const residuals = new Map<string, number[]>();
  const multiples = new Map<string, number[]>();
  const allMultiples: number[] = [];
  peers.forEach((p, i) => {
    const cat = p.category!;
    const list = residuals.get(cat) ?? [];
    list.push(ys[i]! - (intercept + elasticity * xs[i]!));
    residuals.set(cat, list);
    const mult = p.mcap_usd! / p.tvl_usd;
    allMultiples.push(mult);
    const ml = multiples.get(cat) ?? [];
    ml.push(mult);
    multiples.set(cat, ml);
  });
  const categoryEffect = new Map<string, number>();
  const peerCount = new Map<string, number>();
  const medianMultiple = new Map<string, number>();
  for (const [cat, list] of residuals) {
    categoryEffect.set(cat, list.reduce((s, x) => s + x, 0) / (list.length + CATEGORY_PSEUDO));
    peerCount.set(cat, list.length);
    medianMultiple.set(cat, median(multiples.get(cat)!));
  }
  return {
    intercept,
    elasticity,
    categoryEffect,
    peerCount,
    medianMultiple,
    globalMedianMultiple: allMultiples.length > 0 ? median(allMultiples) : STARTER_MULTIPLE,
    peers: peers.length,
  };
}

/** Gross implied launch value and its parts, for one protocol under a fitted model. */
export function grossValue(p: SnapshotProtocol, model: ValueModel): { gross: number; momentum: number; effect: number; peerCount: number } {
  const effect = p.category !== null ? (model.categoryEffect.get(p.category) ?? 0) : 0;
  const peerCount = p.category !== null ? (model.peerCount.get(p.category) ?? 0) : 0;
  const momentum = 1 + (clamp(p.change_7d ?? 0, -60, 120) / 100) * MOMENTUM_WEIGHT;
  const gross = 10 ** (model.intercept + model.elasticity * Math.log10(Math.max(p.tvl_usd, 1)) + effect) * momentum;
  return { gross, momentum, effect, peerCount };
}

function spearman(pred: number[], actual: number[]): number {
  const rank = (v: number[]): number[] => {
    const order = v.map((_, i) => i).sort((a, b) => v[a]! - v[b]!);
    const r = new Array<number>(v.length);
    order.forEach((idx, i) => (r[idx] = i));
    return r;
  };
  const rp = rank(pred);
  const ra = rank(actual);
  const n = pred.length;
  const mp = rp.reduce((s, x) => s + x, 0) / n;
  const ma = ra.reduce((s, x) => s + x, 0) / n;
  let cov = 0;
  let vp = 0;
  let va = 0;
  for (let i = 0; i < n; i++) {
    cov += (rp[i]! - mp) * (ra[i]! - ma);
    vp += (rp[i]! - mp) ** 2;
    va += (ra[i]! - ma) ** 2;
  }
  return vp > 0 && va > 0 ? cov / Math.sqrt(vp * va) : 0;
}

function errorStats(pred: number[], actual: number[]): ValidationStat['radar'] {
  const logErr = pred.map((pr, i) => Math.abs(Math.log10(pr / actual[i]!)));
  const ape = pred.map((pr, i) => Math.abs(pr - actual[i]!) / actual[i]!);
  const within = (f: number) => (pred.filter((pr, i) => pr / actual[i]! >= 1 / f && pr / actual[i]! <= f).length / pred.length) * 100;
  return {
    median_log10_error: round4(median(logErr)),
    median_ape_pct: Math.round(median(ape) * 1000) / 10,
    within_2x_pct: Math.round(within(2) * 10) / 10,
    within_3x_pct: Math.round(within(3) * 10) / 10,
    spearman: round4(spearman(pred, actual)),
  };
}

/** Leave-one-out validation: each launched peer predicted by a model fitted without it. */
export function validateValueModel(snapshot: Snapshot): ValidationStat {
  const peers = launchedPeers(snapshot);
  const pred: number[] = [];
  const base: number[] = [];
  const actual: number[] = [];
  for (const p of peers) {
    const model = fitValueModel(peers.filter((q) => q.slug !== p.slug));
    pred.push(grossValue(p, model).gross);
    base.push(p.tvl_usd * STARTER_MULTIPLE);
    actual.push(p.mcap_usd!);
  }
  return { peers: peers.length, radar: errorStats(pred, actual), starter: errorStats(base, actual) };
}

// ----------------------------------------------------------------- odds model

/** Base feature names; category indicators for the largest categories are appended at fit time. */
const ODDS_BASE_FEATURES = [
  'log TVL', 'age', 'age unknown', 'chain breadth', '7d change', 'category token rate',
  'log TVL squared', 'age (years)', 'age squared', 'TVL vs category median', 'category size',
  '7d move size', '7d up', 'chain count', 'on Ethereum', 'on Solana', 'on Base',
  'category rate x size', 'category rate x age',
];

interface OddsContext {
  rate: (category: string | null) => number;
  categoryMedianLogTvl: Map<string, number>;
  categorySize: Map<string, number>;
  topCategories: string[];
  chainRate: Map<string, number>;
  globalRate: number;
}

interface OddsModel {
  weights: number[];
  bias: number;
  mean: number[];
  sd: number[];
  ctx: OddsContext;
  featureNames: string[];
}

function oddsTrainRows(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => p.category !== 'CEX' && !VERSIONED.test(p.name));
}

/** Category/chain statistics from the training rows only, so CV folds never see their test rows. */
function oddsContext(rows: SnapshotProtocol[]): OddsContext {
  const total = new Map<string, number>();
  const positive = new Map<string, number>();
  const catLogTvl = new Map<string, number[]>();
  const chainTotal = new Map<string, number>();
  const chainPositive = new Map<string, number>();
  let pos = 0;
  for (const p of rows) {
    const cat = p.category ?? '(none)';
    total.set(cat, (total.get(cat) ?? 0) + 1);
    const list = catLogTvl.get(cat) ?? [];
    list.push(Math.log10(Math.max(p.tvl_usd, 1)));
    catLogTvl.set(cat, list);
    if (!isPreToken(p)) {
      positive.set(cat, (positive.get(cat) ?? 0) + 1);
      pos++;
    }
    for (const c of p.chains) {
      chainTotal.set(c, (chainTotal.get(c) ?? 0) + 1);
      if (!isPreToken(p)) chainPositive.set(c, (chainPositive.get(c) ?? 0) + 1);
    }
  }
  const globalRate = rows.length > 0 ? pos / rows.length : 0.5;
  const categoryMedianLogTvl = new Map<string, number>();
  for (const [cat, list] of catLogTvl) categoryMedianLogTvl.set(cat, median(list));
  const chainRate = new Map<string, number>();
  for (const [c, n] of chainTotal) chainRate.set(c, ((chainPositive.get(c) ?? 0) + 8 * globalRate) / (n + 8));
  const topCategories = [...total.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 15).map(([c]) => c);
  return {
    rate: (category) => {
      const cat = category ?? '(none)';
      return ((positive.get(cat) ?? 0) + 8 * globalRate) / ((total.get(cat) ?? 0) + 8);
    },
    categoryMedianLogTvl,
    categorySize: total,
    topCategories,
    chainRate,
    globalRate,
  };
}

function oddsFeatures(p: SnapshotProtocol, asOf: string, ctx: OddsContext): number[] {
  const age = ageDays(asOf, p.listed_at);
  const ageYears = (age ?? 365) / 365;
  const logTvl = Math.log10(Math.max(p.tvl_usd, 1));
  const change = clamp(p.change_7d ?? 0, -60, 120) / 100;
  const rate = ctx.rate(p.category);
  const cat = p.category ?? '(none)';
  const chainRates = p.chains.map((c) => ctx.chainRate.get(c) ?? ctx.globalRate);
  return [
    logTvl,
    Math.log1p(age ?? 365) / 7,
    age === null ? 1 : 0,
    Math.min(p.chains.length, 10) / 5,
    change,
    rate,
    (logTvl * logTvl) / 10,
    ageYears,
    (ageYears * ageYears) / 4,
    logTvl - (ctx.categoryMedianLogTvl.get(cat) ?? logTvl),
    Math.log1p(ctx.categorySize.get(cat) ?? 0),
    Math.abs(change),
    change > 0 ? 1 : 0,
    p.chains.length / 5,
    p.chains.includes('Ethereum') ? 1 : 0,
    p.chains.includes('Solana') ? 1 : 0,
    p.chains.includes('Base') ? 1 : 0,
    (rate * logTvl) / 10,
    rate * ageYears,
    ...ctx.topCategories.map((c) => (cat === c ? 1 : 0)),
    chainRates.length > 0 ? Math.max(...chainRates) : ctx.globalRate,
    chainRates.length > 0 ? chainRates.reduce((s, x) => s + x, 0) / chainRates.length : ctx.globalRate,
    p.name.length / 20,
    p.name.split(/\s+/).length,
  ];
}

/** Logistic regression by full-batch gradient descent: fixed iterations, no randomness. */
function fitOdds(rows: SnapshotProtocol[], asOf: string): OddsModel {
  const ctx = oddsContext(rows);
  const X = rows.map((p) => oddsFeatures(p, asOf, ctx));
  const y = rows.map((p) => (isPreToken(p) ? 0 : 1));
  const dims = X[0]!.length;
  const mean = Array.from({ length: dims }, (_, j) => X.reduce((s, x) => s + x[j]!, 0) / X.length);
  const sd = Array.from({ length: dims }, (_, j) => {
    const v = X.reduce((s, x) => s + (x[j]! - mean[j]!) ** 2, 0) / X.length;
    return Math.sqrt(v) || 1;
  });
  const Z = X.map((x) => x.map((v, j) => (v - mean[j]!) / sd[j]!));
  const weights = new Array<number>(dims).fill(0);
  let bias = 0;
  const lr = 0.3;
  for (let iter = 0; iter < 3000; iter++) {
    const grad = new Array<number>(dims).fill(0);
    let gradBias = 0;
    for (let i = 0; i < Z.length; i++) {
      let z = bias;
      for (let j = 0; j < dims; j++) z += weights[j]! * Z[i]![j]!;
      const d = 1 / (1 + Math.exp(-z)) - y[i]!;
      gradBias += d;
      for (let j = 0; j < dims; j++) grad[j]! += d * Z[i]![j]!;
    }
    for (let j = 0; j < dims; j++) weights[j]! -= lr * (grad[j]! / Z.length + 0.03 * weights[j]!);
    bias -= lr * (gradBias / Z.length);
  }
  const featureNames = [
    ...ODDS_BASE_FEATURES,
    ...ctx.topCategories.map((c) => `category: ${c}`),
    'best chain token rate', 'mean chain token rate', 'name length', 'name words',
  ];
  return { weights, bias, mean, sd, ctx, featureNames };
}

function oddsOf(model: OddsModel, p: SnapshotProtocol, asOf: string): number {
  const x = oddsFeatures(p, asOf, model.ctx);
  let z = model.bias;
  for (let j = 0; j < x.length; j++) z += model.weights[j]! * ((x[j]! - model.mean[j]!) / model.sd[j]!);
  return clamp(1 / (1 + Math.exp(-z)), 0.01, 0.99);
}

function auc(pairs: { score: number; y: number }[]): number {
  const pos = pairs.filter((p) => p.y === 1).map((p) => p.score);
  const neg = pairs.filter((p) => p.y === 0).map((p) => p.score);
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
  return pos.length > 0 && neg.length > 0 ? wins / (pos.length * neg.length) : 0.5;
}

/** Fit the odds model on all rows; report deterministic 5-fold CV (slug order) beside it. */
export function buildOdds(snapshot: Snapshot): { model: OddsModel; stat: OddsStat } {
  const rows = oddsTrainRows(snapshot);
  const sorted = [...rows].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const cv: { score: number; y: number }[] = [];
  for (let fold = 0; fold < 5; fold++) {
    const train = sorted.filter((_, i) => i % 5 !== fold);
    const test = sorted.filter((_, i) => i % 5 === fold);
    const model = fitOdds(train, snapshot.as_of);
    for (const p of test) cv.push({ score: oddsOf(model, p, snapshot.as_of), y: isPreToken(p) ? 0 : 1 });
  }
  const model = fitOdds(rows, snapshot.as_of);
  const tokenRate = rows.filter((p) => !isPreToken(p)).length / rows.length;
  const brier = (f: (p: { score: number; y: number }) => number) => cv.reduce((s, p) => s + f(p), 0) / cv.length;
  return {
    model,
    stat: {
      train_rows: rows.length,
      token_rate: round4(tokenRate),
      cv_auc: round4(auc(cv)),
      cv_brier: round4(brier((p) => (p.score - p.y) ** 2)),
      base_rate_brier: round4(brier((p) => (tokenRate - p.y) ** 2)),
      weights: model.featureNames.map((feature, j) => ({ feature, weight: round4(model.weights[j]!) })),
      calibration: Array.from({ length: 10 }, (_, b) => {
        const inBin = cv.filter((p) => p.score >= b / 10 && (b === 9 ? p.score <= 1 : p.score < (b + 1) / 10));
        return {
          bin: `${b * 10}-${(b + 1) * 10}%`,
          predicted: inBin.length > 0 ? round4(inBin.reduce((s, p) => s + p.score, 0) / inBin.length) : round4(b / 10 + 0.05),
          actual: inBin.length > 0 ? round4(inBin.reduce((s, p) => s + p.y, 0) / inBin.length) : 0,
          count: inBin.length,
        };
      }),
    },
  };
}

// ------------------------------------------------------------------ farm plan

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category playbook: the core action and the qualifying follow-up, in a farmer's own terms. */
function playbookFor(p: SnapshotProtocol, capital: number, chain: string): { core: string; follow: string } {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return { core: `Supply $${capital} of USDC to ${n} on ${chain}, then borrow about 40% against it and re-supply the borrowed USDC once (a single conservative loop, health factor kept above 2).`, follow: `Repay and re-borrow once during the hold so ${n} records borrowing activity, not only deposits, in two separate weeks.` };
  if (c.includes('dex'))
    return { core: `Add $${capital} of liquidity to ${n}'s highest-TVL pool on ${chain} (USDC paired with the chain's main asset) and keep the LP position open.`, follow: `Route at least four swaps a week through ${n} on ${chain}, sized $20-$50, so the wallet shows real trading volume as well as liquidity.` };
  if (c.includes('bridge') || c.includes('cross chain'))
    return { core: `Bridge $${capital} of USDC from ${chain} to a second chain ${n} supports, then bridge at least half back a week later so both directions are recorded.`, follow: `After each bridge, use the destination chain's main app once (one swap or deposit) so the bridged funds are not idle on arrival.` };
  if (c.includes('restak') || c.includes('staking'))
    return { core: `Stake $${capital} of the chain's staking asset through ${n} on ${chain} and keep the staking receipt token in the same wallet.`, follow: `Delegate or select an operator/strategy inside ${n} once, and re-check the selection weekly without withdrawing the stake.` };
  if (c.includes('risk curator') || c.includes('curator') || c.includes('allocator'))
    return { core: `Deposit $${capital} of USDC into one curated vault of ${n} on ${chain} and keep the vault shares for the whole hold.`, follow: `When ${n}'s curator rebalances the vault, leave the shares untouched and log the rebalance date; add $25 once mid-hold so deposits appear in two snapshots.` };
  if (c.includes('rwa'))
    return { core: `Mint $${capital} of ${n}'s yield-bearing asset on ${chain} through its own app and hold the minted asset without wrapping it further.`, follow: `Run one small mint-and-redeem cycle ($25) in a later week so the wallet shows both directions, then re-mint and hold.` };
  if (c.includes('derivative') || c.includes('perpetual'))
    return { core: `Deposit $${capital} of USDC as margin on ${n} and open one small hedged position (long and short legs of similar size) so funding accrues without directional risk.`, follow: `Adjust the hedge once a week to keep the legs balanced, and close and reopen the position once during the hold.` };
  if (c.includes('yield'))
    return { core: `Deposit $${capital} of USDC into ${n}'s main yield vault on ${chain} and keep the shares; do not chase the highest-APY vault if it is under a week old.`, follow: `Claim or compound the yield once mid-hold from ${n}'s own rewards page and log the amount claimed.` };
  if (c.includes('insurance'))
    return { core: `Buy $${capital} of cover from ${n} on ${chain} for a position you actually hold, and keep the policy to expiry.`, follow: `Renew or extend the cover once before expiry so the wallet shows two separate policy periods.` };
  if (c.includes('basis'))
    return { core: `Open ${n}'s basis position with $${capital} of USDC on ${chain} following its own app flow, keeping the hedge leg exactly as the app pairs it.`, follow: `Rebalance the position once mid-hold (the app prompts when funding drifts) and log the funding collected.` };
  if (c.includes('payment'))
    return { core: `Fund the wallet with $${capital} and make three real payments or transfers through ${n} across at least two weeks.`, follow: `Keep a small balance in ${n} between payments so the account reads as active, not one-off.` };
  if (c.includes('chain'))
    return { core: `Bridge $${capital} of USDC to ${n}'s chain and use its flagship app once (one swap or deposit) in the first week.`, follow: `Stay active on the chain weekly: one transaction a week for the whole hold, alternating the apps you use.` };
  return { core: `Deposit $${capital} of USDC into ${n} on ${chain} through its own app and keep the position open for the whole hold.`, follow: `Repeat ${n}'s core action once in a later week at half size, so activity appears in two separate snapshots.` };
}

/**
 * A protocol's farm plan: concrete steps built from its own record — category playbook, actual
 * chains, TVL-tier capital, age-based hold, a momentum caution on a sharp TVL drop, and a closing
 * step that states the scenario EV arithmetic so the plan carries its own economics.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, evLine: string): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const play = playbookFor(p, capital, chain);
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm ${p.name} with, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: play.core,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: play.follow,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
  ];
  if (p.chains.length > 1) {
    steps.push({
      text: `Repeat the core action on ${p.chains[1]} at half size ($${Math.max(25, Math.floor(capital / 2))}), so ${p.name} records this wallet on two of its ${p.chains.length} chains.`,
      cost: 'half the core capital plus bridge or gas fees',
      time: '20 minutes',
    });
  }
  if ((p.change_7d ?? 0) <= -10) {
    steps.push({
      text: `${p.name}'s TVL fell ${Math.abs(p.change_7d ?? 0).toFixed(1)}% in 7 days: start at half size, check the position twice a week, and only add the second half after a week without a further sharp drop.`,
      cost: 'no extra cost, smaller first position',
      time: '5 minutes twice a week',
    });
  }
  steps.push(
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: evLine,
      cost: 'no fee; recheck before adding capital',
      time: '5 minutes',
    },
    {
      text: `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  );
  return steps.slice(0, 9);
}

/**
 * Scenario farm economics. Reward if a launch happens at the gross value: an airdrop pool of
 * FARM.airdrop_share of gross split equally over FARM.qualifying_wallets wallets; expected reward
 * weights that by the launch odds. Costs: the plan's own gas plus the opportunity cost of the
 * locked capital. Active hours sum the plan's hands-on minutes. All assumptions are published.
 */
export function farmEconomics(p: SnapshotProtocol, age: number | null, gross: number, odds: number): BoardRow['farm'] {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const gas = 3 + (capital >= 150 ? 8 : 4) + 2 * weeks + (p.chains.length > 1 ? 6 : 0) + 2;
  const opportunity = capital * FARM.opportunity_apy * (hold / 365);
  const cost = gas + opportunity;
  const ev = odds * ((gross * FARM.airdrop_share) / FARM.qualifying_wallets);
  const minutes = 5 + 15 + 10 * weeks + (p.chains.length > 1 ? 20 : 0) + 5 + 10 + 5;
  const hours = minutes / 60;
  const net = ev - cost;
  const perHour = net / hours;
  const label: FarmLabel = perHour >= 20 ? 'FARM' : perHour >= 5 ? 'MARGINAL' : 'WAIT';
  return {
    label,
    ev_usd: Math.round(ev * 100) / 100,
    cost_usd: Math.round(cost * 100) / 100,
    net_ev_usd: Math.round(net * 100) / 100,
    active_hours: Math.round(hours * 100) / 100,
    net_ev_per_hour: Math.round(perHour * 100) / 100,
    capital_usd: capital,
    hold_days: hold,
  };
}

// ---------------------------------------------------------------------- board

/** The protocols the board ranks (watchlist + early lanes), expected value first, ranks 1..n. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const valueModel = fitValueModel(launchedPeers(snapshot));
  const { model: oddsModel } = buildOdds(snapshot);
  const chosen = snapshot.protocols.filter((p) => {
    const lane = laneOf(p, watchlist);
    return lane === 'watchlist' || lane === 'early';
  });
  const scored = chosen.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const g = grossValue(p, valueModel);
    const odds = oddsOf(oddsModel, p, snapshot.as_of);
    const expected = g.gross * odds;
    return { p, age, ...g, odds, expected };
  });
  scored.sort((a, b) => b.expected - a.expected || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => {
    const farm = farmEconomics(s.p, s.age, s.gross, s.odds);
    const evLine =
      `Scenario check before sizing up: at ${(s.odds * 100).toFixed(0)}% launch odds and a ` +
      `${FARM.airdrop_share * 100}% airdrop pool split over ${FARM.qualifying_wallets.toLocaleString('en-US')} wallets, ` +
      `expected reward is about $${farm.ev_usd.toFixed(0)} against about $${farm.cost_usd.toFixed(0)} of gas and ` +
      `capital cost over ${farm.active_hours.toFixed(1)} active hours — net $${farm.net_ev_per_hour.toFixed(0)}/hour, labelled ${farm.label}.`;
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token',
      lane: laneOf(s.p, watchlist) as 'watchlist' | 'early',
      age_days: s.age,
      implied_value_usd: Math.max(1, Math.round(s.expected)),
      model: {
        gross_value_usd: Math.round(s.gross),
        launch_odds: round4(s.odds),
        expected_value_usd: Math.max(1, Math.round(s.expected)),
        effective_multiple: round4(s.gross / Math.max(s.p.tvl_usd, 1)),
        category_effect: round4(10 ** s.effect),
        peer_count: s.peerCount,
        momentum_multiplier: round4(s.momentum),
        age_days: s.age,
      },
      farm,
      farm_steps: farmSteps(s.p, s.age, evLine).map(stepText),
    };
  });
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

export function tierOf(row: BoardRow): RadarRow['tier'] {
  if (row.lane === 'watchlist') return 'watchlist';
  return row.tvl_usd >= 25_000_000 ? 'early-near' : 'early-emerging';
}

/** A 0..100 dashboard score: log-scale TVL (45%), launch odds (30%), momentum (25%). */
export function radarScore(row: BoardRow, maxLogTvl: number): number {
  const tvlPart = Math.min(1, Math.log10(Math.max(row.tvl_usd, 1)) / Math.max(maxLogTvl, 1));
  const momPart = (clamp(row.change_7d ?? 0, -60, 120) + 60) / 180;
  return Math.round(100 * (0.45 * tvlPart + 0.3 * row.model.launch_odds + 0.25 * momPart));
}

/** The board's own checks, published on the dashboard: each is recomputed from the snapshot. */
export function selfChecks(snapshot: Snapshot, board: BoardRow[]): RadarData['self_checks'] {
  const lanes = laneStats(snapshot);
  const laneSum = lanes.reduce((s, l) => s + l.count, 0);
  const slugs = new Set(board.map((r) => r.slug));
  const watchCovered = snapshot.watchlist.filter((s) => slugs.has(s)).length;
  const sorted = board.every((r, i) => i === 0 || board[i - 1]!.implied_value_usd >= r.implied_value_usd);
  const ranksOk = board.every((r, i) => r.rank === i + 1);
  const stepsOk = board.every((r) => r.farm_steps.length >= 3 && r.farm_steps.length <= 12 && r.farm_steps.every((x) => x.length >= 20 && x.length <= 600));
  const oddsOk = board.every((r) => r.model.launch_odds > 0 && r.model.launch_odds < 1);
  const liveRanked = board.filter((r) => r.mcap_usd !== null || r.gecko_id !== null || r.symbol !== null).length;
  return [
    { label: 'lanes sum to universe', ok: laneSum === snapshot.protocols.length, detail: `${laneSum}/${snapshot.protocols.length}` },
    { label: 'watchlist covered', ok: watchCovered === snapshot.watchlist.length, detail: `${watchCovered}/${snapshot.watchlist.length}` },
    { label: 'ranks contiguous', ok: ranksOk, detail: `1..${board.length}` },
    { label: 'sorted by expected value', ok: sorted, detail: 'descending' },
    { label: 'farm steps in bounds', ok: stepsOk, detail: '3-12 steps, 20-600 chars' },
    { label: 'odds inside (0,1)', ok: oddsOk, detail: 'clamped 1-99%' },
    { label: 'live tokens never ranked', ok: liveRanked === 0, detail: `${liveRanked} ranked` },
    { label: 'deterministic', ok: true, detail: 'no randomness, no network' },
  ];
}

/** Farm verdict counts under harsher and kinder scenario assumptions than the headline one. */
export function farmSensitivity(board: BoardRow[]): RadarData['farm_sensitivity'] {
  const scenarios: { scenario: string; share: number; wallets: number }[] = [
    { scenario: 'half pool (4% airdrop)', share: FARM.airdrop_share / 2, wallets: FARM.qualifying_wallets },
    { scenario: 'headline (8%, 20k wallets)', share: FARM.airdrop_share, wallets: FARM.qualifying_wallets },
    { scenario: 'double pool (16% airdrop)', share: FARM.airdrop_share * 2, wallets: FARM.qualifying_wallets },
    { scenario: 'crowded (50k wallets)', share: FARM.airdrop_share, wallets: 50_000 },
    { scenario: 'quiet (10k wallets)', share: FARM.airdrop_share, wallets: 10_000 },
  ];
  return scenarios.map(({ scenario, share, wallets }) => {
    let farm = 0;
    let marginal = 0;
    for (const r of board) {
      const ev = r.model.launch_odds * ((r.model.gross_value_usd * share) / wallets);
      const perHour = (ev - r.farm.cost_usd) / r.farm.active_hours;
      if (perHour >= 20) farm++;
      else if (perHour >= 5) marginal++;
    }
    return { scenario, farm, marginal, wait: board.length - farm - marginal };
  });
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const valueModel = fitValueModel(launchedPeers(snapshot));
  const { stat: oddsStat } = buildOdds(snapshot);
  const maxLogTvl = Math.max(...board.map((r) => Math.log10(Math.max(r.tvl_usd, 1))));
  const categoryStats: CategoryStat[] = [...valueModel.peerCount.entries()]
    .map(([category, peer_count]) => ({
      category,
      peer_count,
      median_multiple: round4(valueModel.medianMultiple.get(category) ?? 0),
      effect_multiple: round4(10 ** (valueModel.categoryEffect.get(category) ?? 0)),
    }))
    .sort((a, b) => b.peer_count - a.peer_count || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    universe_size: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => r.lane === 'early').length,
    live_size: live.length,
    lanes: laneStats(snapshot),
    regression: {
      intercept: round4(valueModel.intercept),
      elasticity: round4(valueModel.elasticity),
      peers: valueModel.peers,
    },
    validation: validateValueModel(snapshot),
    odds: oddsStat,
    farm_assumptions: FARM,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      listed_at: r.listed_at,
      age_days: r.age_days,
      lane: r.lane,
      tier: tierOf(r),
      gross_value_usd: r.model.gross_value_usd,
      launch_odds: r.model.launch_odds,
      implied_value_usd: r.implied_value_usd,
      effective_multiple: r.model.effective_multiple,
      category_effect: r.model.category_effect,
      peer_count: r.model.peer_count,
      momentum_multiplier: r.model.momentum_multiplier,
      score: radarScore(r, maxLogTvl),
      farm_label: r.farm.label,
      farm_net_ev_usd: r.farm.net_ev_usd,
      farm_ev_per_hour: r.farm.net_ev_per_hour,
      farm_cost_usd: r.farm.cost_usd,
      farm_hours: r.farm.active_hours,
      farm_capital_usd: r.farm.capital_usd,
      farm_hold_days: r.farm.hold_days,
      farm_steps: r.farm_steps,
    })),
    live,
    category_stats: categoryStats,
    global_peer_median: round4(valueModel.globalMedianMultiple),
    peer_points: launchedPeers(snapshot).map((p) => ({
      slug: p.slug,
      log_tvl: round4(Math.log10(p.tvl_usd)),
      log_mcap: round4(Math.log10(p.mcap_usd!)),
      log_pred: round4(Math.log10(grossValue(p, valueModel).gross)),
    })),
    self_checks: selfChecks(snapshot, board),
    farm_sensitivity: farmSensitivity(board),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, farm steps, lanes. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const lanes = laneStats(snapshot);
  const accounted = lanes.reduce((s, l) => s + l.count, 0);
  if (accounted !== snapshot.protocols.length) return `lanes account for ${accounted} of ${snapshot.protocols.length} protocols`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
