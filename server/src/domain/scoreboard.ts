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
 * Pure scoreboard computation from an ordered list of balls.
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
      innings: 1,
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

  const activeInnings = balls[balls.length - 1].innings;
  const inningsBalls = balls.filter((b) => b.innings === activeInnings);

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

  return {
    innings: activeInnings,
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
