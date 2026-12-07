-- Referral RPCs are for signed-in players only.
REVOKE EXECUTE ON FUNCTION public.record_referral_ad_view() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_my_referrals() FROM anon;
GRANT EXECUTE ON FUNCTION public.record_referral_ad_view() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_referrals() TO authenticated;
