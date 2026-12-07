-- Reward changes:
--   * an inviter receives 2 manat after a referred player watches 50 ads;
--   * the five daily missions pay one combined reward of 3 manat.

-- Some deployments were created before the five-task daily mission schema.
-- Keep this migration self-contained so the RPCs below always have their
-- backing tables available.
CREATE TABLE IF NOT EXISTS public.daily_tasks (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  target_score INTEGER NOT NULL,
  reward_points INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
  task_date DATE NOT NULL,
  task_key TEXT,
  target_value INTEGER
);

ALTER TABLE public.daily_tasks
  ADD COLUMN IF NOT EXISTS task_date DATE,
  ADD COLUMN IF NOT EXISTS task_key TEXT,
  ADD COLUMN IF NOT EXISTS target_value INTEGER;

CREATE TABLE IF NOT EXISTS public.task_completions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES public.daily_tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.daily_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_completions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.daily_tasks
  DROP CONSTRAINT IF EXISTS daily_tasks_date_task_key_unique;
DROP INDEX IF EXISTS public.daily_tasks_date_task_key_unique;
ALTER TABLE public.daily_tasks
  ADD CONSTRAINT daily_tasks_date_task_key_unique UNIQUE (task_date, task_key);

CREATE UNIQUE INDEX IF NOT EXISTS task_completions_one_reward_per_task
  ON public.task_completions (user_id, task_id);

CREATE TABLE IF NOT EXISTS public.daily_mission_bundle_claims (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  task_date DATE NOT NULL,
  reward_points INTEGER NOT NULL DEFAULT 3 CHECK (reward_points = 3),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
  PRIMARY KEY (user_id, task_date)
);

ALTER TABLE public.daily_mission_bundle_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.daily_mission_bundle_claims FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_referral_ad_view()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  current_views INTEGER;
  inviter_id UUID;
  already_rewarded_at TIMESTAMPTZ;
  reward_granted BOOLEAN := FALSE;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  SELECT referral_ad_views, referred_by, referral_rewarded_at
    INTO current_views, inviter_id, already_rewarded_at
    FROM public.profiles
   WHERE id = current_user_id
   FOR UPDATE;

  IF current_views IS NULL THEN
    RAISE EXCEPTION 'Player profile not found';
  END IF;

  IF inviter_id IS NULL THEN
    RETURN jsonb_build_object(
      'view_count', current_views,
      'reward_granted', FALSE,
      'reward_claimed', FALSE
    );
  END IF;

  current_views := current_views + 1;

  UPDATE public.profiles
     SET referral_ad_views = current_views
   WHERE id = current_user_id;

  IF current_views >= 50 AND already_rewarded_at IS NULL THEN
    PERFORM pg_catalog.set_config('app.wallet_reward_claim', 'true', TRUE);

    UPDATE public.profiles
       SET wallet_points = wallet_points + 2
     WHERE id = inviter_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referrer profile not found';
    END IF;

    UPDATE public.profiles
       SET referral_rewarded_at = NOW()
     WHERE id = current_user_id;

    reward_granted := TRUE;
  END IF;

  RETURN jsonb_build_object(
    'view_count', current_views,
    'reward_granted', reward_granted,
    'reward_claimed', (already_rewarded_at IS NOT NULL OR reward_granted)
  );
END;
$$;

-- Existing and newly-created daily missions no longer carry individual rewards.
CREATE OR REPLACE FUNCTION public.get_daily_tasks()
RETURNS TABLE (
  id UUID,
  title TEXT,
  description TEXT,
  target_score INTEGER,
  task_key TEXT,
  target_value INTEGER,
  reward_points INTEGER,
  created_at TIMESTAMPTZ,
  completed BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_day DATE := (TIMEZONE('UTC', NOW()))::DATE;
BEGIN
  PERFORM pg_advisory_xact_lock(102026);

  INSERT INTO public.daily_tasks (
    title, description, target_score, reward_points, task_date, task_key, target_value
  )
  VALUES
    ('games_10', 'Play 10 games', 10, 0, current_day, 'games_10', 10),
    ('combo_2_5', 'Make 5 double combos', 5, 0, current_day, 'combo_2_5', 5),
    ('combo_3_3', 'Make 3 triple combos', 3, 0, current_day, 'combo_3_3', 3),
    ('score_2222', 'Score 2222 points', 2222, 0, current_day, 'score_2222', 2222),
    ('score_3333', 'Score 3333 points', 3333, 0, current_day, 'score_3333', 3333)
  ON CONFLICT ON CONSTRAINT daily_tasks_date_task_key_unique DO UPDATE
    SET reward_points = 0;

  RETURN QUERY
  SELECT
    task.id,
    task.title,
    task.description,
    task.target_score,
    task.task_key,
    COALESCE(task.target_value, task.target_score),
    0,
    task.created_at,
    EXISTS (
      SELECT 1
      FROM public.task_completions AS completion
      WHERE completion.task_id = task.id
        AND completion.user_id = auth.uid()
    )
  FROM public.daily_tasks AS task
  WHERE task.task_date = current_day
    AND task.task_key IS NOT NULL
  ORDER BY task.created_at ASC, task.task_key ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_daily_task_reward(p_task_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  current_day DATE := (TIMEZONE('UTC', NOW()))::DATE;
  mission_count INTEGER;
  completed_count INTEGER;
  completion_id UUID;
  bundle_claim_id UUID;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  PERFORM pg_advisory_xact_lock(102026);

  IF NOT EXISTS (
    SELECT 1
    FROM public.daily_tasks
    WHERE id = p_task_id
      AND task_date = current_day
      AND task_key IS NOT NULL
  ) THEN
    RETURN 0;
  END IF;

  INSERT INTO public.task_completions (task_id, user_id)
  VALUES (p_task_id, current_user_id)
  ON CONFLICT (user_id, task_id) DO NOTHING
  RETURNING id INTO completion_id;

  SELECT COUNT(*) INTO mission_count
  FROM public.daily_tasks
  WHERE task_date = current_day
    AND task_key IS NOT NULL;

  SELECT COUNT(*) INTO completed_count
  FROM public.daily_tasks AS task
  JOIN public.task_completions AS completion
    ON completion.task_id = task.id
   AND completion.user_id = current_user_id
  WHERE task.task_date = current_day
    AND task.task_key IS NOT NULL;

  IF mission_count < 5 OR completed_count < mission_count THEN
    RETURN 0;
  END IF;

  INSERT INTO public.daily_mission_bundle_claims (user_id, task_date)
  VALUES (current_user_id, current_day)
  ON CONFLICT (user_id, task_date) DO NOTHING
  RETURNING user_id INTO bundle_claim_id;

  IF bundle_claim_id IS NULL THEN
    RETURN 0;
  END IF;

  PERFORM SET_CONFIG('app.wallet_reward_claim', 'true', TRUE);

  UPDATE public.profiles
  SET wallet_points = wallet_points + 3
  WHERE id = current_user_id;

  RETURN 3;
END;
$$;

REVOKE ALL ON FUNCTION public.get_daily_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_daily_tasks() TO authenticated;
REVOKE ALL ON FUNCTION public.claim_daily_task_reward(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_daily_task_reward(UUID) TO authenticated;
