-- Migration: Public Ads Management (public_ads table, ads-banners storage bucket, strict RBAC & Realtime)
-- Date: 2026-12-13

-- 1. Create public_ads table
CREATE TABLE IF NOT EXISTS public.public_ads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  image_url TEXT NOT NULL,
  storage_path TEXT NOT NULL DEFAULT '',
  target_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  start_date TIMESTAMPTZ,
  end_date TIMESTAMPTZ,
  view_count INTEGER NOT NULL DEFAULT 0,
  click_count INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_public_ads_active_schedule
  ON public.public_ads (is_active, start_date, end_date, created_at DESC);

ALTER TABLE public.public_ads REPLICA IDENTITY FULL;
ALTER TABLE public.public_ads ENABLE ROW LEVEL SECURITY;

-- 2. Trigger for updated_at
CREATE OR REPLACE FUNCTION public.set_public_ads_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_public_ads_updated_at ON public.public_ads;
CREATE TRIGGER trg_public_ads_updated_at
  BEFORE UPDATE ON public.public_ads
  FOR EACH ROW
  EXECUTE FUNCTION public.set_public_ads_updated_at();

-- 3. Strict RLS Policies (Anon read active only; Admin/Finance/Owner full manage; Technician blocked)
DROP POLICY IF EXISTS "Anon can view active public ads" ON public.public_ads;
CREATE POLICY "Anon can view active public ads"
  ON public.public_ads
  FOR SELECT
  TO anon
  USING (is_active = true);

DROP POLICY IF EXISTS "Authorized staff can view all public ads" ON public.public_ads;
CREATE POLICY "Authorized staff can view all public ads"
  ON public.public_ads
  FOR SELECT
  TO authenticated
  USING (
    public.is_approved(auth.uid())
    AND (
      public.has_role(auth.uid(), 'owner'::public.app_role)
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'finance'::public.app_role)
    )
  );

DROP POLICY IF EXISTS "Authorized staff can insert public ads" ON public.public_ads;
CREATE POLICY "Authorized staff can insert public ads"
  ON public.public_ads
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_approved(auth.uid())
    AND (
      public.has_role(auth.uid(), 'owner'::public.app_role)
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'finance'::public.app_role)
    )
  );

DROP POLICY IF EXISTS "Authorized staff can update public ads" ON public.public_ads;
CREATE POLICY "Authorized staff can update public ads"
  ON public.public_ads
  FOR UPDATE
  TO authenticated
  USING (
    public.is_approved(auth.uid())
    AND (
      public.has_role(auth.uid(), 'owner'::public.app_role)
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'finance'::public.app_role)
    )
  )
  WITH CHECK (
    public.is_approved(auth.uid())
    AND (
      public.has_role(auth.uid(), 'owner'::public.app_role)
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'finance'::public.app_role)
    )
  );

DROP POLICY IF EXISTS "Authorized staff can delete public ads" ON public.public_ads;
CREATE POLICY "Authorized staff can delete public ads"
  ON public.public_ads
  FOR DELETE
  TO authenticated
  USING (
    public.is_approved(auth.uid())
    AND (
      public.has_role(auth.uid(), 'owner'::public.app_role)
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'finance'::public.app_role)
    )
  );

GRANT SELECT ON public.public_ads TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.public_ads TO authenticated;

-- 4. Safe public metrics RPC (view/click counter for active ads without exposing UPDATE to anon)
CREATE OR REPLACE FUNCTION public.increment_public_ad_metric(
  _ad_id UUID,
  _metric TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _metric = 'view' THEN
    UPDATE public.public_ads
    SET view_count = COALESCE(view_count, 0) + 1
    WHERE id = _ad_id
      AND is_active = true;
  ELSIF _metric = 'click' THEN
    UPDATE public.public_ads
    SET click_count = COALESCE(click_count, 0) + 1
    WHERE id = _ad_id
      AND is_active = true;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_public_ad_metric(UUID, TEXT) TO anon, authenticated;

-- 5. Enable Realtime replication for public_ads
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'public_ads'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.public_ads;
  END IF;
END $$;

-- 6. Create ads-banners storage bucket (public read, 5MB limit, JPEG/PNG/WEBP)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'ads-banners',
  'ads-banners',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

-- Storage policies for ads-banners
DROP POLICY IF EXISTS "Anyone can view ads banners" ON storage.objects;
CREATE POLICY "Anyone can view ads banners"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'ads-banners');

DROP POLICY IF EXISTS "Authorized staff can upload ads banners" ON storage.objects;
CREATE POLICY "Authorized staff can upload ads banners"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'ads-banners'
    AND public.is_approved(auth.uid())
    AND (
      public.has_role(auth.uid(), 'owner'::public.app_role)
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'finance'::public.app_role)
    )
  );

DROP POLICY IF EXISTS "Authorized staff can update ads banners" ON storage.objects;
CREATE POLICY "Authorized staff can update ads banners"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'ads-banners'
    AND public.is_approved(auth.uid())
    AND (
      public.has_role(auth.uid(), 'owner'::public.app_role)
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'finance'::public.app_role)
    )
  )
  WITH CHECK (
    bucket_id = 'ads-banners'
    AND public.is_approved(auth.uid())
    AND (
      public.has_role(auth.uid(), 'owner'::public.app_role)
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'finance'::public.app_role)
    )
  );

DROP POLICY IF EXISTS "Authorized staff can delete ads banners" ON storage.objects;
CREATE POLICY "Authorized staff can delete ads banners"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'ads-banners'
    AND public.is_approved(auth.uid())
    AND (
      public.has_role(auth.uid(), 'owner'::public.app_role)
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'finance'::public.app_role)
    )
  );
