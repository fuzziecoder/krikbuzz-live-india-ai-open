import type { Ball, PredictionBucket } from '../shared/types';

const BUCKETS: readonly PredictionBucket[] = ['0-5', '6-10', '11+'];

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * Pure prediction scorer: exact bucket = 10, adjacent bucket = 3, otherwise 0.
 */
export function scorePrediction(bucket: PredictionBucket, actualRuns: number): number {
  const actualBucket = bucketForRuns(actualRuns);
  const predictedIdx = BUCKETS.indexOf(bucket);
  const actualIdx = BUCKETS.indexOf(actualBucket);
  const diff = Math.abs(predictedIdx - actualIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

/**
 * Returns the currently active innings & over, and the next predictable over (N + 1).
 * Window for over N+1 opens when over N starts and locks when the first ball of N+1 is bowled.
 */
export function getPredictionWindow(balls: readonly Ball[]): {
  innings: 1 | 2;
  currentOver: number;
  openOver: number;
} {
  if (balls.length === 0) {
    return { innings: 1, currentOver: -1, openOver: 0 };
  }
  const last = balls[balls.length - 1];
  return {
    innings: last.innings,
    currentOver: last.over_num,
    openOver: last.over_num + 1,
  };
}

export function computeOverRuns(balls: readonly Ball[], innings: 1 | 2, overNum: number): number {
  let total = 0;
  for (const b of balls) {
    if (b.innings === innings && b.over_num === overNum) {
      const isWideOrNb = b.extra_type === 'wide' || b.extra_type === 'noball';
      const extras = isWideOrNb ? Math.max(1, b.runs_extras) : b.runs_extras;
      total += b.runs_bat + extras;
    }
  }
  return total;
}
