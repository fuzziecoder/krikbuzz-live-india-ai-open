import type { NewBallInput } from '../repositories/ballsRepository';
import type { Ball } from '../shared/types';

export const TEAM_A_SQUAD = [
  'Rohit Sharma',
  'Shubman Gill',
  'Virat Kohli',
  'Suryakumar Yadav',
  'Rishabh Pant',
  'Hardik Pandya',
  'Ravindra Jadeja',
  'Axar Patel',
  'Kuldeep Yadav',
  'Jasprit Bumrah',
  'Arshdeep Singh',
] as const;

export const TEAM_B_SQUAD = [
  'Travis Head',
  'Mitchell Marsh',
  'Steve Smith',
  'Glenn Maxwell',
  'Marcus Stoinis',
  'Tim David',
  'Matthew Wade',
  'Pat Cummins',
  'Mitchell Starc',
  'Adam Zampa',
  'Josh Hazlewood',
] as const;

const TEAM_A_BOWLERS = TEAM_A_SQUAD.slice(5, 11);
const TEAM_B_BOWLERS = TEAM_B_SQUAD.slice(6, 11);

export interface SimulatorState {
  cycle: number;
  innings: 1 | 2;
  oversLimit: number;
  legalBalls: number;
  wickets: number;
  deliveriesInOver: number;
  strikerIdx: number;
  nonStrikerIdx: number;
  nextBatterIdx: number;
  bowlerIdx: number;
}

/** Deterministic Mulberry32 PRNG for reproducible simulator tests. */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createInitialSimulatorState(
  innings: 1 | 2 = 1,
  oversLimit = 20,
  cycle = 1,
): SimulatorState {
  return {
    cycle,
    innings,
    oversLimit,
    legalBalls: 0,
    wickets: 0,
    deliveriesInOver: 0,
    strikerIdx: 0,
    nonStrikerIdx: 1,
    nextBatterIdx: 2,
    bowlerIdx: 0,
  };
}

function isLegalBall(ball: Pick<Ball, 'extra_type'>): boolean {
  return ball.extra_type !== 'wide' && ball.extra_type !== 'noball';
}

function isInningsComplete(state: SimulatorState): boolean {
  return state.wickets >= 10 || state.legalBalls >= state.oversLimit * 6;
}

/**
 * Replaces the dismissed batter with the next unused batter in squad order.
 * Because `nextBatterIdx` starts at 2 (after openers 0 and 1) and strictly increments,
 * a dismissed batter can never re-enter the same innings.
 */
function pickNextBatterOnWicket(
  state: SimulatorState,
  squadLength: number,
  dismissedIsNonStriker: boolean,
): void {
  state.wickets += 1;
  if (state.nextBatterIdx < squadLength) {
    if (dismissedIsNonStriker) {
      state.nonStrikerIdx = state.nextBatterIdx;
    } else {
      state.strikerIdx = state.nextBatterIdx;
    }
    state.nextBatterIdx += 1;
  }
}

/**
 * Reconstructs simulator state from persisted balls so a restarted server
 * resumes seamlessly from the exact over, ball, and innings.
 */
export function deriveSimulatorState(
  balls: readonly Ball[],
  oversLimit = 20,
): SimulatorState {
  if (balls.length === 0) {
    return createInitialSimulatorState(1, oversLimit);
  }

  let state = createInitialSimulatorState(1, oversLimit);

  for (const ball of balls) {
    if (isInningsComplete(state)) {
      const nextInnings = state.innings === 1 ? 2 : 1;
      const nextCycle = nextInnings === 1 ? state.cycle + 1 : state.cycle;
      state = createInitialSimulatorState(nextInnings, oversLimit, nextCycle);
    }

    // If persisted innings jumped (e.g. from external seed), align with ball.innings
    if (ball.innings !== state.innings) {
      const nextCycle = ball.innings === 1 && state.innings === 2 ? state.cycle + 1 : (ball.cycle ?? state.cycle);
      state = createInitialSimulatorState(ball.innings, oversLimit, nextCycle);
    }

    const legal = isLegalBall(ball);
    state.deliveriesInOver += 1;
    if (legal) {
      state.legalBalls += 1;
    }

    const runOut = ball.wicket_kind === 'runout' || ball.wicket_kind === 'run_out';
    if (ball.is_wicket && (legal || runOut)) {
      const battingSquad = state.innings === 1 ? TEAM_A_SQUAD : TEAM_B_SQUAD;
      const dismissedIsNonStriker =
        ball.dismissed_batter !== null &&
        ball.dismissed_batter === battingSquad[state.nonStrikerIdx] &&
        ball.dismissed_batter !== battingSquad[state.strikerIdx];
      pickNextBatterOnWicket(state, battingSquad.length, dismissedIsNonStriker);
    } else if (ball.runs_bat % 2 === 1) {
      const tmp = state.strikerIdx;
      state.strikerIdx = state.nonStrikerIdx;
      state.nonStrikerIdx = tmp;
    }

    if (legal && state.legalBalls % 6 === 0) {
      state.deliveriesInOver = 0;
      state.bowlerIdx += 1;
      const tmp = state.strikerIdx;
      state.strikerIdx = state.nonStrikerIdx;
      state.nonStrikerIdx = tmp;
    }
  }

  if (isInningsComplete(state)) {
    const nextInnings = state.innings === 1 ? 2 : 1;
    const nextCycle = nextInnings === 1 ? state.cycle + 1 : state.cycle;
    return createInitialSimulatorState(nextInnings, oversLimit, nextCycle);
  }

  return state;
}

/**
 * Generates the next delivery and returns both the ball payload and the updated state.
 * Distribution: ~34% dot, ~28% 1, ~12% 2, ~11% 4, ~5% 6, ~3% wide, ~2% noball, ~5% wicket.
 */
export function generateNextBall(
  prevState: SimulatorState,
  rng: () => number = Math.random,
): { ball: NewBallInput; nextState: SimulatorState } {
  let state: SimulatorState;
  if (isInningsComplete(prevState)) {
    const nextInnings = prevState.innings === 1 ? 2 : 1;
    const nextCycle = nextInnings === 1 ? prevState.cycle + 1 : prevState.cycle;
    state = createInitialSimulatorState(nextInnings, prevState.oversLimit, nextCycle);
  } else {
    state = { ...prevState };
  }

  const battingSquad = state.innings === 1 ? TEAM_A_SQUAD : TEAM_B_SQUAD;
  const bowlingSquad = state.innings === 1 ? TEAM_B_BOWLERS : TEAM_A_BOWLERS;

  const overNum = Math.floor(state.legalBalls / 6);
  const ballInOver = state.deliveriesInOver + 1;
  const batter = battingSquad[state.strikerIdx] ?? battingSquad[0];
  const nonStriker = battingSquad[state.nonStrikerIdx] ?? battingSquad[1];
  const bowler = bowlingSquad[state.bowlerIdx % bowlingSquad.length];

  const roll = rng();
  let runs_bat = 0;
  let runs_extras = 0;
  let extra_type: NewBallInput['extra_type'] = null;
  let is_wicket = false;
  let wicket_kind: string | null = null;
  let dismissed_batter: string | null = null;

  if (roll < 0.34) {
    runs_bat = 0;
  } else if (roll < 0.62) {
    runs_bat = 1;
  } else if (roll < 0.74) {
    runs_bat = 2;
  } else if (roll < 0.85) {
    runs_bat = 4;
  } else if (roll < 0.90) {
    runs_bat = 6;
  } else if (roll < 0.93) {
    extra_type = 'wide';
    runs_extras = 1;
  } else if (roll < 0.95) {
    extra_type = 'noball';
    runs_extras = 1;
  } else {
    is_wicket = true;
    const kinds = ['caught', 'bowled', 'lbw', 'stumped'] as const;
    wicket_kind = kinds[Math.floor(rng() * kinds.length)];
    dismissed_batter = batter;
  }

  const ball: NewBallInput = {
    cycle: state.cycle,
    innings: state.innings,
    over_num: overNum,
    ball_in_over: ballInOver,
    batter,
    non_striker: nonStriker,
    bowler,
    runs_bat,
    runs_extras,
    extra_type,
    is_wicket,
    wicket_kind,
    dismissed_batter,
    commentary: null,
  };

  const legal = extra_type !== 'wide' && extra_type !== 'noball';
  state.deliveriesInOver += 1;
  if (legal) {
    state.legalBalls += 1;
  }

  if (is_wicket) {
    pickNextBatterOnWicket(state, battingSquad.length, false);
  } else if (runs_bat % 2 === 1) {
    const tmp = state.strikerIdx;
    state.strikerIdx = state.nonStrikerIdx;
    state.nonStrikerIdx = tmp;
  }

  if (legal && state.legalBalls % 6 === 0) {
    state.deliveriesInOver = 0;
    state.bowlerIdx += 1;
    const tmp = state.strikerIdx;
    state.strikerIdx = state.nonStrikerIdx;
    state.nonStrikerIdx = tmp;
  }

  return { ball, nextState: state };
}
