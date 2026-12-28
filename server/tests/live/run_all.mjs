/**
 * Unified live regression test runner (`npm run test:live`).
 * Runs each script sequentially on its own free port inside an isolated process group,
 * enforces a per-script timeout, reaps any lingering child processes, prints a pass/fail
 * summary table, and exits non-zero if any script fails.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findFreePort, isPortFree, sleep } from './helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const LIVE_TESTS = [
  { name: 'netcode (M1)', file: 'verify_netcode.mjs', timeoutMs: 60000 },
  { name: 'ai_fsm_attack (M2)', file: 'verify_m2_live.mjs', timeoutMs: 90000 },
  { name: 'doors_hide_apt (M3)', file: 'verify_m3_live.mjs', timeoutMs: 90000 },
  { name: 'audio_flashlight (M4)', file: 'verify_m4_live.mjs', timeoutMs: 60000 },
  { name: 'abilities_traps_timer (M5)', file: 'verify_m5_live.mjs', timeoutMs: 120000 },
  { name: 'door_lock (M6)', file: 'verify_m6_live.mjs', timeoutMs: 70000 },
  { name: 'security_reconnect (M7)', file: 'verify_m7_live.mjs', timeoutMs: 90000 },
  { name: 'edge_and_proxy (M7)', file: 'verify_m7_edge_and_proxy.mjs', timeoutMs: 90000 },
  { name: 'apartment_chase (M10)', file: 'verify_apartment_chase.mjs', timeoutMs: 60000 },
  { name: 'house_escape_hide (M8a)', file: 'verify_house_live.mjs', timeoutMs: 100000 },
  { name: 'house_chase (M10)', file: 'verify_house_chase.mjs', timeoutMs: 60000 },
  { name: 'forest_escape_hide (M8b)', file: 'verify_forest_live.mjs', timeoutMs: 120000 },
  { name: 'forest_chase (M8b)', file: 'verify_forest_chase.mjs', timeoutMs: 80000 },
  { name: 'office_escape_hide (M8c)', file: 'verify_office_live.mjs', timeoutMs: 120000 },
  { name: 'office_chase <=1.5s (M8c)', file: 'verify_office_chase.mjs', timeoutMs: 80000 },
  { name: 'match_flow_rematch (M9)', file: 'verify_m9_live.mjs', timeoutMs: 90000 },
  { name: 'telemetry_matches (M10)', file: 'verify_m10_telemetry.mjs', timeoutMs: 80000 },
  { name: 'mobile_solo_reconnect (M10)', file: 'verify_m10_mobile_live.mjs', timeoutMs: 80000 },
];

async function killProcessGroup(child) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // already gone
  }
  await sleep(300);
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // already gone
  }
}

async function runSingle(spec, port) {
  const fullPath = path.join(__dirname, spec.file);
  const start = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [fullPath], {
      env: { ...process.env, LIVE_TEST_PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => {
      out += d.toString();
    });
    child.stderr.on('data', (d) => {
      err += d.toString();
    });

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      void killProcessGroup(child);
    }, spec.timeoutMs);

    child.once('close', async (code, signal) => {
      clearTimeout(timer);
      await killProcessGroup(child);
      const durationSec = ((Date.now() - start) / 1000).toFixed(2);
      const portClean = await isPortFree(port);
      const passed = !timedOut && code === 0 && portClean;
      let note = '';
      if (timedOut) {
        note = `TIMEOUT (${spec.timeoutMs / 1000}s)`;
      } else if (code !== 0) {
        const lastLine = (err || out)
          .trim()
          .split('\n')
          .filter(Boolean)
          .slice(-2)
          .join(' | ');
        note = `exit=${code ?? signal} ${lastLine}`.slice(0, 110);
      } else if (!portClean) {
        note = `PORT ${port} STILL BOUND`;
      } else {
        const lastPass = out
          .trim()
          .split('\n')
          .filter((l) => l.startsWith('PASS') || l.startsWith('INFO') || l.includes('PASSED'))
          .slice(-1)[0];
        note = (lastPass ?? 'OK').slice(0, 72);
      }
      resolve({
        name: spec.name,
        file: spec.file,
        port,
        status: passed ? 'PASS' : 'FAIL',
        durationSec,
        note,
        rawOut: out,
        rawErr: err,
      });
    });
  });
}

async function main() {
  const suiteStart = Date.now();
  const results = [];
  let nextPort = 2610;

  for (const spec of LIVE_TESTS) {
    const port = await findFreePort(nextPort);
    nextPort = port + 1;
    process.stdout.write(`Running ${spec.name} on :${port}... `);
    const res = await runSingle(spec, port);
    console.log(`${res.status} (${res.durationSec}s)`);
    if (res.status === 'FAIL') {
      console.error(`--- ${spec.file} stderr/stdout ---\n${res.rawErr}\n${res.rawOut}\n---`);
    }
    results.push(res);
  }

  const totalSec = ((Date.now() - suiteStart) / 1000).toFixed(2);
  console.log('\n=== LIVE REGRESSION SUITE RESULTS ===');
  console.table(
    results.map((r) => ({
      test: r.name,
      port: r.port,
      status: r.status,
      timeSec: Number(r.durationSec),
      note: r.note,
    })),
  );
  const failed = results.filter((r) => r.status !== 'PASS');
  console.log(
    `Summary: ${results.length - failed.length}/${results.length} passed in ${totalSec}s`,
  );

  // Confirm zero allocated test ports remain bound.
  for (const r of results) {
    if (!(await isPortFree(r.port))) {
      console.error(`ERROR: Port ${r.port} still occupied after suite finished.`);
      process.exit(1);
    }
  }
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('LIVE SUITE RUNNER ERROR:', err);
  process.exit(1);
});
