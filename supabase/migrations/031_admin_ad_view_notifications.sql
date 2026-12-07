-- Keep an administrator-visible aggregate of every confirmed native ad view.
-- This is separate from referral_ad_views because the latter only tracks
-- referred players for the referral reward.

CREATE TABLE IF NOT EXISTS public.ad_view_stats (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  player_name TEXT NOT NULL,
  player_phone TEXT NOT NULL DEFAULT '',
  view_count BIGINT NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  last_viewed_at TIMESTAMPTZ
);

ALTER TABLE public.ad_view_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ad_view_stats FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS ad_view_stats_count_idx
  ON public.ad_view_stats (view_count DESC, last_viewed_at DESC);

-- Preserve referral view counts that already existed before this aggregate was
-- introduced. Their exact last-viewed timestamp is unknown, so it stays NULL.
INSERT INTO public.ad_view_stats AS stats (user_id, player_name, player_phone, view_count)
SELECT
  profile.id,
  COALESCE(NULLIF(profile.name, ''), 'Player'),
  COALESCE(profile.phone, ''),
  GREATEST(COALESCE(profile.referral_ad_views, 0), 0)::BIGINT
FROM public.profiles AS profile
WHERE COALESCE(profile.referral_ad_views, 0) > 0
ON CONFLICT (user_id) DO UPDATE
SET
  player_name = EXCLUDED.player_name,
  player_phone = EXCLUDED.player_phone,
  view_count = GREATEST(stats.view_count, EXCLUDED.view_count);

CREATE OR REPLACE FUNCTION public.record_referral_ad_view()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  current_name TEXT;
  current_phone TEXT;
  current_views INTEGER;
  inviter_id UUID;
  already_rewarded_at TIMESTAMPTZ;
  reward_granted BOOLEAN := FALSE;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  SELECT name, phone, referral_ad_views, referred_by, referral_rewarded_at
    INTO current_name, current_phone, current_views, inviter_id, already_rewarded_at
    FROM public.profiles
   WHERE id = current_user_id
   FOR UPDATE;

  IF current_views IS NULL THEN
    RAISE EXCEPTION 'Player profile not found';
  END IF;

  -- This counter is updated for every authenticated player, including players
  -- without a referrer. It is called only after the native SDK confirms a view.
  INSERT INTO public.ad_view_stats AS stats (
    user_id,
    player_name,
    player_phone,
    view_count,
    last_viewed_at
  )
  VALUES (
    current_user_id,
    COALESCE(NULLIF(current_name, ''), 'Player'),
    COALESCE(current_phone, ''),
    1,
    TIMEZONE('utc', NOW())
  )
  ON CONFLICT (user_id) DO UPDATE
  SET
    player_name = EXCLUDED.player_name,
    player_phone = EXCLUDED.player_phone,
    view_count = stats.view_count + 1,
    last_viewed_at = EXCLUDED.last_viewed_at;

  -- Referral rewards still use the original per-referrer counter and rules.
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

CREATE OR REPLACE FUNCTION public.get_admin_ad_view_stats(limit_count INTEGER DEFAULT 100)
RETURNS TABLE (
  user_id UUID,
  player_name TEXT,
  player_phone TEXT,
  view_count BIGINT,
  last_viewed_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id UUID := auth.uid();
BEGIN
  IF current_user_id IS DISTINCT FROM '8cda3ba6-c482-43d9-8f9c-f3cd02b5817b'::UUID THEN
    RAISE EXCEPTION 'Administrator access is required';
  END IF;

  RETURN QUERY
  SELECT
    stats.user_id,
    stats.player_name,
    stats.player_phone,
    stats.view_count,
    stats.last_viewed_at
  FROM public.ad_view_stats AS stats
  WHERE stats.view_count > 0
  ORDER BY stats.view_count DESC, stats.last_viewed_at DESC NULLS LAST, stats.player_name
  LIMIT GREATEST(1, LEAST(COALESCE(limit_count, 100), 100));
END;
$$;

REVOKE ALL ON FUNCTION public.record_referral_ad_view() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_referral_ad_view() TO authenticated;
REVOKE ALL ON FUNCTION public.get_admin_ad_view_stats(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_ad_view_stats(INTEGER) TO authenticated;
