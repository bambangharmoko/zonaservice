-- Public tracking search by ticket code, phone/WhatsApp number, or email.
-- Returns only the safe public summary columns (same shape as get_public_orders_by_phone).

CREATE INDEX IF NOT EXISTS idx_service_orders_email_lower
  ON public.service_orders (lower(btrim(COALESCE(customer_email, ''))))
  WHERE deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.get_public_orders_by_search(_query text)
RETURNS TABLE(id uuid, ticket_number text, customer_name text, device_type text, device_brand text, device_model text, service_type text, status text, created_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_query text := btrim(COALESCE(_query, ''));
  v_digits text;
  v_local_phone text;
BEGIN
  IF v_query = '' THEN
    RETURN;
  END IF;

  -- Email lookup (case-insensitive exact match).
  IF position('@' in v_query) > 0 THEN
    RETURN QUERY
    SELECT so.id, so.ticket_number, so.customer_name, so.device_type, so.device_brand,
           so.device_model, so.service_type, so.status::text, so.created_at
    FROM public.service_orders so
    WHERE so.deleted_at IS NULL
      AND lower(btrim(COALESCE(so.customer_email, ''))) = lower(v_query)
    ORDER BY so.created_at DESC
    LIMIT 50;
    RETURN;
  END IF;

  -- Ticket code lookup (ticket codes contain letters, e.g. G26028).
  IF v_query ~ '[A-Za-z]' THEN
    RETURN QUERY
    SELECT so.id, so.ticket_number, so.customer_name, so.device_type, so.device_brand,
           so.device_model, so.service_type, so.status::text, so.created_at
    FROM public.service_orders so
    WHERE so.deleted_at IS NULL
      AND so.ticket_number = upper(v_query)
    ORDER BY so.created_at DESC
    LIMIT 50;
    RETURN;
  END IF;

  -- Phone / WhatsApp lookup: normalize local or 62-prefixed numbers to digits only.
  v_digits := regexp_replace(v_query, '\D', '', 'g');
  IF length(v_digits) < 5 THEN
    RETURN;
  END IF;

  v_local_phone := v_digits;
  IF v_digits LIKE '0%' THEN
    v_local_phone := substring(v_digits from 2);
  ELSIF v_digits LIKE '62%' THEN
    v_local_phone := substring(v_digits from 3);
  END IF;
  IF length(v_local_phone) < 4 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT so.id, so.ticket_number, so.customer_name, so.device_type, so.device_brand,
         so.device_model, so.service_type, so.status::text, so.created_at
  FROM public.service_orders so
  WHERE so.deleted_at IS NULL
    AND CASE
          WHEN regexp_replace(COALESCE(so.customer_phone, ''), '\D', '', 'g') LIKE '0%'
            THEN substring(regexp_replace(COALESCE(so.customer_phone, ''), '\D', '', 'g') from 2)
          WHEN regexp_replace(COALESCE(so.customer_phone, ''), '\D', '', 'g') LIKE '62%'
            THEN substring(regexp_replace(COALESCE(so.customer_phone, ''), '\D', '', 'g') from 3)
          ELSE regexp_replace(COALESCE(so.customer_phone, ''), '\D', '', 'g')
        END = v_local_phone
  ORDER BY so.created_at DESC
  LIMIT 50;
END;
$$;
