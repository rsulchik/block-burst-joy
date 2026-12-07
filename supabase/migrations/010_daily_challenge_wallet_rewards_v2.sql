-- Daily challenge score milestones add their claimed reward to the wallet once
-- per milestone and challenge date. Existing claims remain claimed and are not
-- credited a second time.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS wallet_points INTEGER NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.protect_wallet_points()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.wallet_points IS DISTINCT FROM OLD.wallet_points
    AND CURRENT_SETTING('app.wallet_reward_claim', TRUE) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Wallet points can only be changed by a reward claim';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_wallet_points ON public.profiles;

CREATE TRIGGER protect_wallet_points
  BEFORE UPDATE OF wallet_points ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_wallet_points();

CREATE TABLE IF NOT EXISTS public.daily_challenge_reward_claims (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  challenge_date DATE NOT NULL,
  milestone_score INTEGER NOT NULL CHECK (milestone_score IN (1000, 2000, 3000)),
  reward_amount INTEGER NOT NULL CHECK (reward_amount IN (5, 10, 15)),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, challenge_date, milestone_score)
);

ALTER TABLE public.daily_challenge_reward_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.daily_challenge_reward_claims FROM anon, authenticated;

ALTER TABLE public.daily_challenge_reward_claims
  DROP CONSTRAINT IF EXISTS daily_challenge_reward_claims_reward_amount_check;

UPDATE public.daily_challenge_reward_claims
SET reward_amount = CASE milestone_score
  WHEN 1000 THEN 5
  WHEN 2000 THEN 10
  WHEN 3000 THEN 15
END
WHERE milestone_score IN (1000, 2000, 3000);

ALTER TABLE public.daily_challenge_reward_claims
  ADD CONSTRAINT daily_challenge_reward_claims_reward_amount_check
  CHECK (reward_amount IN (5, 10, 15));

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
    VALUES (1000, 5), (2000, 10), (3000, 15)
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
