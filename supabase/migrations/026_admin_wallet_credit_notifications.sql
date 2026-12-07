-- Keep an auditable queue of wallet credits for the administrator.
-- The trigger covers every server-side reward that sets app.wallet_reward_claim.

CREATE TABLE IF NOT EXISTS public.wallet_credit_events (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  player_name TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL DEFAULT 'Wallet credit',
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
  admin_notified_at TIMESTAMPTZ
);

ALTER TABLE public.wallet_credit_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wallet_credit_events FROM anon, authenticated;

CREATE INDEX IF NOT EXISTS wallet_credit_events_pending_idx
  ON public.wallet_credit_events (admin_notified_at, created_at);

CREATE OR REPLACE FUNCTION public.log_wallet_credit_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  reward_claimed TEXT := current_setting('app.wallet_reward_claim', TRUE);
  reward_reason TEXT := COALESCE(
    NULLIF(current_setting('app.wallet_reward_reason', TRUE), ''),
    'Wallet credit'
  );
BEGIN
  IF reward_claimed = 'true' AND NEW.wallet_points > OLD.wallet_points THEN
    INSERT INTO public.wallet_credit_events (
      user_id,
      player_name,
      amount,
      reason
    )
    VALUES (
      NEW.id,
      COALESCE(NULLIF(NEW.name, ''), 'Player'),
      NEW.wallet_points - OLD.wallet_points,
      reward_reason
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.log_wallet_credit_event() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS log_wallet_credit_event ON public.profiles;
CREATE TRIGGER log_wallet_credit_event
  AFTER UPDATE OF wallet_points ON public.profiles
  FOR EACH ROW
  WHEN (NEW.wallet_points > OLD.wallet_points)
  EXECUTE FUNCTION public.log_wallet_credit_event();

CREATE OR REPLACE FUNCTION public.get_pending_wallet_credit_events()
RETURNS TABLE (
  id UUID,
  user_id UUID,
  player_name TEXT,
  amount INTEGER,
  reason TEXT,
  created_at TIMESTAMPTZ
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
  WITH pending AS (
    SELECT event.id
    FROM public.wallet_credit_events AS event
    WHERE event.admin_notified_at IS NULL
    ORDER BY event.created_at ASC
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.wallet_credit_events AS event
  SET admin_notified_at = TIMEZONE('utc', NOW())
  FROM pending
  WHERE event.id = pending.id
  RETURNING event.id, event.user_id, event.player_name, event.amount, event.reason, event.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.get_pending_wallet_credit_events() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_pending_wallet_credit_events() TO authenticated;
