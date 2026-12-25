import type { Ball, BatterStats, BowlerStats, Scoreboard } from '../shared/types';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInCurrentOver = legalBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

function isLegalDelivery(ball: Ball): boolean {
  return ball.extra_type !== 'wide' && ball.extra_type !== 'noball';
}

function isRunOut(wicketKind: string | null): boolean {
  return wicketKind === 'runout' || wicketKind === 'run_out';
}

/**
 * Resolves each ball's effective cycle: uses `ball.cycle` when present,
 * or infers a new cycle whenever innings 1 restarts after innings 2.
 */
function withResolvedCycles(balls: readonly Ball[]): Array<{ ball: Ball; cycle: number }> {
  const ordered = [...balls].sort((a, b) => a.seq - b.seq);
  let inferredCycle = 1;
  let prevInnings: number | null = null;

  return ordered.map((ball) => {
    if (prevInnings === 2 && ball.innings === 1) {
      inferredCycle += 1;
    }
    prevInnings = ball.innings;
    return {
      ball,
      cycle: ball.cycle ?? inferredCycle,
    };
  });
}

/**
 * Selects only the balls belonging to the current cycle and current innings
 * (determined by the latest ball).
 */
export function selectCurrentInningsBalls(balls: readonly Ball[]): Ball[] {
  if (balls.length === 0) return [];
  const resolved = withResolvedCycles(balls);
  const latest = resolved[resolved.length - 1];
  return resolved
    .filter((item) => item.cycle === latest.cycle && item.ball.innings === latest.ball.innings)
    .map((item) => item.ball);
}

function computeRunsForBalls(balls: readonly Ball[]): number {
  let runs = 0;
  for (const ball of balls) {
    const isWide = ball.extra_type === 'wide';
    const isNoBall = ball.extra_type === 'noball';
    const extras = isWide || isNoBall ? Math.max(1, ball.runs_extras) : ball.runs_extras;
    runs += ball.runs_bat + extras;
  }
  return runs;
}

/**
 * Pure scoreboard computation from an ordered list of balls, scoped to the current cycle and innings.
 *
 * Cricket scoring rules applied:
 * - A wide or no-ball adds at least 1 extra plus any runs scored off it, and is NOT a legal ball.
 * - A wide is NOT a ball faced by the batter; a no-ball IS a ball faced.
 * - Byes and leg-byes are extras and legal balls, and are NOT charged to the bowler's runs conceded.
 * - A wicket off a no-ball or wide does NOT count except a run out (which is not credited to the bowler).
 */
export function computeScoreboard(balls: readonly Ball[]): Scoreboard {
  if (balls.length === 0) {
    return {
      cycle: 1,
      innings: 1,
      lastSeq: 0,
      target: null,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overs: '0.0',
      runRate: 0,
      batters: [],
      bowlers: [],
      currentOver: [],
    };
  }

  const resolved = withResolvedCycles(balls);
  const latest = resolved[resolved.length - 1];
  const activeCycle = latest.cycle;
  const activeInnings = latest.ball.innings;
  const inningsBalls = resolved
    .filter((item) => item.cycle === activeCycle && item.ball.innings === activeInnings)
    .map((item) => item.ball);

  let target: number | null = null;
  if (activeInnings === 2) {
    const innings1Balls = resolved
      .filter((item) => item.cycle === activeCycle && item.ball.innings === 1)
      .map((item) => item.ball);
    target = computeRunsForBalls(innings1Balls);
  }

  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;

  const batterMap = new Map<string, Omit<BatterStats, 'strikeRate'>>();
  const bowlerMap = new Map<string, { name: string; legalBalls: number; runsConceded: number; wickets: number }>();

  const getBatter = (name: string) => {
    let entry = batterMap.get(name);
    if (!entry) {
      entry = { name, runs: 0, ballsFaced: 0, fours: 0, sixes: 0, out: false };
      batterMap.set(name, entry);
    }
    return entry;
  };

  const getBowler = (name: string) => {
    let entry = bowlerMap.get(name);
    if (!entry) {
      entry = { name, legalBalls: 0, runsConceded: 0, wickets: 0 };
      bowlerMap.set(name, entry);
    }
    return entry;
  };

  for (const ball of inningsBalls) {
    const legal = isLegalDelivery(ball);
    const isWide = ball.extra_type === 'wide';
    const isNoBall = ball.extra_type === 'noball';
    const isByeOrLegBye = ball.extra_type === 'bye' || ball.extra_type === 'legbye';

    // Wide or no-ball always adds at least 1 extra plus any runs scored off it.
    const extras = isWide || isNoBall ? Math.max(1, ball.runs_extras) : ball.runs_extras;
    const batRuns = isWide ? 0 : ball.runs_bat;
    const ballTotalRuns = (isWide ? ball.runs_bat : 0) + batRuns + extras;

    totalRuns += ballTotalRuns;
    if (legal) {
      legalBalls += 1;
    }

    const batter = getBatter(ball.batter);
    getBatter(ball.non_striker);
    if (!isWide) {
      batter.ballsFaced += 1;
    }
    batter.runs += batRuns;
    if (batRuns === 4) batter.fours += 1;
    if (batRuns === 6) batter.sixes += 1;

    const bowler = getBowler(ball.bowler);
    if (legal) {
      bowler.legalBalls += 1;
    }
    // Byes and leg-byes are not charged to the bowler.
    if (!isByeOrLegBye) {
      bowler.runsConceded += ballTotalRuns;
    }

    if (ball.is_wicket) {
      const runOut = isRunOut(ball.wicket_kind);
      // A wicket off a no-ball or wide does not count except a run out.
      if (legal || runOut) {
        totalWickets += 1;
        const dismissedName = ball.dismissed_batter ?? ball.batter;
        getBatter(dismissedName).out = true;
        if (legal && !runOut) {
          bowler.wickets += 1;
        }
      }
    }
  }

  const batters: BatterStats[] = Array.from(batterMap.values()).map((b) => ({
    ...b,
    strikeRate: b.ballsFaced === 0 ? 0 : round2((b.runs / b.ballsFaced) * 100),
  }));

  const bowlers: BowlerStats[] = Array.from(bowlerMap.values()).map((bw) => ({
    name: bw.name,
    overs: formatOvers(bw.legalBalls),
    legalBalls: bw.legalBalls,
    runsConceded: bw.runsConceded,
    wickets: bw.wickets,
    economy: bw.legalBalls === 0 ? 0 : round2(bw.runsConceded / (bw.legalBalls / 6)),
  }));

  const lastOverNum = inningsBalls[inningsBalls.length - 1].over_num;
  const currentOver = inningsBalls.filter((b) => b.over_num === lastOverNum);
  const lastSeq = inningsBalls[inningsBalls.length - 1].seq;

  return {
    cycle: activeCycle,
    innings: activeInnings,
    lastSeq,
    target,
    runs: totalRuns,
    wickets: totalWickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: legalBalls === 0 ? 0 : round2(totalRuns / (legalBalls / 6)),
    batters,
    bowlers,
    currentOver,
  };
}
