-- Fixes the admin score RPC error:
-- "column reference user_id is ambiguous".
-- The function returns a user_id column, so ON CONFLICT (user_id) can be
-- interpreted as the output variable instead of the table column. Updating
-- first and inserting only when needed avoids that ambiguity and keeps the
-- operation compatible with existing database constraints.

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

  SELECT COALESCE(NULLIF(BTRIM(profile.name), ''), 'Player')
    INTO target_name
    FROM public.profiles AS profile
   WHERE profile.id = p_user_id
   FOR UPDATE;

  IF target_name IS NULL THEN
    RAISE EXCEPTION 'Player profile not found';
  END IF;

  SELECT daily.score
    INTO old_daily_score
    FROM public.daily_leaderboard_scores AS daily
   WHERE daily.user_id = p_user_id
     AND daily.score_date = current_day
   FOR UPDATE;

  new_daily_score := COALESCE(old_daily_score, 0) + p_points;

  UPDATE public.daily_leaderboard_scores AS daily
     SET score = new_daily_score,
         updated_at = TIMEZONE('utc', NOW())
   WHERE daily.user_id = p_user_id
     AND daily.score_date = current_day;

  IF NOT FOUND THEN
    INSERT INTO public.daily_leaderboard_scores (user_id, score_date, score)
    VALUES (p_user_id, current_day, new_daily_score);
  END IF;

  SELECT permanent.score
    INTO old_all_time_score
    FROM public.best_scores AS permanent
   WHERE permanent.user_id = p_user_id
   FOR UPDATE;

  new_all_time_score := COALESCE(old_all_time_score, 0) + p_points;

  UPDATE public.best_scores AS permanent
     SET score = new_all_time_score,
         updated_at = TIMEZONE('utc', NOW())
   WHERE permanent.user_id = p_user_id;

  IF NOT FOUND THEN
    INSERT INTO public.best_scores (user_id, score)
    VALUES (p_user_id, new_all_time_score);
  END IF;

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

ALTER FUNCTION public.admin_add_leaderboard_points(UUID, INTEGER)
  SECURITY DEFINER;

ALTER FUNCTION public.admin_add_leaderboard_points(UUID, INTEGER)
  SET search_path = public, pg_temp;

GRANT EXECUTE ON FUNCTION public.admin_add_leaderboard_points(UUID, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
