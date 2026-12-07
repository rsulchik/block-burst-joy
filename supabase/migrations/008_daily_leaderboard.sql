-- Keep daily leaderboard entries separate from all-time personal bests.
CREATE TABLE IF NOT EXISTS public.daily_leaderboard_scores (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  score_date DATE NOT NULL,
  score INTEGER NOT NULL CHECK (score >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
  PRIMARY KEY (user_id, score_date)
);

ALTER TABLE public.daily_leaderboard_scores ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.daily_leaderboard_scores FROM anon, authenticated;

CREATE INDEX IF NOT EXISTS daily_leaderboard_by_date_score
  ON public.daily_leaderboard_scores (score_date, score DESC, updated_at ASC);

CREATE OR REPLACE FUNCTION public.record_daily_score(current_score INTEGER)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  current_day DATE := (NOW() AT TIME ZONE 'UTC')::DATE;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF current_score IS NULL OR current_score < 0 THEN
    RAISE EXCEPTION 'Score must be a non-negative integer';
  END IF;

  INSERT INTO public.daily_leaderboard_scores (user_id, score_date, score)
  VALUES (current_user_id, current_day, current_score)
  ON CONFLICT (user_id, score_date) DO UPDATE
  SET score = GREATEST(public.daily_leaderboard_scores.score, EXCLUDED.score),
      updated_at = TIMEZONE('utc', NOW());
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_daily_score(INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_leaderboard(limit_count INTEGER DEFAULT 50)
RETURNS TABLE (
  name TEXT,
  score BIGINT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    COALESCE(p.name, 'Unknown') AS name,
    ds.score::BIGINT
  FROM public.daily_leaderboard_scores AS ds
  LEFT JOIN public.profiles AS p ON p.id = ds.user_id
  WHERE ds.score_date = (NOW() AT TIME ZONE 'UTC')::DATE
  ORDER BY ds.score DESC, ds.updated_at ASC
  LIMIT GREATEST(1, LEAST(COALESCE(limit_count, 50), 100));
$$;

GRANT EXECUTE ON FUNCTION public.get_leaderboard(INTEGER) TO anon, authenticated;
