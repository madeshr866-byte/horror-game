import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyDoorsToNavGrid,
  findPath,
  getMapNavGrid,
} from '../../../shared/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ENTRY = path.resolve(__dirname, '../../dist/index.js');

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const yawTo = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

export function getPortConfig(fallbackPort) {
  const raw = Number(process.env.LIVE_TEST_PORT);
  const port = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallbackPort;
  return {
    port,
    wsUrl: `ws://127.0.0.1:${port}`,
    httpUrl: `http://127.0.0.1:${port}`,
  };
}

export async function isPortFree(port) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, '127.0.0.1');
  });
}

export async function findFreePort(startPort) {
  for (let p = startPort; p < startPort + 100; p += 1) {
    if (await isPortFree(p)) return p;
  }
  throw new Error(`No free port found starting at ${startPort}`);
}

export async function waitForServer(httpUrl, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await fetch(`${httpUrl}/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(120);
  }
  throw new Error(`Server did not respond on ${httpUrl}/health within ${timeoutMs} ms`);
}

/**
 * Waits until room.state.phase === targetPhase (e.g. 'countdown' -> 'playing').
 * Replaces fixed 400 ms sleeps across all live regression tests.
 */
export async function waitForPhase(room, targetPhase, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const current = room.state?.phase;
    if (current === targetPhase) {
      return Date.now() - start;
    }
    await sleep(50);
  }
  throw new Error(
    `Timed out waiting for phase '${targetPhase}' after ${timeoutMs} ms (current: '${room.state?.phase}')`,
  );
}

export function startServer(port, extraEnv = {}) {
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: extraEnv.NODE_ENV ?? 'development',
      ALLOWED_ORIGINS: extraEnv.ALLOWED_ORIGINS ?? '*',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logs = { stdout: '', stderr: '' };
  child.stdout?.on('data', (chunk) => {
    logs.stdout += chunk.toString();
  });
  child.stderr?.on('data', (chunk) => {
    logs.stderr += chunk.toString();
  });

  const onExit = () => {
    if (!child.killed && child.exitCode === null) {
      try {
        child.kill('SIGKILL');
      } catch {
        // already dead
      }
    }
  };
  process.once('exit', onExit);

  return { child, logs, cleanupListener: onExit };
}

export async function stopServer(handle) {
  if (!handle?.child) return;
  process.removeListener('exit', handle.cleanupListener);
  const { child } = handle;
  if (child.exitCode !== null || child.signalCode !== null) return;

  await new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    child.once('exit', done);
    try {
      child.kill('SIGTERM');
    } catch {
      done();
      return;
    }
    setTimeout(() => {
      if (!settled) {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }, 1200).unref();
    setTimeout(done, 2000).unref();
  });
}

const DEFAULT_SERVER_MESSAGES = [
  'game:audioCue',
  'game:doorUpdated',
  'game:interactionFeedback',
  'game:playerCaught',
  'game:playerDowned',
  'game:playerRevived',
  'game:playerEscaped',
  'game:scentPulse',
  'game:countdown',
  'game:started',
  'game:matchEnded',
  'game:returnedToLobby',
  'lobby:chatMessage',
  'room:error',
  'room:kicked',
];

export function registerNoopHandlers(room, overrides = {}) {
  for (const msg of DEFAULT_SERVER_MESSAGES) {
    room.onMessage(msg, overrides[msg] ?? (() => {}));
  }
}

export function getDoorEntries(room, map, treatClosedAsOpen = false) {
  return map.doors.map((door) => {
    const s = room.state.doors.get(door.id)?.state;
    if (s === 'open') return { door, state: 'open' };
    if (s === 'locked') return { door, state: 'locked' };
    return { door, state: treatClosedAsOpen ? 'open' : 'closed' };
  });
}

export async function moveBotAlongPath(room, map, targetPos, opts = {}) {
  const {
    stopDist = 0.9,
    maxMs = 30000,
    sprint = true,
    seqStart = 1,
    openDoors = true,
    stopIfNotAlive = false,
    onTick,
  } = opts;
  const baseGrid = getMapNavGrid(map.id);
  const start = Date.now();
  let seq = seqStart;
  let path = [];
  let lastPlan = 0;
  const doorCooldown = new Map();

  while (Date.now() - start < maxMs) {
    const me = room.state.players.get(room.sessionId);
    if (!me) throw new Error('Bot player missing from state');
    if (me.status === 'escaped') return seq;
    if (stopIfNotAlive && me.status !== 'alive') return seq;

    const distGoal = Math.hypot(targetPos.x - me.x, targetPos.z - me.z);
    if (distGoal <= stopDist) {
      room.send('game:input', {
        seq: seq++,
        moveForward: 0,
        moveRight: 0,
        yaw: me.yaw,
        pitch: 0,
        sprint: false,
        crouch: false,
      });
      return seq;
    }

    if (openDoors) {
      for (const door of map.doors) {
        const st = room.state.doors.get(door.id)?.state;
        if (st !== 'closed') continue;
        const dDoor = Math.hypot(door.position.x - me.x, door.position.z - me.z);
        if (dDoor <= 1.95 && Date.now() - (doorCooldown.get(door.id) ?? 0) > 1200) {
          doorCooldown.set(door.id, Date.now());
          room.send('game:interact', { targetId: door.id });
          await sleep(160);
        }
      }
    }

    if (Date.now() - lastPlan > 420 || path.length === 0) {
      const grid = applyDoorsToNavGrid(
        baseGrid,
        getDoorEntries(room, map, openDoors),
        me.role === 'granny' ? 'granny' : 'survivor',
      );
      path = findPath(grid, { x: me.x, z: me.z }, targetPos, true);
      lastPlan = Date.now();
    }

    while (path.length > 1 && Math.hypot(path[0].x - me.x, path[0].z - me.z) < 0.55) {
      path.shift();
    }
    const steer = path[0] ?? targetPos;
    room.send('game:input', {
      seq: seq++,
      moveForward: 1,
      moveRight: 0,
      yaw: yawTo({ x: me.x, z: me.z }, steer),
      pitch: 0,
      sprint,
      crouch: false,
    });
    onTick?.(me, room.state.aiGranny);
    await sleep(60);
  }

  if (stopIfNotAlive) return seq;
  const me = room.state.players.get(room.sessionId);
  throw new Error(
    `Bot timed out moving from (${me?.x.toFixed(2)}, ${me?.z.toFixed(2)}) to (${targetPos.x.toFixed(2)}, ${targetPos.z.toFixed(2)})`,
  );
}
