WITH ordered AS (
  SELECT
    id,
    match_id,
    seq,
    innings,
    over_num,
    ball_in_over,
    LAG(innings) OVER (PARTITION BY match_id ORDER BY seq) AS prev_innings,
    LAG(over_num) OVER (PARTITION BY match_id ORDER BY seq) AS prev_over_num
  FROM balls
),
computed AS (
  SELECT
    id,
    1 + SUM(
      CASE
        WHEN innings = 1 AND (prev_innings = 2 OR (over_num = 0 AND ball_in_over = 1 AND prev_over_num > 0))
        THEN 1
        ELSE 0
      END
    ) OVER (PARTITION BY match_id ORDER BY seq)::INT AS new_cycle
  FROM ordered
)
UPDATE balls b
SET cycle = c.new_cycle
FROM computed c
WHERE b.id = c.id AND b.cycle <> c.new_cycle;
