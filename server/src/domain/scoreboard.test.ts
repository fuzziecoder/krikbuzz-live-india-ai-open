import { describe, expect, it } from 'vitest';
import type { Ball } from '../shared/types';
import { computeScoreboard } from './scoreboard';

function makeBall(overrides: Partial<Ball> = {}): Ball {
  return {
    match_id: 'demo',
    seq: 1,
    innings: 1,
    over_num: 0,
    ball_in_over: 1,
    batter: 'Rohit',
    non_striker: 'Gill',
    bowler: 'Starc',
    runs_bat: 0,
    runs_extras: 0,
    extra_type: null,
    is_wicket: false,
    wicket_kind: null,
    dismissed_batter: null,
    ...overrides,
  };
}

describe('computeScoreboard', () => {
  const cases: Array<{
    name: string;
    balls: Ball[];
    expected: {
      runs: number;
      wickets: number;
      legalBalls: number;
      overs: string;
      runRate: number;
      currentOverLen: number;
    };
  }> = [
    {
      name: 'zero legal balls (empty)',
      balls: [],
      expected: { runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0, currentOverLen: 0 },
    },
    {
      name: 'zero legal balls (only a wide, no NaN)',
      balls: [makeBall({ seq: 1, extra_type: 'wide', runs_extras: 1 })],
      expected: { runs: 1, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0, currentOverLen: 1 },
    },
    {
      name: 'full 6-legal-ball over formats as 1.0 not 0.6',
      balls: [1, 2, 3, 4, 5, 6].map((n) =>
        makeBall({ seq: n, ball_in_over: n, runs_bat: n === 4 ? 4 : 1 }),
      ),
      expected: { runs: 9, wickets: 0, legalBalls: 6, overs: '1.0', runRate: 9, currentOverLen: 6 },
    },
    {
      name: 'wide on the last ball of an over keeps overs at 0.5 until 6th legal ball',
      balls: [
        makeBall({ seq: 1, ball_in_over: 1, runs_bat: 1 }),
        makeBall({ seq: 2, ball_in_over: 2, runs_bat: 0 }),
        makeBall({ seq: 3, ball_in_over: 3, runs_bat: 2 }),
        makeBall({ seq: 4, ball_in_over: 4, runs_bat: 4 }),
        makeBall({ seq: 5, ball_in_over: 5, runs_bat: 0 }),
        makeBall({ seq: 6, ball_in_over: 6, extra_type: 'wide', runs_extras: 1 }),
      ],
      expected: { runs: 8, wickets: 0, legalBalls: 5, overs: '0.5', runRate: 9.6, currentOverLen: 6 },
    },
    {
      name: 'over with 2 wides takes 8 deliveries to reach 1.0',
      balls: [
        makeBall({ seq: 1, ball_in_over: 1, runs_bat: 1 }),
        makeBall({ seq: 2, ball_in_over: 2, extra_type: 'wide', runs_extras: 1 }),
        makeBall({ seq: 3, ball_in_over: 3, runs_bat: 0 }),
        makeBall({ seq: 4, ball_in_over: 4, runs_bat: 6 }),
        makeBall({ seq: 5, ball_in_over: 5, extra_type: 'wide', runs_extras: 2 }),
        makeBall({ seq: 6, ball_in_over: 6, runs_bat: 0 }),
        makeBall({ seq: 7, ball_in_over: 7, runs_bat: 1 }),
        makeBall({ seq: 8, ball_in_over: 8, runs_bat: 2 }),
      ],
      expected: { runs: 13, wickets: 0, legalBalls: 6, overs: '1.0', runRate: 13, currentOverLen: 8 },
    },
    {
      name: 'no-ball with 4 runs off the bat adds 5 total runs and 0 legal balls',
      balls: [
        makeBall({ seq: 1, ball_in_over: 1, extra_type: 'noball', runs_bat: 4, runs_extras: 1 }),
      ],
      expected: { runs: 5, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0, currentOverLen: 1 },
    },
    {
      name: 'caught wicket off a no-ball does not count',
      balls: [
        makeBall({
          seq: 1,
          ball_in_over: 1,
          extra_type: 'noball',
          runs_extras: 1,
          is_wicket: true,
          wicket_kind: 'caught',
          dismissed_batter: 'Rohit',
        }),
      ],
      expected: { runs: 1, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0, currentOverLen: 1 },
    },
    {
      name: 'runout off a no-ball does count as a team wicket',
      balls: [
        makeBall({
          seq: 1,
          ball_in_over: 1,
          extra_type: 'noball',
          runs_bat: 1,
          runs_extras: 1,
          is_wicket: true,
          wicket_kind: 'runout',
          dismissed_batter: 'Gill',
        }),
      ],
      expected: { runs: 2, wickets: 1, legalBalls: 0, overs: '0.0', runRate: 0, currentOverLen: 1 },
    },
  ];

  it.each(cases)('$name', ({ balls, expected }) => {
    const board = computeScoreboard(balls);
    expect(Number.isNaN(board.runRate)).toBe(false);
    expect(board.runs).toBe(expected.runs);
    expect(board.wickets).toBe(expected.wickets);
    expect(board.legalBalls).toBe(expected.legalBalls);
    expect(board.overs).toBe(expected.overs);
    expect(board.runRate).toBe(expected.runRate);
    expect(board.currentOver).toHaveLength(expected.currentOverLen);
  });

  it('tracks batter and bowler stats accurately for no-balls, wides, byes, and wickets', () => {
    const balls: Ball[] = [
      makeBall({ seq: 1, ball_in_over: 1, extra_type: 'noball', runs_bat: 4, runs_extras: 1 }),
      makeBall({ seq: 2, ball_in_over: 2, extra_type: 'wide', runs_extras: 1 }),
      makeBall({ seq: 3, ball_in_over: 3, extra_type: 'bye', runs_extras: 2 }),
      makeBall({
        seq: 4,
        ball_in_over: 4,
        runs_bat: 0,
        is_wicket: true,
        wicket_kind: 'bowled',
        dismissed_batter: 'Rohit',
      }),
      makeBall({
        seq: 5,
        ball_in_over: 5,
        batter: 'Kohli',
        runs_bat: 6,
      }),
    ];

    const board = computeScoreboard(balls);
    expect(board.runs).toBe(14);
    expect(board.wickets).toBe(1);
    expect(board.overs).toBe('0.3');

    const rohit = board.batters.find((b) => b.name === 'Rohit');
    expect(rohit).toEqual({
      name: 'Rohit',
      runs: 4,
      ballsFaced: 3, // no-ball + bye + bowled (wide is NOT a ball faced)
      fours: 1,
      sixes: 0,
      strikeRate: 133.33,
      out: true,
    });

    const kohli = board.batters.find((b) => b.name === 'Kohli');
    expect(kohli).toEqual({
      name: 'Kohli',
      runs: 6,
      ballsFaced: 1,
      fours: 0,
      sixes: 1,
      strikeRate: 600,
      out: false,
    });

    const starc = board.bowlers.find((b) => b.name === 'Starc');
    expect(starc).toEqual({
      name: 'Starc',
      overs: '0.3',
      legalBalls: 3,
      runsConceded: 12, // 5 (nb+4) + 1 (wide) + 0 (bye) + 0 (w) + 6
      wickets: 1,
      economy: 24,
    });
  });

  it('scopes computeScoreboard to the current cycle and innings and sets target in innings 2', () => {
    const balls: Ball[] = [
      // Cycle 1, Innings 1: Rohit scores 6
      makeBall({ seq: 1, cycle: 1, innings: 1, batter: 'Rohit', runs_bat: 6 }),
      // Cycle 1, Innings 2: Head scores 4
      makeBall({ seq: 2, cycle: 1, innings: 2, batter: 'Head', bowler: 'Bumrah', runs_bat: 4 }),
      // Cycle 2, Innings 1: Rohit scores 10 (6 + 4)
      makeBall({ seq: 3, cycle: 2, innings: 1, batter: 'Rohit', runs_bat: 6 }),
      makeBall({ seq: 4, cycle: 2, innings: 1, batter: 'Rohit', runs_bat: 4 }),
      // Cycle 2, Innings 2: Head scores 2 -> target must be cycle 2 innings 1 total (10), NOT cycle 1 + cycle 2
      makeBall({ seq: 5, cycle: 2, innings: 2, batter: 'Head', bowler: 'Bumrah', runs_bat: 2 }),
    ];

    const board = computeScoreboard(balls);
    expect(board.cycle).toBe(2);
    expect(board.innings).toBe(2);
    expect(board.runs).toBe(2);
    expect(board.target).toBe(10);
    expect(board.batters).toHaveLength(2); // Head & Gill (non_striker default)
    expect(board.batters.find((b) => b.name === 'Rohit')).toBeUndefined();
  });

  it('selects the highest seq cycle and innings even when input balls are out of array order', () => {
    const outOfOrder: Ball[] = [
      makeBall({ seq: 30, cycle: 3, innings: 1, batter: 'Kohli', runs_bat: 4 }),
      makeBall({ seq: 10, cycle: 1, innings: 1, batter: 'Rohit', runs_bat: 6 }),
      makeBall({ seq: 20, cycle: 2, innings: 2, batter: 'Head', bowler: 'Bumrah', runs_bat: 2 }),
      makeBall({ seq: 31, cycle: 3, innings: 1, batter: 'Kohli', runs_bat: 1 }),
    ];

    const board = computeScoreboard(outOfOrder);
    expect(board.cycle).toBe(3);
    expect(board.innings).toBe(1);
    expect(board.runs).toBe(5);
    expect(board.batters.find((b) => b.name === 'Kohli')?.runs).toBe(5);
    expect(board.batters.find((b) => b.name === 'Rohit')).toBeUndefined();
  });
});
