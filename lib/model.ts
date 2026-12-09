// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and may add
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol is
// pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown as the market's own values, never mixed into
// the ranked board.
//
// Implied value (model radar-2) follows only from the snapshot's own figures. It is a comparable-
// companies model, not a flat multiple: what a launch would be worth is anchored on what the market
// already pays for launched protocols in the same category, inside this same snapshot.
//
//   peerMult   = median(mcap_usd / tvl_usd) of token-bearing protocols in the protocol's category
//                (CEX peers excluded), shrunk toward the global peer median by peer count:
//                peerMult = (n x categoryMedian + 8 x globalMedian) / (n + 8), clamped to [0.03, 1.5] —
//                the strong shrinkage means one thin or mis-categorised peer can never dominate a category;
//                categories with no launched peers use the global median (0.246 on this snapshot).
//   base       = tvl_usd x peerMult          (stored per row as model.base_multiple)
//   growth     = clamp(change_7d, -60, 120) per cent
//   growthMult = 1 + (growth / 100) x GROWTH_WEIGHT
//   readiness  = agePart x breadthPart x compPart, where
//                agePart     = 0.6 + min(age_days, 1095) / 1095 x 0.4  (age unknown: 365 days),
//                breadthPart = 1 + 0.05 x min(chains - 1, 4)   (multi-chain distribution readiness),
//                compPart    = 0.85 + 0.15 x min(peer_count, 8) / 8  (how much comparable evidence exists)
//                (stored as model.maturity_multiplier: launch readiness, not just age)
//   implied    = max(1, round(base x growthMult x readiness))
//
// Every input is a snapshot field; the model is deterministic and uses no network. No protocol name
// is ever special-cased: the same function scores every row. The dashboard states the formula, the
// per-category peer table and each row's full breakdown, so any reader can recompute any row.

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

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.246,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 200;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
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
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one row: metrics, model breakdown, tier, score and the board's farm plan. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  peer_multiple: number;
  peer_count: number;
  tier: 'watchlist' | 'early-near' | 'early-emerging';
  score: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  peer_stats: PeerStat[];
  global_peer_median: number;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Comparable-peer evidence for one category: launched (token-bearing) protocols in the snapshot. */
export interface PeerStat {
  category: string;
  peer_count: number;
  median_multiple: number;
  applied_multiple: number;
}

const GLOBAL_PEER_FALLBACK = 0.246;
const PEER_CLAMP: [number, number] = [0.03, 1.5];

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

const clampPeer = (n: number): number => Math.min(PEER_CLAMP[1], Math.max(PEER_CLAMP[0], n));

/** Peer multiples for every category, derived only from token-bearing, non-CEX snapshot protocols. */
export function peerStats(snapshot: Snapshot): { stats: PeerStat[]; globalMedian: number; byCategory: Map<string, PeerStat> } {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0 || p.category === 'CEX' || p.category === null) continue;
    const r = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(r) || r <= 0) continue;
    all.push(r);
    const list = ratios.get(p.category) ?? [];
    list.push(r);
    ratios.set(p.category, list);
  }
  const globalMedian = all.length > 0 ? median(all) : GLOBAL_PEER_FALLBACK;
  const byCategory = new Map<string, PeerStat>();
  const stats: PeerStat[] = [];
  for (const [category, list] of ratios) {
    const med = median(list);
    const applied = clampPeer((list.length * med + 8 * globalMedian) / (list.length + 8));
    const stat = { category, peer_count: list.length, median_multiple: Math.round(med * 1e4) / 1e4, applied_multiple: Math.round(applied * 1e4) / 1e4 };
    byCategory.set(category, stat);
    stats.push(stat);
  }
  stats.sort((a, b) => b.peer_count - a.peer_count || (a.category < b.category ? -1 : 1));
  return { stats, globalMedian, byCategory };
}

/** The multipliers and the implied value one protocol gets under `model` and its category peers. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants, peers?: { byCategory: Map<string, PeerStat>; globalMedian: number }): { implied: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null; peerMultiple: number; peerCount: number } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const agePart = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const breadthPart = 1 + 0.05 * Math.min(Math.max(protocol.chains.length - 1, 0), 4);
  const stat = protocol.category !== null && peers !== undefined ? peers.byCategory.get(protocol.category) : undefined;
  const peerCount = stat?.peer_count ?? 0;
  const compPart = 0.85 + 0.15 * (Math.min(peerCount, 8) / 8);
  const maturityMult = agePart * breadthPart * compPart;
  const peerMultiple = stat !== undefined ? stat.applied_multiple : clampPeer(peers?.globalMedian ?? model.base_multiple);
  const base = protocol.tvl_usd * peerMultiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult));
  return { implied, growthPct, growthMult, maturityMult, age, peerMultiple, peerCount };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const peers = peerStats(snapshot);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped. Never a replacement
  // for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const r = impliedValue(p, snapshot.as_of, model, peers);
    return { p, implied: r.implied, growthPct: r.growthPct, growthMult: r.growthMult, maturityMult: r.maturityMult, age: r.age, peerMultiple: r.peerMultiple };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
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
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: s.peerMultiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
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
 * A protocol's farm plan: seven concrete steps built from its own record — its category playbook,
 * its actual chains (a second-chain step when it has one), its TVL-tier capital, its age-based hold,
 * and a momentum caution when its 7-day TVL change is sharply negative. Never a hand-written list.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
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
  return steps.slice(0, 8);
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

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function tierOf(row: BoardRow, watchlist: Set<string>): RadarRow['tier'] {
  if (watchlist.has(row.slug)) return 'watchlist';
  return row.tvl_usd >= 25_000_000 ? 'early-near' : 'early-emerging';
}

/** A 0..100 dashboard score: log-scale TVL (55%), clamped 7d momentum (25%), readiness (20%). */
export function radarScore(row: BoardRow, maxLogTvl: number): number {
  const logTvl = Math.log10(Math.max(row.tvl_usd, 1));
  const tvlPart = Math.min(1, logTvl / Math.max(maxLogTvl, 1));
  const momPart = (Math.min(120, Math.max(-60, row.change_7d ?? 0)) + 60) / 180;
  const readyPart = Math.min(1, Math.max(0, (row.model.maturity_multiplier - 0.5) / 0.75));
  return Math.round(100 * (0.55 * tvlPart + 0.25 * momPart + 0.2 * readyPart));
}

export function radarRow(row: BoardRow, watchlist: Set<string>, maxLogTvl: number, peerCount: number): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    peer_multiple: row.model.base_multiple,
    peer_count: peerCount,
    tier: tierOf(row, watchlist),
    score: radarScore(row, maxLogTvl),
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const peers = peerStats(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const maxLogTvl = Math.max(...board.map((r) => Math.log10(Math.max(r.tvl_usd, 1))));
  const early = board.filter((r) => !watchlist.has(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map((r) => radarRow(r, watchlist, maxLogTvl, peers.byCategory.get(r.category ?? '')?.peer_count ?? 0)),
    live,
    peer_stats: peers.stats,
    global_peer_median: Math.round(peers.globalMedian * 1e4) / 1e4,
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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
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
