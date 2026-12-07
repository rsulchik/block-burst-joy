-- Replace cash-paying daily missions with a server-side ticket draw.
-- Each completed task gives one ticket; completing all five gives one bonus
-- ticket. A completed day is drawn once, with up to three weighted winners.

CREATE TABLE IF NOT EXISTS public.daily_task_draws (
  task_date DATE PRIMARY KEY,
  draw_seed TEXT NOT NULL,
  inputs JSONB NOT NULL DEFAULT '{}'::JSONB,
  winner_count SMALLINT NOT NULL CHECK (winner_count BETWEEN 0 AND 3),
  total_prize_points INTEGER NOT NULL DEFAULT 0 CHECK (total_prize_points >= 0),
  winners JSONB NOT NULL DEFAULT '[]'::JSONB,
  drawn_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.daily_task_draws ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.daily_task_draws FROM anon, authenticated;

CREATE INDEX IF NOT EXISTS task_completions_task_id_idx
  ON public.task_completions (task_id);

-- Ashgabat has a fixed UTC+5 offset, and the daily task boundary must be the
-- same on the client and on the server.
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
  current_day DATE := (TIMEZONE('Asia/Ashgabat', NOW()))::DATE;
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
    ('games_10', 'Play 10 games', 10, 0, current_day, 'games_10', 10),
    ('score_2222', 'Score 2222 points', 2222, 0, current_day, 'score_2222', 2222),
    ('score_3333', 'Score 3333 points', 3333, 0, current_day, 'score_3333', 3333),
    ('combo_2_5', 'Make 5 double combos', 5, 0, current_day, 'combo_2_5', 5),
    ('combo_3_3', 'Make 3 triple combos', 3, 0, current_day, 'combo_3_3', 3)
  ON CONFLICT ON CONSTRAINT daily_tasks_date_task_key_unique DO UPDATE
    SET title = EXCLUDED.title,
        description = EXCLUDED.description,
        target_score = EXCLUDED.target_score,
        target_value = EXCLUDED.target_value,
        reward_points = 0;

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
    AND task.task_key IN ('games_10', 'score_2222', 'score_3333', 'combo_2_5', 'combo_3_3')
  ORDER BY array_position(
    ARRAY['games_10', 'score_2222', 'score_3333', 'combo_2_5', 'combo_3_3']::TEXT[],
    task.task_key
  );
END;
$$;

-- Records one ticket. It intentionally does not credit the wallet.
CREATE OR REPLACE FUNCTION public.claim_daily_task_reward(p_task_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  current_day DATE := (TIMEZONE('Asia/Ashgabat', NOW()))::DATE;
  completion_id UUID;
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
      AND task_key IN ('games_10', 'score_2222', 'score_3333', 'combo_2_5', 'combo_3_3')
  ) THEN
    RETURN 0;
  END IF;

  INSERT INTO public.task_completions (task_id, user_id)
  VALUES (p_task_id, current_user_id)
  ON CONFLICT (user_id, task_id) DO NOTHING
  RETURNING id INTO completion_id;

  RETURN CASE WHEN completion_id IS NULL THEN 0 ELSE 1 END;
END;
$$;

-- Rejection sampling avoids modulo bias while using pgcrypto's secure random
-- bytes instead of a predictable database PRNG.
CREATE OR REPLACE FUNCTION public.secure_random_below(p_max BIGINT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  signed_value BIGINT;
  unsigned_value NUMERIC;
  limit_value NUMERIC;
BEGIN
  IF p_max IS NULL OR p_max <= 0 THEN
    RAISE EXCEPTION 'The random upper bound must be positive';
  END IF;

  limit_value := FLOOR(18446744073709551616::NUMERIC / p_max) * p_max;

  LOOP
    signed_value := ('x' || ENCODE(extensions.gen_random_bytes(8), 'hex'))::BIT(64)::BIGINT;
    unsigned_value := CASE
      WHEN signed_value < 0 THEN signed_value::NUMERIC + 18446744073709551616::NUMERIC
      ELSE signed_value::NUMERIC
    END;

    IF unsigned_value < limit_value THEN
      RETURN MOD(unsigned_value, p_max)::BIGINT;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_daily_task_draws()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  current_day DATE := (TIMEZONE('Asia/Ashgabat', NOW()))::DATE;
  task_day RECORD;
  participant RECORD;
  draw_order INTEGER;
  selected_user_id UUID;
  selected_tickets BIGINT;
  participant_count INTEGER;
  winner_count INTEGER;
  total_tickets BIGINT;
  original_total_tickets BIGINT;
  pick BIGINT;
  cumulative_tickets BIGINT;
  draw_seed TEXT;
  winners_json JSONB;
  inputs_json JSONB;
  active_task_keys TEXT[];
  active_task_count INTEGER;
  pick_values JSONB := '[]'::JSONB;
  settled_count INTEGER := 0;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  -- Prevent two app sessions from paying the same day at the same time.
  PERFORM pg_advisory_xact_lock(927026);

  CREATE TEMP TABLE draw_pool (
    user_id UUID PRIMARY KEY,
    tickets BIGINT NOT NULL
  ) ON COMMIT DROP;

  CREATE TEMP TABLE draw_winners (
    draw_order INTEGER NOT NULL,
    user_id UUID NOT NULL,
    tickets BIGINT NOT NULL,
    amount INTEGER NOT NULL
  ) ON COMMIT DROP;

  FOR task_day IN
    SELECT DISTINCT task.task_date
    FROM public.daily_tasks AS task
    WHERE task.task_date < current_day
      AND task.task_key IN (
        'games_10', 'score_2222', 'score_3333', 'combo_2_5', 'combo_3_3',
        'games_3', 'score_2000', 'combo_3_1'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.daily_task_draws AS draw
        WHERE draw.task_date = task.task_date
      )
    ORDER BY task.task_date
  LOOP
    TRUNCATE draw_pool, draw_winners;
    pick_values := '[]'::JSONB;

    -- New five-task days take precedence. The fallback keeps tickets from a
    -- three-task day that ended during the previous configuration from being
    -- silently lost during the rollout.
    SELECT ARRAY_AGG(task.task_key ORDER BY task.task_key), COUNT(*)::INTEGER
      INTO active_task_keys, active_task_count
    FROM public.daily_tasks AS task
    WHERE task.task_date = task_day.task_date
      AND task.task_key IN ('games_10', 'score_2222', 'score_3333', 'combo_2_5', 'combo_3_3');

    IF COALESCE(active_task_count, 0) = 0 THEN
      SELECT ARRAY_AGG(task.task_key ORDER BY task.task_key), COUNT(*)::INTEGER
        INTO active_task_keys, active_task_count
      FROM public.daily_tasks AS task
      WHERE task.task_date = task_day.task_date
        AND task.task_key IN ('games_3', 'score_2000', 'combo_3_1');
    END IF;

    IF COALESCE(active_task_count, 0) = 0 THEN
      CONTINUE;
    END IF;

    INSERT INTO draw_pool (user_id, tickets)
    SELECT
      completion.user_id,
      COUNT(DISTINCT completion.task_id)::BIGINT
        + CASE WHEN COUNT(DISTINCT completion.task_id) = active_task_count THEN 1 ELSE 0 END
    FROM public.task_completions AS completion
    JOIN public.daily_tasks AS task ON task.id = completion.task_id
    WHERE task.task_date = task_day.task_date
      AND task.task_key = ANY(active_task_keys)
    GROUP BY completion.user_id;

    SELECT COUNT(*)::INTEGER, COALESCE(SUM(pool.tickets), 0)::BIGINT
      INTO participant_count, total_tickets
    FROM draw_pool AS pool;

    original_total_tickets := total_tickets;
    winner_count := LEAST(3, participant_count);
    draw_seed := ENCODE(extensions.gen_random_bytes(32), 'hex');

    FOR draw_order IN 1..winner_count LOOP
      pick := public.secure_random_below(total_tickets);
      pick_values := pick_values || TO_JSONB(pick);
      cumulative_tickets := 0;
      selected_user_id := NULL;
      selected_tickets := NULL;

      FOR participant IN
        SELECT pool.user_id, pool.tickets
        FROM draw_pool AS pool
        ORDER BY pool.user_id
      LOOP
        cumulative_tickets := cumulative_tickets + participant.tickets;
        IF pick < cumulative_tickets THEN
          selected_user_id := participant.user_id;
          selected_tickets := participant.tickets;
          EXIT;
        END IF;
      END LOOP;

      IF selected_user_id IS NULL OR selected_tickets IS NULL THEN
        RAISE EXCEPTION 'Could not select a daily task draw winner';
      END IF;

      INSERT INTO draw_winners (draw_order, user_id, tickets, amount)
      VALUES (draw_order, selected_user_id, selected_tickets, 5);

      PERFORM SET_CONFIG(
        'app.wallet_reward_reason',
        FORMAT('Daily task draw %s place (%s)', draw_order, task_day.task_date),
        TRUE
      );
      PERFORM SET_CONFIG('app.wallet_reward_claim', 'true', TRUE);

      UPDATE public.profiles
      SET wallet_points = wallet_points + 5
      WHERE id = selected_user_id;

      DELETE FROM draw_pool WHERE user_id = selected_user_id;
      total_tickets := total_tickets - selected_tickets;
    END LOOP;

    SELECT COALESCE(
      JSONB_AGG(
        JSONB_BUILD_OBJECT(
          'draw_order', winner.draw_order,
          'user_id', winner.user_id,
          'tickets', winner.tickets,
          'amount', winner.amount
        ) ORDER BY winner.draw_order
      ),
      '[]'::JSONB
    )
    INTO winners_json
    FROM draw_winners AS winner;

    inputs_json := JSONB_BUILD_OBJECT(
      'task_date', task_day.task_date,
      'task_keys', TO_JSONB(active_task_keys),
      'task_count', active_task_count,
      'participant_count', participant_count,
      'total_tickets', original_total_tickets,
      'winner_reward', 5,
      'random_picks', pick_values
    );

    INSERT INTO public.daily_task_draws (
      task_date,
      draw_seed,
      inputs,
      winner_count,
      total_prize_points,
      winners
    )
    VALUES (
      task_day.task_date,
      draw_seed,
      inputs_json,
      winner_count,
      winner_count * 5,
      winners_json
    );

    settled_count := settled_count + 1;
  END LOOP;

  RETURN settled_count;
END;
$$;

REVOKE ALL ON FUNCTION public.get_daily_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_daily_tasks() TO authenticated;
REVOKE ALL ON FUNCTION public.claim_daily_task_reward(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_daily_task_reward(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.secure_random_below(BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_daily_task_draws() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_daily_task_draws() TO authenticated;
