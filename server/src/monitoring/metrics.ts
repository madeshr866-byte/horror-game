import { PROTOCOL_VERSION, TICK_BUDGET_MS } from '@escape/shared';
import { roomCodeStore } from '../game/roomCodeStore.js';
import { logger } from './logger.js';

const MAX_TICK_SAMPLES = 400;

class ServerMetrics {
  private readonly tickSamplesMs: number[] = [];
  private maxTickMs = 0;
  private slowTickCount = 0;
  private totalTicks = 0;
  private readonly startedAtMs = Date.now();
  private readonly roomCreatedByIp = new Map<string, number>();

  recordTick(roomId: string, roomCode: string, durationMs: number): void {
    this.totalTicks += 1;
    this.tickSamplesMs.push(durationMs);
    if (this.tickSamplesMs.length > MAX_TICK_SAMPLES) {
      this.tickSamplesMs.shift();
    }
    if (durationMs > this.maxTickMs) {
      this.maxTickMs = durationMs;
    }
    if (durationMs > TICK_BUDGET_MS) {
      this.slowTickCount += 1;
      logger.warn('tick_budget_exceeded', {
        roomId,
        roomCode,
        durationMs: Math.round(durationMs * 100) / 100,
        budgetMs: TICK_BUDGET_MS,
      });
    }
  }

  trackRoomCreated(ip: string): void {
    this.roomCreatedByIp.set(ip, (this.roomCreatedByIp.get(ip) ?? 0) + 1);
  }

  trackRoomDisposed(ip: string): void {
    const next = (this.roomCreatedByIp.get(ip) ?? 1) - 1;
    if (next <= 0) this.roomCreatedByIp.delete(ip);
    else this.roomCreatedByIp.set(ip, next);
  }

  getActiveRoomsForIp(ip: string): number {
    return this.roomCreatedByIp.get(ip) ?? 0;
  }

  getSnapshot(): {
    protocolVersion: string;
    uptimeSec: number;
    rooms: number;
    players: number;
    activeMatches: number;
    totalTicks: number;
    avgTickMs: number;
    maxTickMs: number;
    slowTicks: number;
    memory: {
      rssMb: number;
      heapUsedMb: number;
      heapTotalMb: number;
    };
  } {
    const allRooms = roomCodeStore.listAll();
    const players = allRooms.reduce((sum, r) => sum + r.playerCount, 0);
    const activeMatches = allRooms.filter((r) => r.phase === 'playing').length;
    const avgTickMs =
      this.tickSamplesMs.length > 0
        ? this.tickSamplesMs.reduce((a, b) => a + b, 0) / this.tickSamplesMs.length
        : 0;
    const mem = process.memoryUsage();
    const toMb = (bytes: number): number => Math.round((bytes / (1024 * 1024)) * 100) / 100;

    return {
      protocolVersion: PROTOCOL_VERSION,
      uptimeSec: Math.round((Date.now() - this.startedAtMs) / 1000),
      rooms: allRooms.length,
      players,
      activeMatches,
      totalTicks: this.totalTicks,
      avgTickMs: Math.round(avgTickMs * 1000) / 1000,
      maxTickMs: Math.round(this.maxTickMs * 1000) / 1000,
      slowTicks: this.slowTickCount,
      memory: {
        rssMb: toMb(mem.rss),
        heapUsedMb: toMb(mem.heapUsed),
        heapTotalMb: toMb(mem.heapTotal),
      },
    };
  }
}

export const serverMetrics = new ServerMetrics();
