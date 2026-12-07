-- Daily leaderboard payouts and a permanent all-time leaderboard.
-- The previous daily leaderboard remains unchanged; these functions expose
-- stable player IDs for client notifications and keep wallet payouts server-side.

CREATE TABLE IF NOT EXISTS public.daily_leaderboard_rewards (
  score_date DATE NOT NULL,
  placement SMALLINT NOT NULL CHECK (placement BETWEEN 1 AND 3),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reward_points INTEGER NOT NULL CHECK (reward_points > 0),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
  PRIMARY KEY (score_date, placement),
  UNIQUE (score_date, user_id)
);

ALTER TABLE public.daily_leaderboard_rewards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.daily_leaderboard_rewards FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_daily_leaderboard(limit_count INTEGER DEFAULT 50)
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
    ds.user_id,
    COALESCE(p.name, 'Unknown') AS name,
    ds.score::BIGINT
  FROM public.daily_leaderboard_scores AS ds
  LEFT JOIN public.profiles AS p ON p.id = ds.user_id
  WHERE ds.score_date = (NOW() AT TIME ZONE 'UTC')::DATE
  ORDER BY ds.score DESC, ds.updated_at ASC, ds.user_id ASC
  LIMIT GREATEST(1, LEAST(COALESCE(limit_count, 50), 100));
$$;

GRANT EXECUTE ON FUNCTION public.get_daily_leaderboard(INTEGER) TO authenticated;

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

GRANT EXECUTE ON FUNCTION public.get_all_time_leaderboard(INTEGER) TO authenticated;

-- Called on app startup. Any authenticated player can trigger the once-per-day
-- settlement, but each placement is protected by a unique database key.
CREATE OR REPLACE FUNCTION public.claim_previous_daily_leaderboard_rewards()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  reward_date DATE := (TIMEZONE('utc', NOW()))::DATE - 1;
  current_user_reward INTEGER := 0;
  inserted_reward INTEGER;
  winner RECORD;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  -- Prevent two devices from settling the same day at the same time.
  PERFORM pg_catalog.pg_advisory_xact_lock(719026);

  FOR winner IN
    WITH ranked_scores AS (
      SELECT
        ds.user_id,
        ROW_NUMBER() OVER (
          ORDER BY ds.score DESC, ds.updated_at ASC, ds.user_id ASC
        )::SMALLINT AS placement
      FROM public.daily_leaderboard_scores AS ds
      WHERE ds.score_date = reward_date
    )
    SELECT
      rs.user_id,
      rs.placement,
      CASE rs.placement
        WHEN 1 THEN 10
        WHEN 2 THEN 5
        WHEN 3 THEN 5
      END AS reward_points
    FROM ranked_scores AS rs
    WHERE rs.placement <= 3
  LOOP
    inserted_reward := NULL;

    INSERT INTO public.daily_leaderboard_rewards (
      score_date,
      placement,
      user_id,
      reward_points
    )
    VALUES (
      reward_date,
      winner.placement,
      winner.user_id,
      winner.reward_points
    )
    ON CONFLICT (score_date, placement) DO NOTHING
    RETURNING reward_points INTO inserted_reward;

    IF inserted_reward IS NOT NULL THEN
      PERFORM pg_catalog.set_config('app.wallet_reward_claim', 'true', TRUE);

      UPDATE public.profiles
      SET wallet_points = wallet_points + inserted_reward
      WHERE id = winner.user_id;

      IF winner.user_id = current_user_id THEN
        current_user_reward := inserted_reward;
      END IF;
    END IF;
  END LOOP;

  RETURN current_user_reward;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_previous_daily_leaderboard_rewards() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_previous_daily_leaderboard_rewards() TO authenticated;

-- Also settle the previous day when the first score of a new day is saved,
-- so payouts do not depend only on opening the app after midnight.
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

  PERFORM public.claim_previous_daily_leaderboard_rewards();

  INSERT INTO public.daily_leaderboard_scores (user_id, score_date, score)
  VALUES (current_user_id, current_day, current_score)
  ON CONFLICT (user_id, score_date) DO UPDATE
  SET score = GREATEST(public.daily_leaderboard_scores.score, EXCLUDED.score),
      updated_at = TIMEZONE('utc', NOW());
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_daily_score(INTEGER) TO authenticated;
