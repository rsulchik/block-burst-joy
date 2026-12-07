ALTER TABLE public.wallet_withdrawal_requests
  ADD COLUMN IF NOT EXISTS admin_id UUID
  REFERENCES public.profiles(id)
  NOT NULL DEFAULT '8cda3ba6-c482-43d9-8f9c-f3cd02b5817b'::UUID;

CREATE INDEX IF NOT EXISTS wallet_withdrawal_requests_admin_pending_idx
  ON public.wallet_withdrawal_requests (admin_id, requested_at DESC)
  WHERE status = 'pending';

DROP POLICY IF EXISTS "Users can view own wallet withdrawal requests"
  ON public.wallet_withdrawal_requests;
DROP POLICY IF EXISTS "Players and assigned admin can view wallet withdrawal requests"
  ON public.wallet_withdrawal_requests;
CREATE POLICY "Players and assigned admin can view wallet withdrawal requests"
  ON public.wallet_withdrawal_requests
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR admin_id = (SELECT auth.uid()));
