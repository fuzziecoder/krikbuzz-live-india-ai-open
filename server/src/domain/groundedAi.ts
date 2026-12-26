import type { Ball, Scoreboard } from '../shared/types';
import { computeScoreboard } from './scoreboard';

export const UNSUPPORTED_REFUSAL =
  "I don't have enough verified match data to answer that question.";

export type AskIntent =
  | { type: 'top_scorer' }
  | { type: 'top_wicket_taker' }
  | { type: 'current_score' }
  | { type: 'run_rate' }
  | { type: 'last_over' }
  | { type: 'last_ball' }
  | { type: 'current_bowler' }
  | { type: 'current_batters' }
  | { type: 'required_runs' }
  | { type: 'boundaries_count' }
  | { type: 'sixes_count' }
  | { type: 'extras_count' }
  | { type: 'wickets_fallen' }
  | { type: 'batter_stats'; name: string }
  | { type: 'bowler_stats'; name: string }
  | { type: 'partnership' }
  | { type: 'players' }
  | { type: 'all_rounder' }
  | { type: 'unsupported' };

export const ALLOWED_INTENT_TYPES = [
  'top_scorer',
  'top_wicket_taker',
  'current_score',
  'run_rate',
  'last_over',
  'last_ball',
  'current_bowler',
  'current_batters',
  'required_runs',
  'boundaries_count',
  'sixes_count',
  'extras_count',
  'wickets_fallen',
  'batter_stats',
  'bowler_stats',
  'partnership',
  'players',
  'all_rounder',
  'unsupported',
] as const;

export function extractNumbers(text: string): string[] {
  return text.match(/\d+(?:\.\d+)?/g) ?? [];
}

export function verifyGroundedNumbers(candidate: string, facts: unknown): boolean {
  const factsText = JSON.stringify(facts);
  const factTokens = new Set(extractNumbers(factsText));
  const factNums = new Set(Array.from(factTokens).map((n) => Number(n)));

  for (const token of extractNumbers(candidate)) {
    if (!factTokens.has(token) && !factNums.has(Number(token))) {
      return false;
    }
  }
  return true;
}

export function buildDeterministicCommentary(ball: Ball, board: Scoreboard): string {
  let outcome: string;
  if (ball.is_wicket) {
    outcome = `OUT! ${ball.dismissed_batter ?? ball.batter} (${ball.wicket_kind ?? 'out'})`;
  } else if (ball.extra_type === 'wide') {
    outcome = `wide (+${Math.max(1, ball.runs_extras)})`;
  } else if (ball.extra_type === 'noball') {
    outcome = `no-ball (+${ball.runs_bat + Math.max(1, ball.runs_extras)})`;
  } else if (ball.runs_bat === 6) {
    outcome = 'SIX!';
  } else if (ball.runs_bat === 4) {
    outcome = 'FOUR!';
  } else if (ball.runs_bat === 0) {
    outcome = 'dot ball';
  } else {
    outcome = `${ball.runs_bat} run${ball.runs_bat === 1 ? '' : 's'}`;
  }

  return `${ball.bowler} to ${ball.batter}, ${outcome}. Score: ${board.runs}/${board.wickets} (${board.overs}).`;
}

export function validateCommentaryOutput(
  candidate: string,
  facts: unknown,
  maxLength = 220,
): boolean {
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.includes('\n') || trimmed.length > maxLength) {
    return false;
  }
  return verifyGroundedNumbers(trimmed, facts);
}

export function normalizeQuestion(question: string): string {
  return question
    .toLowerCase()
    .replace(/\bwho['’]?s\b/g, 'who is')
    .replace(/\bwhos\b/g, 'who is')
    .replace(/\bwhat['’]?s\b/g, 'what is')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isExplicitlyUnsupportedQuestion(question: string): boolean {
  const q = normalizeQuestion(question);
  return /\b(will win|who wins|predict|favorite|favourite|average|career|odi|test match|ipl|dhoni|weather|forecast|rain|pitch report)\b/.test(
    q,
  );
}

/** Rule-based intent router; returns 'unsupported' for out-of-scope or ambiguous questions. */
export function routeQuestionIntent(question: string, board: Scoreboard): AskIntent {
  const q = normalizeQuestion(question);

  if (isExplicitlyUnsupportedQuestion(q)) {
    return { type: 'unsupported' };
  }

  if (/\b(top scorer|top score|highest scorer|highest score|most runs)\b/.test(q)) {
    return { type: 'top_scorer' };
  }
  if (/\b(top wicket|most wickets|best bowler|leading wicket)\b/.test(q)) {
    return { type: 'top_wicket_taker' };
  }
  if (
    /\b(who is bowling|who is the bowler|current bowler|bowling now|bowler right now|bowler currently|bowler|bowling)\b/.test(
      q,
    )
  ) {
    return { type: 'current_bowler' };
  }
  if (
    /\b(who is batting|current batters|batting now|batters right now|who are the batters|on strike|crease|batters|batter|batsmen|batsman|batting)\b/.test(
      q,
    )
  ) {
    return { type: 'current_batters' };
  }
  if (/\b(last ball|latest ball|previous ball|last delivery)\b/.test(q)) {
    return { type: 'last_ball' };
  }
  if (/\b(required|target|need to win|runs needed|balls left|how many needed)\b/.test(q)) {
    return { type: 'required_runs' };
  }
  if (
    /\b(current score|what is the score|score right now|score now|score currently|total runs|score)\b/.test(
      q,
    )
  ) {
    return { type: 'current_score' };
  }
  if (/\b(run rate|crr)\b/.test(q)) {
    return { type: 'run_rate' };
  }
  if (/\b(last over|current over|this over)\b/.test(q)) {
    return { type: 'last_over' };
  }
  if (/\b(how many sixes|sixes|6s)\b/.test(q) && !/\b(fours|4s|boundar)\b/.test(q)) {
    return { type: 'sixes_count' };
  }
  if (/\b(extras|wides|no balls|noballs|byes)\b/.test(q)) {
    return { type: 'extras_count' };
  }
  if (/\b(boundary|boundaries|fours|4s)\b/.test(q)) {
    return { type: 'boundaries_count' };
  }
  if (/\b(wickets fallen|how many wickets|wickets lost|wickets|wicket)\b/.test(q)) {
    return { type: 'wickets_fallen' };
  }
  if (/\b(partnership)\b/.test(q)) {
    return { type: 'partnership' };
  }
  if (/\b(all rounder|allrounder|all rouner|allround)\b/.test(q)) {
    return { type: 'all_rounder' };
  }
  if (/\b(players|playing|squad|lineup)\b/.test(q)) {
    return { type: 'players' };
  }

  for (const batter of board.batters) {
    const parts = batter.name.toLowerCase().split(' ');
    if (parts.some((p) => p.length > 2 && q.includes(p))) {
      return { type: 'batter_stats', name: batter.name };
    }
  }

  for (const bowler of board.bowlers) {
    const parts = bowler.name.toLowerCase().split(' ');
    if (parts.some((p) => p.length > 2 && q.includes(p))) {
      return { type: 'bowler_stats', name: bowler.name };
    }
  }

  return { type: 'unsupported' };
}

export function computeFactsAndTemplateAnswer(
  intent: AskIntent,
  balls: readonly Ball[],
  innings1Balls: readonly Ball[] = [],
): { facts: Record<string, unknown>; templateAnswer: string } | null {
  if (intent.type === 'unsupported') {
    return null;
  }

  const board = computeScoreboard([...innings1Balls, ...balls]);
  const latestBall = balls.length > 0 ? balls[balls.length - 1] : null;

  switch (intent.type) {
    case 'top_scorer': {
      if (board.batters.length === 0) return null;
      const top = [...board.batters].sort((a, b) => b.runs - a.runs)[0];
      return {
        facts: { name: top.name, runs: top.runs, ballsFaced: top.ballsFaced },
        templateAnswer: `${top.name} is the top scorer in the current innings with ${top.runs} runs off ${top.ballsFaced} balls.`,
      };
    }
    case 'top_wicket_taker': {
      if (board.bowlers.length === 0) return null;
      const top = [...board.bowlers].sort(
        (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded,
      )[0];
      return {
        facts: {
          name: top.name,
          wickets: top.wickets,
          runsConceded: top.runsConceded,
          overs: top.overs,
        },
        templateAnswer: `${top.name} leads the bowling in the current innings with ${top.wickets} wickets for ${top.runsConceded} runs in ${top.overs} overs.`,
      };
    }
    case 'current_bowler': {
      if (!latestBall) return null;
      const bowler = board.bowlers.find((b) => b.name === latestBall.bowler);
      if (!bowler) return null;
      return {
        facts: { ...bowler },
        templateAnswer: `${bowler.name} is currently bowling in the current innings: ${bowler.wickets} wickets for ${bowler.runsConceded} runs in ${bowler.overs} overs.`,
      };
    }
    case 'current_batters': {
      const notOut = board.batters.filter((b) => !b.out).slice(-2);
      if (notOut.length === 0) return null;
      const summary = notOut.map((b) => `${b.name} ${b.runs}(${b.ballsFaced})`).join(' and ');
      return {
        facts: { batters: notOut.map((b) => ({ name: b.name, runs: b.runs, ballsFaced: b.ballsFaced })) },
        templateAnswer: `Currently batting in the current innings: ${summary}.`,
      };
    }
    case 'last_ball': {
      if (!latestBall) return null;
      const text = buildDeterministicCommentary(latestBall, board);
      return {
        facts: {
          over_num: latestBall.over_num,
          ball_in_over: latestBall.ball_in_over,
          batter: latestBall.batter,
          bowler: latestBall.bowler,
          runs_bat: latestBall.runs_bat,
          runs_extras: latestBall.runs_extras,
          runs: board.runs,
          wickets: board.wickets,
          overs: board.overs,
        },
        templateAnswer: `Last ball (${latestBall.over_num}.${latestBall.ball_in_over}): ${text}`,
      };
    }
    case 'required_runs': {
      if (board.innings === 1 || board.target == null) {
        return {
          facts: { innings: 1 },
          templateAnswer: 'No target yet, the first innings is in progress.',
        };
      }
      const targetScore = board.target + 1;
      const runsNeeded = Math.max(0, targetScore - board.runs);
      const ballsLeft = Math.max(0, 120 - board.legalBalls);
      const rrr =
        ballsLeft > 0 ? Math.round((runsNeeded / (ballsLeft / 6)) * 100) / 100 : 0;
      return {
        facts: { target: targetScore, runsNeeded, ballsLeft, requiredRate: rrr },
        templateAnswer: `Chasing ${targetScore}, ${runsNeeded} runs needed from ${ballsLeft} balls (RRR ${rrr}) in the current innings.`,
      };
    }
    case 'current_score': {
      return {
        facts: {
          innings: board.innings,
          runs: board.runs,
          wickets: board.wickets,
          overs: board.overs,
        },
        templateAnswer: `Innings ${board.innings} score in the current innings is ${board.runs}/${board.wickets} in ${board.overs} overs.`,
      };
    }
    case 'run_rate': {
      return {
        facts: { runRate: board.runRate, runs: board.runs, overs: board.overs },
        templateAnswer: `The run rate in the current innings is ${board.runRate} (${board.runs} runs in ${board.overs} overs).`,
      };
    }
    case 'last_over': {
      if (board.currentOver.length === 0) return null;
      const overNum = board.currentOver[0].over_num;
      const overRuns = board.currentOver.reduce((s, b) => s + b.runs_bat + b.runs_extras, 0);
      return {
        facts: { overNum, deliveries: board.currentOver.length, runs: overRuns },
        templateAnswer: `Over ${overNum} in the current innings has ${overRuns} runs from ${board.currentOver.length} deliveries.`,
      };
    }
    case 'boundaries_count': {
      const fours = board.batters.reduce((s, b) => s + b.fours, 0);
      const sixes = board.batters.reduce((s, b) => s + b.sixes, 0);
      return {
        facts: { fours, sixes, totalBoundaries: fours + sixes },
        templateAnswer: `There have been ${fours} fours and ${sixes} sixes (${fours + sixes} boundaries total) in the current innings.`,
      };
    }
    case 'sixes_count': {
      const sixes = board.batters.reduce((s, b) => s + b.sixes, 0);
      return {
        facts: { sixes },
        templateAnswer: `There have been ${sixes} sixes in the current innings.`,
      };
    }
    case 'extras_count': {
      const batRuns = board.batters.reduce((s, b) => s + b.runs, 0);
      const extras = Math.max(0, board.runs - batRuns);
      return {
        facts: { extras },
        templateAnswer: `There have been ${extras} extras conceded in the current innings.`,
      };
    }
    case 'wickets_fallen': {
      return {
        facts: { wickets: board.wickets, overs: board.overs },
        templateAnswer: `${board.wickets} ${board.wickets === 1 ? 'wicket has' : 'wickets have'} fallen in the current innings (${board.overs} overs).`,
      };
    }
    case 'batter_stats': {
      const batter = board.batters.find((b) => b.name === intent.name);
      if (!batter) return null;
      return {
        facts: { ...batter },
        templateAnswer: `${batter.name} has ${batter.runs} runs off ${batter.ballsFaced} balls (${batter.fours} fours, ${batter.sixes} sixes, SR ${batter.strikeRate}) in the current innings.`,
      };
    }
    case 'bowler_stats': {
      const bowler = board.bowlers.find((b) => b.name === intent.name);
      if (!bowler) return null;
      return {
        facts: { ...bowler },
        templateAnswer: `${bowler.name} has ${bowler.wickets} wickets for ${bowler.runsConceded} runs in ${bowler.overs} overs (econ ${bowler.economy}) in the current innings.`,
      };
    }
    case 'partnership': {
      const notOut = board.batters.filter((b) => !b.out);
      if (notOut.length === 0) return null;
      const names = notOut.map((b) => b.name);
      const combined = notOut.reduce((s, b) => s + b.runs, 0);
      return {
        facts: { batters: names, combinedRuns: combined },
        templateAnswer: `Current batters ${names.join(' and ')} have ${combined} combined runs in the current innings.`,
      };
    }
    case 'players': {
      if (board.batters.length === 0 && board.bowlers.length === 0) return null;
      const batterNames = board.batters.map((b) => b.name);
      const bowlerNames = board.bowlers.map((b) => b.name);
      return {
        facts: { batters: batterNames, bowlers: bowlerNames },
        templateAnswer: `Players in the current innings — Batters: ${batterNames.join(', ') || 'none'}. Bowlers: ${bowlerNames.join(', ') || 'none'}.`,
      };
    }
    case 'all_rounder': {
      if (board.batters.length === 0 && board.bowlers.length === 0) return null;
      const both = board.batters
        .map((bat) => {
          const bowl = board.bowlers.find((b) => b.name === bat.name);
          return bowl ? { name: bat.name, runs: bat.runs, wickets: bowl.wickets } : null;
        })
        .filter((x): x is { name: string; runs: number; wickets: number } => x !== null);
      if (both.length > 0) {
        const best = [...both].sort((a, b) => b.runs + b.wickets * 20 - (a.runs + a.wickets * 20))[0];
        return {
          facts: { ...best },
          templateAnswer: `${best.name} has contributed with both bat and ball in the current innings: ${best.runs} runs and ${best.wickets} wickets.`,
        };
      }
      const topBat = [...board.batters].sort((a, b) => b.runs - a.runs)[0];
      const topBowl = [...board.bowlers].sort((a, b) => b.wickets - a.wickets)[0];
      if (!topBat || !topBowl) return null;
      return {
        facts: {
          topBatter: topBat.name,
          runs: topBat.runs,
          topBowler: topBowl.name,
          wickets: topBowl.wickets,
        },
        templateAnswer: `No player has both batted and bowled in the current innings; ${topBat.name} leads with ${topBat.runs} runs and ${topBowl.name} leads with ${topBowl.wickets} wickets.`,
      };
    }
  }
}
