-- Make the permanent leaderboard available on deployments where the earlier
-- all-time migration was not applied. Names come from profiles and scores from
-- the permanent best_scores table; no daily scores or wallet data are used.

CREATE OR REPLACE FUNCTION public.get_all_time_leaderboard(limit_count INTEGER DEFAULT 50)
RETURNS TABLE (
  user_id UUID,
  name TEXT,
  score BIGINT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    bs.user_id,
    COALESCE(NULLIF(BTRIM(p.name), ''), 'Unknown') AS name,
    bs.score::BIGINT
  FROM public.best_scores AS bs
  LEFT JOIN public.profiles AS p ON p.id = bs.user_id
  WHERE bs.score >= 0
  ORDER BY bs.score DESC, bs.updated_at ASC, bs.user_id ASC
  LIMIT GREATEST(1, LEAST(COALESCE(limit_count, 50), 100));
$$;

REVOKE ALL ON FUNCTION public.get_all_time_leaderboard(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_all_time_leaderboard(INTEGER) TO anon, authenticated;

-- Never lower a player's permanent record when an old device reconnects.
CREATE OR REPLACE FUNCTION public.save_best_score(p_score INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  saved_score INTEGER;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  IF p_score IS NULL OR p_score < 0 THEN
    RAISE EXCEPTION 'Score must be a non-negative integer';
  END IF;

  INSERT INTO public.best_scores (user_id, score)
  VALUES (current_user_id, p_score)
  ON CONFLICT (user_id) DO UPDATE
    SET score = GREATEST(public.best_scores.score, EXCLUDED.score),
        updated_at = CASE
          WHEN EXCLUDED.score > public.best_scores.score THEN TIMEZONE('utc', NOW())
          ELSE public.best_scores.updated_at
        END
  RETURNING score INTO saved_score;

  RETURN saved_score;
END;
$$;

REVOKE ALL ON FUNCTION public.save_best_score(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_best_score(INTEGER) TO authenticated;
