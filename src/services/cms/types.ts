export type CmsStatus = "draft" | "scheduled" | "published" | "archived";

export type CmsLandingSection =
  | "nav_link"
  | "workflow_card"
  | "faq"
  | "featured_service"
  | "cost_guide";

export type CmsEntityType = "site_setting" | "landing_item" | "blog_post";

export interface LandingSettings {
  hero_title: string;
  hero_subtitle: string;
  hero_image: string;
  hero_image_alt: string;
  tracking_placeholder: string;
  tracking_cta_label: string;
  workflow_heading: string;
  workflow_subtitle: string;
  workflow_cta_label: string;
  faq_heading: string;
  faq_subtitle: string;
  services_heading: string;
  cost_guides_heading: string;
  bottom_cta_title: string;
  bottom_cta_subtitle: string;
  bottom_cta_image: string;
  bottom_cta_image_alt: string;
  footer_tagline: string;
  footer_guarantee_text: string;
  seo_title?: string;
  seo_description?: string;
}

export interface StoreInfo {
  brand: string;
  city: string;
  address: string;
  addressShort: string;
  phoneDisplay: string;
  whatsappUrl: string;
  email: string;
  hoursOpen: string;
  hoursClosed: string;
  mapsUrl: string;
  mapsEmbedUrl: string;
}

export interface CmsLandingItem {
  id: string;
  section: CmsLandingSection;
  slug: string;
  title: string;
  subtitle: string | null;
  body: string | null;
  image_url: string | null;
  image_alt: string | null;
  meta: Record<string, unknown>;
  sort_order: number;
  status: CmsStatus;
  published_at: string | null;
  updated_at?: string;
}

export interface CmsPublicLandingPayload {
  settings: Partial<LandingSettings>;
  storeInfo: Partial<StoreInfo>;
  navLinks: CmsLandingItem[];
  workflowCards: CmsLandingItem[];
  faqs: CmsLandingItem[];
  featuredServices: CmsLandingItem[];
  costGuides: CmsLandingItem[];
}

export interface CmsBlogCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  sort_order: number;
  post_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface CmsBlogPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content_html?: string;
  content_md?: string;
  editor_mode?: "wysiwyg" | "markdown";
  cover_image_url: string | null;
  cover_image_alt: string | null;
  category_id: string | null;
  category_name?: string | null;
  category_slug?: string | null;
  author_name: string;
  tags: string[];
  seo_title?: string | null;
  seo_description?: string | null;
  reading_time_minutes: number;
  status?: CmsStatus;
  published_at: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CmsMediaItem {
  id: string;
  storage_path: string;
  thumb_path: string | null;
  filename: string;
  alt_text: string;
  folder: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  created_at: string;
}

export interface CmsRevisionSummary {
  id: string;
  entity_type: CmsEntityType;
  entity_id: string;
  version_number: number;
  change_summary: string | null;
  created_at: string;
  author_name: string | null;
}

export interface CmsRevision extends CmsRevisionSummary {
  snapshot: Record<string, unknown>;
}

export interface CmsOverview {
  blogCounts: Record<CmsStatus, number>;
  landingCounts: Record<CmsStatus, number>;
  mediaCount: number;
  upcomingScheduled: Array<{
    id: string;
    title: string;
    slug: string;
    published_at: string;
    entity_type: "blog_post" | "landing_item";
  }>;
  recentRevisions: Array<{
    id: string;
    entity_type: CmsEntityType;
    entity_id: string;
    version_number: number;
    change_summary: string | null;
    created_at: string;
    author_name: string | null;
  }>;
}
