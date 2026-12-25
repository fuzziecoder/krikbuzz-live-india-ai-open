export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';

export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'runout' | 'stumped' | 'hitwicket';

export type CommentarySource = 'llm' | 'template';

export interface AiStatus {
  provider: 'groq' | 'gemini' | 'none';
  llmCalls: number;
  fallbacks: number;
  lastError: string | null;
}

export type UserRole = 'fan' | 'admin';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface Prediction {
  id: number;
  user_id: number;
  match_id: string;
  innings: 1 | 2;
  over_num: number;
  bucket: PredictionBucket;
  points_awarded: number;
  scored_at: string | null;
  created_at?: string;
}

export interface LeaderboardEntry {
  userId: number;
  name: string;
  points: number;
  rank: number;
}

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface Match {
  id: string;
  title: string;
  team_a: string;
  team_b: string;
  status: 'upcoming' | 'live' | 'completed';
  overs_limit: number;
  created_at?: string;
}

export interface Ball {
  id?: number;
  match_id: string;
  seq: number;
  cycle?: number;
  innings: 1 | 2;
  over_num: number;
  ball_in_over: number;
  batter: string;
  non_striker: string;
  bowler: string;
  runs_bat: number;
  runs_extras: number;
  extra_type: ExtraType | null;
  is_wicket: boolean;
  wicket_kind: WicketKind | string | null;
  dismissed_batter: string | null;
  commentary?: string | null;
  commentary_source?: CommentarySource | null;
  created_at?: string;
}

export interface BatterStats {
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
}

export interface BowlerStats {
  name: string;
  overs: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface Scoreboard {
  cycle?: number;
  innings: 1 | 2;
  lastSeq: number;
  target?: number | null;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  currentOver: Ball[];
}

export type WsServerMessage =
  | ({ type: 'ball'; broadcastAt?: number } & Ball)
  | { type: 'commentary'; seq: number; text: string; source?: CommentarySource }
  | { type: 'chat'; id: number; matchId: string; userId: number; userName: string; text: string; createdAt: string }
  | { type: 'prediction_scored'; innings: number; over: number; actualRuns: number }
  | { type: 'leaderboard'; matchId: string; entries: Array<{ userId: number; name: string; points: number; rank: number }> }
  | { type: 'innings_summary'; innings: 1 | 2; highlights: string[] };
