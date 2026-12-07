-- Replace the old single score task with five daily missions.
-- Completion remains protected by task_completions' unique user/task index.

ALTER TABLE public.daily_tasks
  ADD COLUMN IF NOT EXISTS task_key TEXT,
  ADD COLUMN IF NOT EXISTS target_value INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS daily_tasks_date_task_key_unique
  ON public.daily_tasks (task_date, task_key);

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
    title,
    description,
    target_score,
    reward_points,
    task_date,
    task_key,
    target_value
  )
  VALUES
    ('games_10', 'Play 10 games', 10, 1, current_day, 'games_10', 10),
    ('combo_2_5', 'Make 5 double combos', 5, 2, current_day, 'combo_2_5', 5),
    ('combo_3_3', 'Make 3 triple combos', 3, 2, current_day, 'combo_3_3', 3),
    ('score_2222', 'Score 2222 points', 2222, 1, current_day, 'score_2222', 2222),
    ('score_3333', 'Score 3333 points', 3333, 2, current_day, 'score_3333', 3333)
  ON CONFLICT (task_date, task_key) DO NOTHING;

  RETURN QUERY
  SELECT
    task.id,
    task.title,
    task.description,
    task.target_score,
    task.task_key,
    COALESCE(task.target_value, task.target_score),
    task.reward_points,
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
  task_reward INTEGER;
  completion_id UUID;
  current_day DATE := (TIMEZONE('UTC', NOW()))::DATE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  SELECT reward_points INTO task_reward
  FROM public.daily_tasks
  WHERE id = p_task_id
    AND task_date = current_day
    AND task_key IS NOT NULL;

  IF task_reward IS NULL THEN
    RETURN 0;
  END IF;

  INSERT INTO public.task_completions (task_id, user_id)
  VALUES (p_task_id, auth.uid())
  ON CONFLICT (user_id, task_id) DO NOTHING
  RETURNING id INTO completion_id;

  IF completion_id IS NULL THEN
    RETURN 0;
  END IF;

  PERFORM SET_CONFIG('app.wallet_reward_claim', 'true', TRUE);

  UPDATE public.profiles
  SET wallet_points = wallet_points + task_reward
  WHERE id = auth.uid();

  RETURN task_reward;
END;
$$;

REVOKE ALL ON FUNCTION public.get_daily_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_daily_tasks() TO authenticated;
REVOKE ALL ON FUNCTION public.claim_daily_task_reward(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_daily_task_reward(UUID) TO authenticated;
