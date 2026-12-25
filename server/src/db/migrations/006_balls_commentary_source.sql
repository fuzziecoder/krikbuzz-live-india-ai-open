ALTER TABLE balls
  ADD COLUMN IF NOT EXISTS commentary_source TEXT CHECK (commentary_source IN ('llm', 'template'));
