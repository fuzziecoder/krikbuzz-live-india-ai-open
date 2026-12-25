import type {
  AiStatus,
  AuthResponse,
  Ball,
  LeaderboardEntry,
  Prediction,
  PredictionBucket,
  Scoreboard,
} from '../../../server/src/shared/types';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, init);
  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  };

  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error?.code ?? 'REQUEST_FAILED',
      data.error?.message ?? `Request failed (${res.status})`,
    );
  }
  return data as T;
}

function authHeaders(token: string): HeadersInit {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchScoreboard(matchId: string): Promise<Scoreboard> {
  const data = await requestJson<{ scoreboard: Scoreboard }>(
    `/api/matches/${encodeURIComponent(matchId)}/scoreboard`,
  );
  return data.scoreboard;
}

export async function fetchBalls(matchId: string, since = 0): Promise<Ball[]> {
  const data = await requestJson<{ balls: Ball[] }>(
    `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`,
  );
  return data.balls;
}

export async function fetchLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const data = await requestJson<{ leaderboard: LeaderboardEntry[] }>(
    `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
  );
  return data.leaderboard;
}

export async function fetchMatchStats(
  matchId: string,
): Promise<{ matchId: string; watching: number }> {
  return requestJson<{ matchId: string; watching: number }>(
    `/api/matches/${encodeURIComponent(matchId)}/stats`,
  );
}

export async function fetchAiStatus(): Promise<AiStatus> {
  return requestJson<AiStatus>('/api/ai/status');
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

export async function signup(email: string, password: string, name: string): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, name }),
  });
}

export async function submitPrediction(
  matchId: string,
  token: string,
  payload: { innings: 1 | 2; over: number; bucket: PredictionBucket },
): Promise<Prediction> {
  const data = await requestJson<{ prediction: Prediction }>(
    `/api/matches/${encodeURIComponent(matchId)}/predictions`,
    {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify(payload),
    },
  );
  return data.prediction;
}

export async function postChatMessage(
  matchId: string,
  token: string,
  text: string,
): Promise<void> {
  await requestJson(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ text }),
  });
}

export async function askMatch(
  matchId: string,
  question: string,
): Promise<{ answer: string; source?: 'llm' | 'template' }> {
  return requestJson<{ answer: string; source?: 'llm' | 'template' }>(
    `/api/matches/${encodeURIComponent(matchId)}/ask`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    },
  );
}
