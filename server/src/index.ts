import http from 'node:http';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import {
  MAP_SUMMARIES,
  PROTOCOL_VERSION,
  ROOM_NAME,
  type RoomLookupError,
  isValidRoomCodeFormat,
} from '@escape/shared';
import cors from 'cors';
import express from 'express';
import {
  ALLOWED_ORIGINS,
  IS_PRODUCTION,
  LOOKUP_RATE_LIMIT_PER_MIN,
  MAX_ROOMS,
  METRICS_TOKEN,
  SERVER_PORT,
  TRUST_PROXY,
  isOriginAllowed,
  resolveClientIpFromHeaders,
} from './config.js';
import { roomCodeStore } from './game/roomCodeStore.js';
import { logger } from './monitoring/logger.js';
import { MAX_MATCH_HISTORY, aggregateMatchSummaries, matchHistory } from './monitoring/matchHistory.js';
import { serverMetrics } from './monitoring/metrics.js';
import { EscapeRoom } from './rooms/EscapeRoom.js';
import { SlidingWindowRateLimiter } from './security/rateLimiter.js';

const app = express();
app.set('trust proxy', TRUST_PROXY);

app.use(
  cors({
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) {
        callback(null, true);
      } else {
        logger.warn('cors_origin_rejected', { origin });
        callback(null, false);
      }
    },
    methods: ['GET', 'POST', 'OPTIONS'],
  }),
);
app.use(express.json({ limit: '64kb' }));

const lookupRateLimiter = new SlidingWindowRateLimiter(LOOKUP_RATE_LIMIT_PER_MIN, 60_000);

function getClientIp(req: express.Request): string {
  return resolveClientIpFromHeaders(req.headers, req.socket.remoteAddress ?? req.ip);
}

// Explicit origin guard for REST APIs (also handles clients ignoring missing CORS header)
app.use((req, res, next) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  if (origin && !isOriginAllowed(origin)) {
    res.status(403).json({ error: 'Origin not allowed.', code: 'ORIGIN_FORBIDDEN' });
    return;
  }
  next();
});

app.get('/health', (_req, res) => {
  const snap = serverMetrics.getSnapshot();
  res.json({
    status: 'ok',
    protocolVersion: PROTOCOL_VERSION,
    uptimeSec: snap.uptimeSec,
    roomCount: snap.rooms,
    rooms: snap.rooms,
    players: snap.players,
    maxRooms: MAX_ROOMS,
  });
});

app.get('/metrics', (_req, res) => {
  res.json(serverMetrics.getSnapshot());
});

app.get('/matches', (req, res) => {
  if (METRICS_TOKEN.length > 0) {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const headerTok = typeof req.headers['x-metrics-token'] === 'string' ? req.headers['x-metrics-token'].trim() : '';
    const queryTok = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const supplied = bearer || headerTok || queryTok;
    if (supplied !== METRICS_TOKEN) {
      res.status(401).json({ error: 'Unauthorized', code: 'INVALID_TOKEN' });
      return;
    }
  } else if (IS_PRODUCTION) {
    res.status(403).json({ error: 'Match history requires METRICS_TOKEN in production.', code: 'DISABLED' });
    return;
  }

  const matches = matchHistory.getAll();
  res.json({
    count: matches.length,
    maxHistory: MAX_MATCH_HISTORY,
    matches,
    aggregate: aggregateMatchSummaries(matches),
  });
});

app.get('/api/maps', (_req, res) => {
  res.json(MAP_SUMMARIES);
});

app.get('/api/rooms/by-code/:code', (req, res) => {
  const ip = getClientIp(req);
  if (!lookupRateLimiter.allow(ip)) {
    logger.warn('room_lookup_rate_limited', { ip });
    const errorPayload: RoomLookupError = {
      error: 'Too many room lookup attempts. Please wait a moment.',
      code: 'RATE_LIMITED',
    };
    res.status(429).json(errorPayload);
    return;
  }

  const code = req.params.code;
  if (!isValidRoomCodeFormat(code)) {
    const errorPayload: RoomLookupError = {
      error: 'Invalid room code format. Enter the 6-character code.',
      code: 'INVALID_CODE',
    };
    res.status(400).json(errorPayload);
    return;
  }

  const entry = roomCodeStore.findByCode(code);
  if (!entry || entry.solo) {
    const errorPayload: RoomLookupError = {
      error: 'Room not found. Check the room code and try again.',
      code: 'ROOM_NOT_FOUND',
    };
    res.status(404).json(errorPayload);
    return;
  }

  if (entry.phase !== 'lobby') {
    const errorPayload: RoomLookupError = {
      error: 'That match has already started.',
      code: 'GAME_STARTED',
    };
    res.status(409).json(errorPayload);
    return;
  }

  if (entry.playerCount >= entry.maxPlayers) {
    const errorPayload: RoomLookupError = {
      error: 'That room is already full.',
      code: 'ROOM_FULL',
    };
    res.status(409).json(errorPayload);
    return;
  }

  res.json(entry);
});

const httpServer = http.createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({
    server: httpServer,
    verifyClient: (info, callback) => {
      const origin = info.origin;
      if (isOriginAllowed(origin)) {
        callback(true);
      } else {
        logger.warn('ws_origin_rejected', { origin });
        callback(false, 403, 'Origin not allowed');
      }
    },
  }),
});

gameServer.define(ROOM_NAME, EscapeRoom);

// Wrap HTTP request listeners installed by Colyseus attachMatchMakingRoutes() so
// /matchmake/* endpoints strictly enforce ALLOWED_ORIGINS just like Express routes.
const MAX_MATCHMAKE_BODY_BYTES = 16 * 1024;
const existingRequestListeners = httpServer.listeners('request').slice(0) as Array<
  (req: http.IncomingMessage, res: http.ServerResponse) => void
>;
httpServer.removeAllListeners('request');
httpServer.on('request', (req, res) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  if (origin && !isOriginAllowed(origin)) {
    logger.warn('http_origin_rejected', { origin, url: req.url });
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Origin not allowed.', code: 'ORIGIN_FORBIDDEN' }));
    return;
  }
  // Colyseus buffers /matchmake bodies without any limit, so cap them here.
  // Same test Colyseus uses to route, so no URL reaches it uncapped.
  if (req.url?.includes('/matchmake')) {
    if (Number(req.headers['content-length'] ?? 0) > MAX_MATCHMAKE_BODY_BYTES) {
      res.writeHead(413, { Connection: 'close' });
      res.end();
      return;
    }
    let received = 0;
    req.on('data', (chunk: Buffer) => {
      received += chunk.length;
      if (received > MAX_MATCHMAKE_BODY_BYTES) req.destroy();
    });
  }
  for (const listener of existingRequestListeners) {
    listener.call(httpServer, req, res);
  }
});

// Periodic status log & limiter pruning (unref so clean exit works)
const statusInterval = setInterval(() => {
  lookupRateLimiter.prune();
  const snap = serverMetrics.getSnapshot();
  logger.info('server_status', {
    rooms: snap.rooms,
    players: snap.players,
    activeMatches: snap.activeMatches,
    avgTickMs: snap.avgTickMs,
    maxTickMs: snap.maxTickMs,
    slowTicks: snap.slowTicks,
    rssMb: snap.memory.rssMb,
    heapUsedMb: snap.memory.heapUsedMb,
  });
}, 60_000);
statusInterval.unref();

httpServer.listen(SERVER_PORT, () => {
  logger.info('server_started', {
    port: SERVER_PORT,
    nodeEnv: process.env.NODE_ENV ?? 'development',
    production: IS_PRODUCTION,
    protocolVersion: PROTOCOL_VERSION,
    allowedOrigins: ALLOWED_ORIGINS,
    maxRooms: MAX_ROOMS,
    trustProxy: TRUST_PROXY,
  });
});
