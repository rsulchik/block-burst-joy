-- Ensure the permanent leaderboard exists even when migration 019 was skipped
-- on an older Supabase project. It reads the existing best_scores table and
-- never awards money.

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
    COALESCE(p.name, 'Unknown') AS name,
    bs.score::BIGINT
  FROM public.best_scores AS bs
  LEFT JOIN public.profiles AS p ON p.id = bs.user_id
  ORDER BY bs.score DESC, bs.updated_at ASC, bs.user_id ASC
  LIMIT GREATEST(1, LEAST(COALESCE(limit_count, 50), 100));
$$;

REVOKE ALL ON FUNCTION public.get_all_time_leaderboard(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_all_time_leaderboard(INTEGER) TO anon, authenticated;
