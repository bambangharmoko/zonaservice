-- ZONTRA Built-in CMS Module (Landing Page + Blog + Media + Revisions)
-- Zero extra containers: runs on the existing PostgreSQL 17 instance.

CREATE TABLE IF NOT EXISTS public.cms_site_settings (
  key TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cms_landing_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  section TEXT NOT NULL CHECK (section IN ('nav_link', 'workflow_card', 'faq', 'featured_service', 'cost_guide')),
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  body TEXT,
  image_url TEXT,
  image_alt TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'published', 'archived')),
  published_at TIMESTAMPTZ,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (section, slug)
);

CREATE TABLE IF NOT EXISTS public.cms_blog_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cms_blog_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  excerpt TEXT NOT NULL DEFAULT '',
  content_html TEXT NOT NULL DEFAULT '',
  content_md TEXT NOT NULL DEFAULT '',
  editor_mode TEXT NOT NULL DEFAULT 'wysiwyg' CHECK (editor_mode IN ('wysiwyg', 'markdown')),
  cover_image_url TEXT,
  cover_image_alt TEXT,
  category_id UUID REFERENCES public.cms_blog_categories(id) ON DELETE SET NULL,
  author_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL DEFAULT 'Tim Zona Service',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  seo_title TEXT,
  seo_description TEXT,
  reading_time_minutes INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'published', 'archived')),
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cms_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_path TEXT NOT NULL UNIQUE,
  thumb_path TEXT,
  filename TEXT NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '',
  folder TEXT NOT NULL DEFAULT 'general',
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cms_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('site_setting', 'landing_item', 'blog_post')),
  entity_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  change_summary TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (entity_type, entity_id, version_number)
);

-- Indexes tuned for public read, scheduled promotion, FK lookups, and revision history.
CREATE INDEX IF NOT EXISTS idx_cms_landing_items_public
  ON public.cms_landing_items (section, sort_order ASC)
  WHERE status IN ('published', 'scheduled');

CREATE INDEX IF NOT EXISTS idx_cms_landing_items_due_scheduled
  ON public.cms_landing_items (published_at ASC)
  WHERE status = 'scheduled';

CREATE INDEX IF NOT EXISTS idx_cms_blog_posts_public
  ON public.cms_blog_posts (published_at DESC)
  WHERE status IN ('published', 'scheduled');

CREATE INDEX IF NOT EXISTS idx_cms_blog_posts_due_scheduled
  ON public.cms_blog_posts (published_at ASC)
  WHERE status = 'scheduled';

CREATE INDEX IF NOT EXISTS idx_cms_blog_posts_category_id
  ON public.cms_blog_posts (category_id);

CREATE INDEX IF NOT EXISTS idx_cms_revisions_lookup
  ON public.cms_revisions (entity_type, entity_id, version_number DESC);

CREATE INDEX IF NOT EXISTS idx_cms_revisions_created_at
  ON public.cms_revisions (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cms_media_folder_created
  ON public.cms_media (folder, created_at DESC);

-- Attach existing LISTEN/NOTIFY trigger to CMS tables for realtime updates.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'cms_site_settings',
    'cms_landing_items',
    'cms_blog_categories',
    'cms_blog_posts',
    'cms_media'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_notify_%I ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_notify_%I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.notify_table_change()', t, t);
  END LOOP;
END $$;
