-- Reduce new daily-challenge milestone rewards to 2 / 3 / 5 manat.
-- Existing claims are kept as historical records and are not recalculated.

ALTER TABLE public.daily_challenge_reward_claims
  DROP CONSTRAINT IF EXISTS daily_challenge_reward_claims_reward_amount_check;

ALTER TABLE public.daily_challenge_reward_claims
  ADD CONSTRAINT daily_challenge_reward_claims_reward_amount_check
  CHECK (reward_amount IN (2, 3, 5, 10, 15, 20, 30));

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
    VALUES (1000, 2), (2000, 3), (3000, 5)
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
