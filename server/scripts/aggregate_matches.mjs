/**
 * Aggregates playtest match summaries from:
 *   - `--file <path>`: JSON array, `/matches` response object, or JSONL server log containing `event: "match_summary"`
 *   - `--url <http://.../matches>` (optional `--token <METRICS_TOKEN>`)
 *   - stdin (when neither `--file` nor `--url` is provided)
 */
import fs from 'node:fs/promises';
import { aggregateMatchSummaries } from '../dist/monitoring/matchHistory.js';

function parseArgs(argv) {
  const opts = { file: '', url: '', token: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--file' && argv[i + 1]) {
      opts.file = argv[++i];
    } else if (a === '--url' && argv[i + 1]) {
      opts.url = argv[++i];
    } else if (a === '--token' && argv[i + 1]) {
      opts.token = argv[++i];
    }
  }
  return opts;
}

function extractSummariesFromText(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed.filter((x) => !x?.solo);
    if (parsed && Array.isArray(parsed.matches)) return parsed.matches.filter((x) => !x?.solo);
    if (parsed && parsed.mapId && parsed.counts) return parsed.solo ? [] : [parsed];
  } catch {
    // Fall through to JSONL parsing (structured server logs)
  }
  const out = [];
  for (const line of trimmed.split('\n')) {
    const l = line.trim();
    if (!l.startsWith('{')) continue;
    try {
      const obj = JSON.parse(l);
      if (obj?.solo === true) continue;
      if (obj?.event === 'match_summary' && obj.mapId && obj.counts) {
        out.push(obj);
      } else if (obj?.mapId && obj.counts && typeof obj.durationSec === 'number') {
        out.push(obj);
      }
    } catch {
      // skip malformed lines
    }
  }
  return out;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  let raw = '';

  if (opts.url) {
    const headers = {};
    if (opts.token) {
      headers.Authorization = `Bearer ${opts.token}`;
    }
    const res = await fetch(opts.url, { headers });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${opts.url}`);
    }
    raw = await res.text();
  } else if (opts.file) {
    raw = await fs.readFile(opts.file, 'utf8');
  } else {
    raw = await readStdin();
  }

  const summaries = extractSummariesFromText(raw);
  const report = aggregateMatchSummaries(summaries);
  const pct = (n) => (n === null ? 'n/a' : `${Math.round(n * 100)}%`);

  console.log('=== PLAYTEST MATCH AGGREGATE ===');
  console.log(
    `Total matches: ${report.totalMatches} | Survivor win rate: ${pct(report.overallSurvivorWinRate)} | Avg duration: ${report.overallAvgDurationSec}s | Avg catches: ${report.overallAvgCatches} | Hide success: ${pct(report.overallHideSuccessRate)}`,
  );

  const rows = Object.entries(report.byMap).map(([mapId, s]) => ({
    map: mapId,
    matches: s.matches,
    survivorWinRate: pct(s.survivorWinRate),
    avgDurationSec: s.avgDurationSec,
    avgCatches: s.avgCatches,
    hideEnters: s.totalHideEnters,
    hideReveals: s.totalHideReveals,
    hideSuccessRate: pct(s.hideSuccessRate),
  }));
  if (rows.length > 0) {
    console.table(rows);
  } else {
    console.log('No match summaries found.');
  }
}

main().catch((err) => {
  console.error('AGGREGATE FAILED:', err);
  process.exit(1);
});
