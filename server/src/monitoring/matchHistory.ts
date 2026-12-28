import type { MapId, MatchSummaryRecord } from '@escape/shared';

export const MAX_MATCH_HISTORY = 50;

export interface MapAggregateStats {
  matches: number;
  survivorWins: number;
  grannyWins: number;
  survivorWinRate: number;
  avgDurationSec: number;
  avgCatches: number;
  totalHideEnters: number;
  totalHideReveals: number;
  hideSuccessRate: number | null;
}

export interface AggregateMatchReport {
  totalMatches: number;
  overallSurvivorWinRate: number;
  overallAvgDurationSec: number;
  overallAvgCatches: number;
  overallHideSuccessRate: number | null;
  byMap: Partial<Record<MapId, MapAggregateStats>>;
}

export function aggregateMatchSummaries(
  matches: readonly MatchSummaryRecord[],
): AggregateMatchReport {
  const byMapAccum = new Map<
    MapId,
    {
      matches: number;
      survivorWins: number;
      grannyWins: number;
      durationSum: number;
      catchesSum: number;
      hideEnters: number;
      hideReveals: number;
    }
  >();

  let total = 0;
  let totalSurvWins = 0;
  let totalDuration = 0;
  let totalCatches = 0;
  let totalHideEnters = 0;
  let totalHideReveals = 0;

  for (const m of matches) {
    if (m.solo === true) continue;
    total += 1;
    let bucket = byMapAccum.get(m.mapId);
    if (!bucket) {
      bucket = {
        matches: 0,
        survivorWins: 0,
        grannyWins: 0,
        durationSum: 0,
        catchesSum: 0,
        hideEnters: 0,
        hideReveals: 0,
      };
      byMapAccum.set(m.mapId, bucket);
    }
    bucket.matches += 1;
    if (m.winner === 'survivors') {
      bucket.survivorWins += 1;
      totalSurvWins += 1;
    } else if (m.winner === 'granny') {
      bucket.grannyWins += 1;
    }
    bucket.durationSum += m.durationSec;
    bucket.catchesSum += m.counts.catches;
    bucket.hideEnters += m.counts.hideEnters;
    bucket.hideReveals += m.counts.hideReveals;

    totalDuration += m.durationSec;
    totalCatches += m.counts.catches;
    totalHideEnters += m.counts.hideEnters;
    totalHideReveals += m.counts.hideReveals;
  }

  const round2 = (n: number): number => Math.round(n * 100) / 100;
  const byMap: Partial<Record<MapId, MapAggregateStats>> = {};
  for (const [mapId, b] of byMapAccum.entries()) {
    byMap[mapId] = {
      matches: b.matches,
      survivorWins: b.survivorWins,
      grannyWins: b.grannyWins,
      survivorWinRate: round2(b.survivorWins / b.matches),
      avgDurationSec: round2(b.durationSum / b.matches),
      avgCatches: round2(b.catchesSum / b.matches),
      totalHideEnters: b.hideEnters,
      totalHideReveals: b.hideReveals,
      hideSuccessRate:
        b.hideEnters > 0
          ? round2(Math.max(0, 1 - b.hideReveals / b.hideEnters))
          : null,
    };
  }

  return {
    totalMatches: total,
    overallSurvivorWinRate: total > 0 ? round2(totalSurvWins / total) : 0,
    overallAvgDurationSec: total > 0 ? round2(totalDuration / total) : 0,
    overallAvgCatches: total > 0 ? round2(totalCatches / total) : 0,
    overallHideSuccessRate:
      totalHideEnters > 0
        ? round2(Math.max(0, 1 - totalHideReveals / totalHideEnters))
        : null,
    byMap,
  };
}

class MatchHistoryStore {
  private readonly records: MatchSummaryRecord[] = [];

  record(summary: MatchSummaryRecord): void {
    this.records.push(summary);
    while (this.records.length > MAX_MATCH_HISTORY) {
      this.records.shift();
    }
  }

  getAll(): readonly MatchSummaryRecord[] {
    return this.records.slice();
  }

  clear(): void {
    this.records.length = 0;
  }
}

export const matchHistory = new MatchHistoryStore();
