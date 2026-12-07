DROP POLICY IF EXISTS "Withdrawal admin can view requesting player profiles" ON public.profiles;

CREATE POLICY "Withdrawal admin can view requesting player profiles"
  ON public.profiles
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.wallet_withdrawal_requests AS request
      WHERE request.user_id = profiles.id
        AND request.admin_id = (SELECT auth.uid())
    )
  );
