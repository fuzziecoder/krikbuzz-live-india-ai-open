ALTER TABLE balls
  ADD COLUMN IF NOT EXISTS cycle INT NOT NULL DEFAULT 1;

WITH ordered AS (
  SELECT
    id,
    match_id,
    seq,
    innings,
    LAG(innings) OVER (PARTITION BY match_id ORDER BY seq) AS prev_innings
  FROM balls
),
computed AS (
  SELECT
    id,
    1 + SUM(CASE WHEN innings = 1 AND prev_innings = 2 THEN 1 ELSE 0 END)
          OVER (PARTITION BY match_id ORDER BY seq)::INT AS new_cycle
  FROM ordered
)
UPDATE balls b
SET cycle = c.new_cycle
FROM computed c
WHERE b.id = c.id AND b.cycle <> c.new_cycle;
