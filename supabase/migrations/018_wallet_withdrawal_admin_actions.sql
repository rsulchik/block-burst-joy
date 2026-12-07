-- Lets the assigned withdrawal admin approve or reject a pending request.
-- The request RPC already reserves funds. The existing status trigger refunds
-- the amount automatically when the admin rejects the request.
CREATE OR REPLACE FUNCTION public.process_wallet_withdrawal(
  p_request_id UUID,
  p_action TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  request_admin_id UUID;
  request_status TEXT;
  next_status TEXT := LOWER(COALESCE(p_action, ''));
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF next_status NOT IN ('paid', 'rejected') THEN
    RAISE EXCEPTION 'Invalid withdrawal action';
  END IF;

  SELECT admin_id, status
    INTO request_admin_id, request_status
    FROM public.wallet_withdrawal_requests
   WHERE id = p_request_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Withdrawal request not found';
  END IF;

  IF request_admin_id IS DISTINCT FROM current_user_id THEN
    RAISE EXCEPTION 'Only the assigned admin can process this request';
  END IF;

  IF request_status <> 'pending' THEN
    RETURN request_status;
  END IF;

  UPDATE public.wallet_withdrawal_requests
     SET status = next_status
   WHERE id = p_request_id AND status = 'pending';

  RETURN next_status;
END;
$$;

REVOKE ALL ON FUNCTION public.process_wallet_withdrawal(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_wallet_withdrawal(UUID, TEXT) TO authenticated;
