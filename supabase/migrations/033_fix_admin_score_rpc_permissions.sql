-- The score RPC may already exist on databases where migration 032 was
-- applied partially. Restore its execute permission and refresh PostgREST.

ALTER FUNCTION public.admin_add_leaderboard_points(UUID, INTEGER)
  SECURITY DEFINER;

ALTER FUNCTION public.admin_add_leaderboard_points(UUID, INTEGER)
  SET search_path = public, pg_temp;

GRANT EXECUTE ON FUNCTION public.admin_add_leaderboard_points(UUID, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_score_players(INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
