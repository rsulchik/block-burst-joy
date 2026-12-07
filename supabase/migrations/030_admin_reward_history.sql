-- Persistent reward notifications visible in the administrator profile.
-- This reads the audit queue without marking notifications as acknowledged.

CREATE OR REPLACE FUNCTION public.get_admin_reward_history(limit_count INTEGER DEFAULT 100)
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
  SELECT
    event.id,
    event.user_id,
    event.player_name,
    event.amount,
    event.reason,
    event.created_at
  FROM public.wallet_credit_events AS event
  ORDER BY event.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(limit_count, 100), 100));
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_reward_history(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_reward_history(INTEGER) TO authenticated;
