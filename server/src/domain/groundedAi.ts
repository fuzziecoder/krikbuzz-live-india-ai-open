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
  | { type: 'boundaries_count' }
  | { type: 'wickets_fallen' }
  | { type: 'batter_stats'; name: string }
  | { type: 'bowler_stats'; name: string }
  | { type: 'partnership' }
  | { type: 'unsupported' };

export const ALLOWED_INTENT_TYPES = [
  'top_scorer',
  'top_wicket_taker',
  'current_score',
  'run_rate',
  'last_over',
  'boundaries_count',
  'wickets_fallen',
  'batter_stats',
  'bowler_stats',
  'partnership',
  'unsupported',
] as const;

/** Extracts all numeric tokens (integers and decimals) from a string. */
export function extractNumbers(text: string): string[] {
  return text.match(/\d+(?:\.\d+)?/g) ?? [];
}

/**
 * Verifies every numeric token in `candidate` appears in the serialized `facts` object
 * (comparing both raw token and normalized numeric value so "12.0" matches "12").
 */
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

/** Rule-based intent router; returns 'unsupported' for out-of-scope or ambiguous questions. */
export function routeQuestionIntent(
  question: string,
  board: Scoreboard,
): AskIntent {
  const q = question.toLowerCase();

  // Reject future, prediction, opinion, or career-average questions immediately.
  if (
    /\b(will win|who wins|predict|favorite|favourite|average|career|odi|test match|ipl|dhoni)\b/.test(q)
  ) {
    return { type: 'unsupported' };
  }

  if (/\b(top scorer|highest scorer|most runs)\b/.test(q)) {
    return { type: 'top_scorer' };
  }
  if (/\b(top wicket|most wickets|best bowler|leading wicket)\b/.test(q)) {
    return { type: 'top_wicket_taker' };
  }
  if (/\b(current score|what is the score|score right now|total runs)\b/.test(q)) {
    return { type: 'current_score' };
  }
  if (/\b(run rate|crr)\b/.test(q)) {
    return { type: 'run_rate' };
  }
  if (/\b(last over|current over|this over)\b/.test(q)) {
    return { type: 'last_over' };
  }
  if (/\b(boundar|fours|sixes|4s|6s)\b/.test(q)) {
    return { type: 'boundaries_count' };
  }
  if (/\b(wickets fallen|how many wickets|wickets lost)\b/.test(q)) {
    return { type: 'wickets_fallen' };
  }
  if (/\b(partnership)\b/.test(q)) {
    return { type: 'partnership' };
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
): { facts: Record<string, unknown>; templateAnswer: string } | null {
  if (intent.type === 'unsupported') {
    return null;
  }

  const board = computeScoreboard(balls);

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
      const top = [...board.bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];
      return {
        facts: { name: top.name, wickets: top.wickets, runsConceded: top.runsConceded, overs: top.overs },
        templateAnswer: `${top.name} leads the bowling in the current innings with ${top.wickets} wickets for ${top.runsConceded} runs in ${top.overs} overs.`,
      };
    }
    case 'current_score': {
      return {
        facts: { innings: board.innings, runs: board.runs, wickets: board.wickets, overs: board.overs },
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
    case 'wickets_fallen': {
      return {
        facts: { wickets: board.wickets, overs: board.overs },
        templateAnswer: `${board.wickets} wickets have fallen in the current innings (${board.overs} overs).`,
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
  }
}
