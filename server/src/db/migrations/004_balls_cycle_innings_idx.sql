CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings_seq
  ON balls (match_id, cycle, innings, seq);
