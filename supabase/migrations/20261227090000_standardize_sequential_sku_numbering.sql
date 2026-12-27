-- Migration: Standardize Sequential 4-Digit SKU Numbering (<PREFIX>-0001+) & Renumber Existing Random SKUs
-- Date: 2026-12-27

-- 1. Official Category -> 3-Letter Prefix Mapper (mirrors frontend getCategorySkuPrefix)
CREATE OR REPLACE FUNCTION public.get_category_sku_prefix(p_category TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $function$
DECLARE
  v_clean TEXT := btrim(COALESCE(p_category, ''));
  v_lower TEXT := lower(v_clean);
  v_words TEXT[];
  v_code TEXT := '';
  v_reserved TEXT[] := ARRAY['SRP', 'AKS', 'JSA', 'LCS', 'BHP', 'KSM', 'PRD', 'BRG'];
BEGIN
  IF v_lower = '' THEN
    RETURN 'BRG';
  END IF;

  CASE v_lower
    WHEN 'sparepart' THEN RETURN 'SRP';
    WHEN 'aksesoris' THEN RETURN 'AKS';
    WHEN 'jasa' THEN RETURN 'JSA';
    WHEN 'licensi' THEN RETURN 'LCS';
    WHEN 'lisensi' THEN RETURN 'LCS';
    WHEN 'barang habis pakai' THEN RETURN 'BHP';
    WHEN 'konsumabel' THEN RETURN 'KSM';
    WHEN 'produk' THEN RETURN 'PRD';
    WHEN 'unit' THEN RETURN 'PRD';
    ELSE
      v_words := regexp_split_to_array(
        btrim(regexp_replace(upper(v_clean), '[^A-Z0-9\s]+', ' ', 'g')),
        '\s+'
      );
      v_words := array_remove(v_words, '');

      IF array_length(v_words, 1) IS NULL THEN
        v_code := 'BRG';
      ELSIF array_length(v_words, 1) >= 3 THEN
        v_code := substr(v_words[1], 1, 1) || substr(v_words[2], 1, 1) || substr(v_words[3], 1, 1);
      ELSIF array_length(v_words, 1) = 2 THEN
        IF length(v_words[1]) >= 2 THEN
          v_code := substr(v_words[1], 1, 2) || substr(v_words[2], 1, 1);
        ELSE
          v_code := substr(v_words[1], 1, 1) || substr(v_words[2], 1, 2);
        END IF;
      ELSE
        v_code := substr(v_words[1], 1, 3);
      END IF;

      v_code := substr(rpad(v_code, 3, 'X'), 1, 3);
      IF v_code = ANY(v_reserved) THEN
        v_code := 'K' || substr(v_code, 1, 2);
      END IF;

      RETURN v_code;
  END CASE;
END;
$function$;

-- 2. Normalize existing categories & cleanly renumber legacy/random SKUs starting from 0001
DO $mig$
DECLARE
  v_cat_rec RECORD;
  v_row RECORD;
  v_seq BIGINT;
  v_candidate TEXT;
  v_kept_skus TEXT[];
BEGIN
  -- Trim category whitespace (e.g., 'Aksesoris ' -> 'Aksesoris') and sync is_service for Jasa
  UPDATE public.finance_products
  SET
    category = COALESCE(NULLIF(btrim(category), ''), CASE WHEN is_service THEN 'Jasa' ELSE 'Sparepart' END),
    is_service = CASE WHEN lower(btrim(COALESCE(category, ''))) = 'jasa' THEN true ELSE is_service END
  WHERE category IS NULL
     OR category <> btrim(category)
     OR (lower(btrim(COALESCE(category, ''))) = 'jasa' AND is_service = false);

  CREATE TEMP TABLE _sku_plan (
    id UUID PRIMARY KEY,
    new_sku TEXT NOT NULL
  ) ON COMMIT DROP;

  FOR v_cat_rec IN
    SELECT
      lower(btrim(category)) AS cat_key,
      MIN(btrim(category)) AS cat_label,
      public.get_category_sku_prefix(MIN(btrim(category))) AS prefix,
      COUNT(*) AS total_rows,
      MIN(
        CASE
          WHEN upper(btrim(COALESCE(sku, ''))) ~ ('^' || public.get_category_sku_prefix(category) || '-[0-9]{4,}$')
          THEN (regexp_match(upper(btrim(sku)), '^[A-Z0-9]+-([0-9]+)$'))[1]::bigint
          ELSE NULL
        END
      ) AS min_num
    FROM public.finance_products
    GROUP BY lower(btrim(category))
  LOOP
    -- Identify rows in this category that ALREADY have valid non-timestamp sequential SKUs
    -- A SKU is considered a valid existing sequential code only if it matches ^<PREFIX>-\d{4,}$
    -- AND its numeric value is < 100000 AND (category doesn't start at a huge offset > total_rows + 500)
    SELECT COALESCE(array_agg(upper(btrim(fp.sku))), ARRAY[]::TEXT[])
    INTO v_kept_skus
    FROM public.finance_products fp
    WHERE lower(btrim(fp.category)) = v_cat_rec.cat_key
      AND upper(btrim(COALESCE(fp.sku, ''))) ~ ('^' || v_cat_rec.prefix || '-[0-9]{4,}$')
      AND ((regexp_match(upper(btrim(fp.sku)), '^[A-Z0-9]+-([0-9]+)$'))[1]::bigint) BETWEEN 1 AND GREATEST(v_cat_rec.total_rows + 500, 9999)
      AND COALESCE(v_cat_rec.min_num, 0) <= GREATEST(v_cat_rec.total_rows + 500, 50);

    v_seq := 1;

    FOR v_row IN
      SELECT fp.id, fp.sku
      FROM public.finance_products fp
      WHERE lower(btrim(fp.category)) = v_cat_rec.cat_key
      ORDER BY fp.created_at ASC, fp.id ASC
    LOOP
      -- Skip already-valid sequential rows in this category
      IF upper(btrim(COALESCE(v_row.sku, ''))) = ANY(v_kept_skus) THEN
        CONTINUE;
      END IF;

      LOOP
        v_candidate := v_cat_rec.prefix || '-' || CASE
          WHEN v_seq >= 10000 THEN v_seq::text
          ELSE lpad(v_seq::text, 4, '0')
        END;

        EXIT WHEN NOT (upper(v_candidate) = ANY(v_kept_skus))
              AND NOT EXISTS (SELECT 1 FROM _sku_plan sp WHERE upper(sp.new_sku) = upper(v_candidate))
              AND NOT EXISTS (
                SELECT 1
                FROM public.finance_products fp2
                WHERE upper(btrim(COALESCE(fp2.sku, ''))) = upper(v_candidate)
                  AND lower(btrim(fp2.category)) <> v_cat_rec.cat_key
              );
        v_seq := v_seq + 1;
      END LOOP;

      INSERT INTO _sku_plan (id, new_sku) VALUES (v_row.id, v_candidate);
      v_kept_skus := array_append(v_kept_skus, upper(v_candidate));
      v_seq := v_seq + 1;
    END LOOP;
  END LOOP;

  -- Two-phase update to prevent any UNIQUE constraint collision during swap/renumbering
  UPDATE public.finance_products fp
  SET sku = '__RENUM_' || fp.id::text
  FROM _sku_plan sp
  WHERE fp.id = sp.id;

  UPDATE public.finance_products fp
  SET
    sku = sp.new_sku,
    updated_at = now()
  FROM _sku_plan sp
  WHERE fp.id = sp.id;
END $mig$;

-- 3. Atomic Sequential SKU Generator RPC & BEFORE INSERT Trigger
CREATE OR REPLACE FUNCTION public.generate_next_sku_for_category(p_category TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_cat TEXT := COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), 'Sparepart');
  v_norm_cat TEXT := lower(v_cat);
  v_base_prefix TEXT := public.get_category_sku_prefix(v_cat);
  v_prefix TEXT := v_base_prefix;
  v_attempt INT := 1;
  v_max BIGINT := 0;
  v_next BIGINT := 1;
  v_candidate TEXT;
BEGIN
  -- Ensure prefix isn't already used by a different category
  WHILE EXISTS (
    SELECT 1
    FROM public.finance_products fp
    WHERE btrim(COALESCE(fp.category, '')) <> ''
      AND lower(btrim(fp.category)) <> v_norm_cat
      AND upper(btrim(COALESCE(fp.sku, ''))) LIKE (v_prefix || '-%')
  ) LOOP
    v_attempt := v_attempt + 1;
    EXIT WHEN v_attempt > 99;
    v_prefix := substr(v_base_prefix, 1, 2) || v_attempt::text;
  END LOOP;

  SELECT COALESCE(
    MAX((regexp_match(upper(btrim(fp.sku)), '^' || v_prefix || '-([0-9]+)$'))[1]::bigint),
    0
  )
  INTO v_max
  FROM public.finance_products fp
  WHERE upper(btrim(COALESCE(fp.sku, ''))) ~ ('^' || v_prefix || '-[0-9]+$');

  v_next := v_max + 1;
  LOOP
    v_candidate := v_prefix || '-' || CASE
      WHEN v_next >= 10000 THEN v_next::text
      ELSE lpad(v_next::text, 4, '0')
    END;
    EXIT WHEN NOT EXISTS (
      SELECT 1
      FROM public.finance_products fp
      WHERE upper(btrim(COALESCE(fp.sku, ''))) = upper(v_candidate)
    );
    v_next := v_next + 1;
  END LOOP;

  RETURN v_candidate;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_assign_sequential_sku_finance_products()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  NEW.category := COALESCE(
    NULLIF(btrim(COALESCE(NEW.category, '')), ''),
    CASE WHEN COALESCE(NEW.is_service, false) THEN 'Jasa' ELSE 'Sparepart' END
  );

  IF lower(NEW.category) = 'jasa' THEN
    NEW.is_service := true;
  END IF;

  -- Serialize concurrent inserts per category so MAX+1 never collides
  PERFORM pg_advisory_xact_lock(hashtext('finance_products_sku_' || lower(NEW.category)));

  IF NEW.sku IS NULL OR btrim(NEW.sku) = '' THEN
    NEW.sku := public.generate_next_sku_for_category(NEW.category);
  ELSE
    NEW.sku := btrim(NEW.sku);
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_finance_products_sequential_sku ON public.finance_products;
CREATE TRIGGER trg_finance_products_sequential_sku
  BEFORE INSERT ON public.finance_products
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_assign_sequential_sku_finance_products();

GRANT EXECUTE ON FUNCTION public.get_category_sku_prefix(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_next_sku_for_category(TEXT) TO authenticated;
