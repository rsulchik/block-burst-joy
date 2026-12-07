-- Award wallet money for daily challenge score milestones once per player/day.
CREATE TABLE IF NOT EXISTS public.daily_challenge_reward_claims (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  challenge_date DATE NOT NULL,
  milestone_score INTEGER NOT NULL CHECK (milestone_score IN (1000, 2000, 3000)),
  reward_amount INTEGER NOT NULL CHECK (reward_amount IN (10, 20, 30)),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, challenge_date, milestone_score)
);

ALTER TABLE public.daily_challenge_reward_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.daily_challenge_reward_claims FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.claim_daily_challenge_reward(
  p_challenge_day DATE,
  p_score INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  current_utc_day DATE := (NOW() AT TIME ZONE 'UTC')::DATE;
  total_reward INTEGER := 0;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  IF p_challenge_day IS NULL
    OR p_challenge_day < current_utc_day - 1
    OR p_challenge_day > current_utc_day + 1 THEN
    RAISE EXCEPTION 'Challenge date is outside the allowed daily window';
  END IF;

  IF p_score IS NULL OR p_score < 0 THEN
    RAISE EXCEPTION 'Score must be a non-negative integer';
  END IF;

  WITH milestones(milestone_score, reward_amount) AS (
    VALUES (1000, 10), (2000, 20), (3000, 30)
  ), newly_claimed AS (
    INSERT INTO public.daily_challenge_reward_claims (
      user_id,
      challenge_date,
      milestone_score,
      reward_amount
    )
    SELECT current_user_id, p_challenge_day, milestone_score, reward_amount
    FROM milestones
    WHERE p_score >= milestone_score
    ON CONFLICT (user_id, challenge_date, milestone_score) DO NOTHING
    RETURNING reward_amount
  )
  SELECT COALESCE(SUM(reward_amount), 0)::INTEGER
  INTO total_reward
  FROM newly_claimed;

  IF total_reward > 0 THEN
    PERFORM SET_CONFIG('app.wallet_reward_claim', 'true', TRUE);

    UPDATE public.profiles
    SET wallet_points = wallet_points + total_reward
    WHERE id = current_user_id;
  END IF;

  RETURN total_reward;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_daily_challenge_reward(DATE, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_daily_challenge_reward(DATE, INTEGER) TO authenticated;
