-- Do not count ads watched before a player was actually referred.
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
     AND already_rewarded_at IS NULL THEN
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

REVOKE ALL ON FUNCTION public.record_referral_ad_view() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_referral_ad_view() FROM anon;
GRANT EXECUTE ON FUNCTION public.record_referral_ad_view() TO authenticated;
