-- Let authenticated players request a withdrawal of wallet funds.
-- Requested funds are reserved immediately and returned automatically if the
-- request is marked as rejected by the project owner.

CREATE TABLE IF NOT EXISTS public.wallet_withdrawal_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'rejected')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  email_sent_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS wallet_withdrawal_one_pending_per_user
  ON public.wallet_withdrawal_requests (user_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS wallet_withdrawal_requests_requested_at_idx
  ON public.wallet_withdrawal_requests (requested_at DESC);

ALTER TABLE public.wallet_withdrawal_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wallet_withdrawal_requests FROM anon, authenticated;
GRANT SELECT ON TABLE public.wallet_withdrawal_requests TO authenticated;
GRANT ALL ON TABLE public.wallet_withdrawal_requests TO service_role;

DROP POLICY IF EXISTS "Users can view own wallet withdrawal requests"
  ON public.wallet_withdrawal_requests;
CREATE POLICY "Users can view own wallet withdrawal requests"
  ON public.wallet_withdrawal_requests
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.request_wallet_withdrawal(p_amount INTEGER)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  current_balance INTEGER;
  withdrawal_id UUID;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Withdrawal amount must be positive';
  END IF;

  SELECT wallet_points
    INTO current_balance
    FROM public.profiles
   WHERE id = current_user_id
   FOR UPDATE;

  IF current_balance IS NULL THEN
    RAISE EXCEPTION 'Player profile not found';
  END IF;

  IF p_amount > current_balance THEN
    RAISE EXCEPTION 'Withdrawal amount exceeds wallet balance';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.wallet_withdrawal_requests
     WHERE user_id = current_user_id
       AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'A withdrawal request is already pending';
  END IF;

  PERFORM pg_catalog.set_config('app.wallet_reward_claim', 'true', TRUE);
  UPDATE public.profiles
     SET wallet_points = wallet_points - p_amount
   WHERE id = current_user_id;

  INSERT INTO public.wallet_withdrawal_requests (user_id, amount)
  VALUES (current_user_id, p_amount)
  RETURNING id INTO withdrawal_id;

  RETURN withdrawal_id;
END;
$$;

REVOKE ALL ON FUNCTION public.request_wallet_withdrawal(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_wallet_withdrawal(INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.refund_rejected_wallet_withdrawal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status = 'pending' AND NEW.status = 'rejected' THEN
    PERFORM pg_catalog.set_config('app.wallet_reward_claim', 'true', TRUE);
    UPDATE public.profiles
       SET wallet_points = wallet_points + OLD.amount
     WHERE id = OLD.user_id;
    NEW.processed_at := now();
  ELSIF OLD.status = 'pending' AND NEW.status = 'paid' THEN
    NEW.processed_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS refund_rejected_wallet_withdrawal
  ON public.wallet_withdrawal_requests;
CREATE TRIGGER refund_rejected_wallet_withdrawal
  BEFORE UPDATE OF status ON public.wallet_withdrawal_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.refund_rejected_wallet_withdrawal();

REVOKE ALL ON FUNCTION public.refund_rejected_wallet_withdrawal() FROM PUBLIC, anon, authenticated;
