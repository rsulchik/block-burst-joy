-- Referral rewards: an inviter earns 5 wallet points once a referred player
-- has completed 50 confirmed ad views.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS referral_ad_views INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS referral_rewarded_at TIMESTAMPTZ;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_referral_ad_views_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_referral_ad_views_check
  CHECK (referral_ad_views >= 0);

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

  IF current_views >= 50
     AND already_rewarded_at IS NULL
     AND inviter_id IS NOT NULL THEN
    PERFORM pg_catalog.set_config('app.wallet_reward_claim', 'true', TRUE);

    UPDATE public.profiles
       SET wallet_points = wallet_points + 5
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

CREATE OR REPLACE FUNCTION public.get_my_referrals()
RETURNS TABLE (
  id UUID,
  name TEXT,
  phone TEXT,
  ad_views INTEGER,
  reward_granted BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p.id,
    p.name,
    p.phone,
    p.referral_ad_views,
    (p.referral_rewarded_at IS NOT NULL)
  FROM public.profiles AS p
  WHERE p.referred_by = auth.uid()
  ORDER BY p.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.record_referral_ad_view() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_my_referrals() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_referral_ad_view() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_my_referrals() FROM anon;
GRANT EXECUTE ON FUNCTION public.record_referral_ad_view() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_referrals() TO authenticated;
