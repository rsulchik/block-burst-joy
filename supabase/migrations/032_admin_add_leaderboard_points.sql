-- Allow only the administrator to add leaderboard points to a player.
-- The adjustment is visible in today's leaderboard and in the permanent top.

CREATE TABLE IF NOT EXISTS public.admin_score_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  score_date DATE NOT NULL,
  points_added INTEGER NOT NULL CHECK (points_added > 0),
  daily_score_after INTEGER NOT NULL CHECK (daily_score_after >= 0),
  all_time_score_after INTEGER NOT NULL CHECK (all_time_score_after >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.admin_score_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_score_adjustments FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS admin_score_adjustments_created_idx
  ON public.admin_score_adjustments (created_at DESC);

CREATE OR REPLACE FUNCTION public.get_admin_score_players(limit_count INTEGER DEFAULT 1000)
RETURNS TABLE (
  user_id UUID,
  player_name TEXT,
  player_phone TEXT,
  daily_score INTEGER,
  all_time_score INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  current_day DATE := (TIMEZONE('utc', NOW()))::DATE;
BEGIN
  IF current_user_id IS DISTINCT FROM '8cda3ba6-c482-43d9-8f9c-f3cd02b5817b'::UUID THEN
    RAISE EXCEPTION 'Administrator access is required';
  END IF;

  RETURN QUERY
  SELECT
    profile.id,
    COALESCE(NULLIF(BTRIM(profile.name), ''), 'Player'),
    COALESCE(profile.phone, ''),
    COALESCE(daily.score, 0),
    COALESCE(permanent.score, 0)
  FROM public.profiles AS profile
  LEFT JOIN public.daily_leaderboard_scores AS daily
    ON daily.user_id = profile.id AND daily.score_date = current_day
  LEFT JOIN public.best_scores AS permanent
    ON permanent.user_id = profile.id
  ORDER BY LOWER(COALESCE(profile.name, '')) ASC, profile.id ASC
  LIMIT GREATEST(1, LEAST(COALESCE(limit_count, 1000), 1000));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_add_leaderboard_points(
  p_user_id UUID,
  p_points INTEGER
)
RETURNS TABLE (
  user_id UUID,
  player_name TEXT,
  points_added INTEGER,
  daily_score INTEGER,
  all_time_score INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  current_day DATE := (TIMEZONE('utc', NOW()))::DATE;
  target_name TEXT;
  old_daily_score INTEGER;
  new_daily_score INTEGER;
  old_all_time_score INTEGER;
  new_all_time_score INTEGER;
BEGIN
  IF current_user_id IS DISTINCT FROM '8cda3ba6-c482-43d9-8f9c-f3cd02b5817b'::UUID THEN
    RAISE EXCEPTION 'Administrator access is required';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'A player is required';
  END IF;

  IF p_points IS NULL OR p_points < 1 OR p_points > 1000000 THEN
    RAISE EXCEPTION 'Points must be between 1 and 1000000';
  END IF;

  SELECT COALESCE(NULLIF(BTRIM(name), ''), 'Player')
    INTO target_name
    FROM public.profiles
   WHERE id = p_user_id
   FOR UPDATE;

  IF target_name IS NULL THEN
    RAISE EXCEPTION 'Player profile not found';
  END IF;

  SELECT score
    INTO old_daily_score
    FROM public.daily_leaderboard_scores
   WHERE user_id = p_user_id AND score_date = current_day
   FOR UPDATE;

  new_daily_score := COALESCE(old_daily_score, 0) + p_points;

  INSERT INTO public.daily_leaderboard_scores (user_id, score_date, score)
  VALUES (p_user_id, current_day, new_daily_score)
  ON CONFLICT (user_id, score_date) DO UPDATE
    SET score = EXCLUDED.score,
        updated_at = TIMEZONE('utc', NOW());

  SELECT score
    INTO old_all_time_score
    FROM public.best_scores
   WHERE user_id = p_user_id
   FOR UPDATE;

  new_all_time_score := COALESCE(old_all_time_score, 0) + p_points;

  INSERT INTO public.best_scores (user_id, score)
  VALUES (p_user_id, new_all_time_score)
  ON CONFLICT (user_id) DO UPDATE
    SET score = EXCLUDED.score,
        updated_at = TIMEZONE('utc', NOW());

  INSERT INTO public.admin_score_adjustments (
    admin_id,
    user_id,
    score_date,
    points_added,
    daily_score_after,
    all_time_score_after
  )
  VALUES (
    current_user_id,
    p_user_id,
    current_day,
    p_points,
    new_daily_score,
    new_all_time_score
  );

  RETURN QUERY SELECT p_user_id, target_name, p_points, new_daily_score, new_all_time_score;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_score_players(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_score_players(INTEGER) TO authenticated;
REVOKE ALL ON FUNCTION public.admin_add_leaderboard_points(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_add_leaderboard_points(UUID, INTEGER) TO authenticated;
