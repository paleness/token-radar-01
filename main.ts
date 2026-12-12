// Token Launch Radar — entrypoint (Node 22, standard library only, no build step).
//
// Pipeline: locate the sealed DefiLlama snapshot, parse it, score every clean pre-token
// protocol with the radar-3 model in lib/model.ts, refuse the board if the model's
// own gate complains, then emit board.json + data.js + dashboard + screenshots and
// finally dossier.json (written last, because the scorer rebuilds and compares it).
//
// Usage: node main.ts [--input <snapshot.json|dir>] [--output <dir>]
// Without --output, MAKEFUN_OUTPUT_DIR wins, and /output is the last resort.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const startedAt = Date.now();

function fail(message: string, code: number): never {
  process.stderr.write(`radar: ${message}\n`);
  process.exit(code);
}

/** Read a `--flag value` or `--flag=value` option; `fallback` when absent. */
function option(flag: string, fallback: string): string {
  const argv = process.argv.slice(2);
  const eq = argv.find((a) => a.startsWith(`${flag}=`));
  if (eq !== undefined) return eq.slice(flag.length + 1);
  const at = argv.indexOf(flag);
  return at >= 0 && argv[at + 1] !== undefined ? argv[at + 1]! : fallback;
}

// --- resolve the snapshot path: a .json file directly, or a directory holding one
const inputGiven = option('--input', '/input');
const snapshotPath = inputGiven.endsWith('.json') ? inputGiven : join(inputGiven, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  fail(`no snapshot found at ${snapshotPath} — pass --input <file|dir> or mount the sealed input`, 2);
}

// --- score the board and let the model veto its own output before anything is written
const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const veto = boardIssue(board, snapshot);
if (veto !== null) fail(`model gate refused the board: ${veto}`, 1);

// --- emit the scored artefacts
const outDir = option('--output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), JSON.stringify({ rows: board }) + '\n');
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

/** Mirror a folder's plain files into the output tree; returns the names copied. */
function mirror(folder: string, destName: string): string[] {
  const src = join(repoRoot, folder);
  if (!existsSync(src)) return [];
  const dest = join(outDir, destName);
  mkdirSync(dest, { recursive: true });
  const done: string[] = [];
  for (const entry of readdirSync(src).sort()) {
    if (entry.startsWith('.')) continue;
    const full = join(src, entry);
    if (statSync(full).isFile()) {
      copyFileSync(full, join(dest, entry));
      done.push(entry);
    }
  }
  return done;
}

mirror('dashboard', 'dashboard');
const shotsCopied = mirror('screenshots', 'screenshots');

// --- the handover needs exactly the board, a detail view and a filtered view
const SHOT_NAME_OK = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
if (shotsCopied.length < 3) {
  fail(`screenshots/ gave ${shotsCopied.length} image(s); three are required (board, detail, filtered)`, 1);
}
for (const name of shotsCopied) {
  if (!SHOT_NAME_OK.test(name)) fail(`screenshots/${name}: keep names to letters, digits and . _ - (max 128 chars)`, 1);
}

// --- dossier last, under the reference caps the scorer enforces
const dossierCaps = {
  text_max_bytes: 64 * 1024,
  screenshots: { max: 4, max_bytes: 512 * 1024 },
  dashboard: { max_files: 400, max_bytes: 4 * 1024 * 1024 },
};
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, dossierCaps));

// --- human-readable run summary, top of the board first
const top = board.slice(0, 3).map((r) => r.name).join(', ');
process.stdout.write(
  [
    `radar: snapshot ${basename(snapshotPath)} — ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} watchlisted`,
    `radar: ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside); top: ${top}`,
    `radar: wrote board.json, data.js, dashboard/, screenshots/ (${shotsCopied.length}) and dossier.json to ${outDir} in ${Date.now() - startedAt} ms`,
    '',
  ].join('\n'),
);
