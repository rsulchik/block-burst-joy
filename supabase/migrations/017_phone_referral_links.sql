-- New referral links use the inviter's phone number as digits only.
-- Legacy UUID-derived referral codes remain accepted for existing links.
CREATE OR REPLACE FUNCTION public.is_referral_code_valid(p_referral_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  normalized_code TEXT := LOWER(REGEXP_REPLACE(COALESCE(p_referral_code, ''), '[^a-zA-Z0-9]', '', 'g'));
  normalized_phone TEXT := REGEXP_REPLACE(COALESCE(p_referral_code, ''), '[^0-9]', '', 'g');
BEGIN
  RETURN EXISTS (
    SELECT 1
      FROM public.profiles AS p
     WHERE (
       normalized_phone <> ''
       AND REGEXP_REPLACE(COALESCE(p.phone, ''), '[^0-9]', '', 'g') = normalized_phone
     )
        OR LOWER(p.referral_code) = normalized_code
        OR (
          CHAR_LENGTH(normalized_code) = 8
          AND LEFT(LOWER(p.referral_code), 8) = normalized_code
        )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_referral_code(p_referral_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  normalized_code TEXT := LOWER(REGEXP_REPLACE(COALESCE(p_referral_code, ''), '[^a-zA-Z0-9]', '', 'g'));
  normalized_phone TEXT := REGEXP_REPLACE(COALESCE(p_referral_code, ''), '[^0-9]', '', 'g');
  referrer_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required';
  END IF;

  SELECT p.id INTO referrer_id
    FROM public.profiles AS p
   WHERE (
     normalized_phone <> ''
     AND REGEXP_REPLACE(COALESCE(p.phone, ''), '[^0-9]', '', 'g') = normalized_phone
   )
      OR LOWER(p.referral_code) = normalized_code
      OR (
        CHAR_LENGTH(normalized_code) = 8
        AND LEFT(LOWER(p.referral_code), 8) = normalized_code
      )
   LIMIT 1;

  IF referrer_id IS NULL OR referrer_id = auth.uid() THEN
    RETURN FALSE;
  END IF;

  UPDATE public.profiles
     SET referred_by = referrer_id
   WHERE id = auth.uid() AND referred_by IS NULL;

  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  normalized_code TEXT := LOWER(REGEXP_REPLACE(
    COALESCE(NEW.raw_user_meta_data->>'referral_code', ''),
    '[^a-zA-Z0-9]',
    '',
    'g'
  ));
  normalized_phone TEXT := REGEXP_REPLACE(
    COALESCE(NEW.raw_user_meta_data->>'referral_code', ''),
    '[^0-9]',
    '',
    'g'
  );
  referrer_id UUID;
BEGIN
  SELECT p.id INTO referrer_id
    FROM public.profiles AS p
   WHERE (
     normalized_phone <> ''
     AND REGEXP_REPLACE(COALESCE(p.phone, ''), '[^0-9]', '', 'g') = normalized_phone
   )
      OR LOWER(p.referral_code) = normalized_code
      OR (
        CHAR_LENGTH(normalized_code) = 8
        AND LEFT(LOWER(p.referral_code), 8) = normalized_code
      )
   LIMIT 1;

  INSERT INTO public.profiles (id, name, phone, referral_code, referred_by)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'name', 'Player'),
    COALESCE(NEW.raw_user_meta_data->>'phone', ''),
    LOWER(SUBSTRING(REPLACE(NEW.id::TEXT, '-', '') FROM 1 FOR 12)),
    CASE WHEN referrer_id = NEW.id THEN NULL ELSE referrer_id END
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.is_referral_code_valid(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_referral_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_referral_code_valid(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_referral_code(TEXT) TO authenticated;
