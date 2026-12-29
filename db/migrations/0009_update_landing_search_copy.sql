-- Refresh seeded landing search copy to mention email lookup without overwriting custom CMS edits.

UPDATE public.cms_site_settings
SET data = data || jsonb_strip_nulls(jsonb_build_object(
  'hero_subtitle',
  CASE
    WHEN data->>'hero_subtitle' = 'Masukkan nomor tiket atau nomor WhatsApp untuk memantau status perbaikan laptop, PC desktop, dan masa garansi servis langsung dari tim teknisi Zona Service Balikpapan.'
      THEN 'Masukkan kode tiket, nomor WhatsApp, atau email untuk memantau status perbaikan laptop, PC desktop, dan masa garansi servis langsung dari tim teknisi Zona Service Balikpapan.'
  END,
  'tracking_placeholder',
  CASE
    WHEN data->>'tracking_placeholder' = 'No. tiket (G26028) atau WhatsApp'
      THEN 'Kode tiket (G26028), WhatsApp, atau email'
  END,
  'bottom_cta_subtitle',
  CASE
    WHEN data->>'bottom_cta_subtitle' = 'Masukkan nomor tiket atau WhatsApp terdaftar untuk memantau progres servis langsung dari database toko.'
      THEN 'Masukkan kode tiket, nomor WhatsApp, atau email terdaftar untuk memantau progres servis langsung dari database toko.'
  END
))
WHERE key = 'landing_settings';

UPDATE public.cms_landing_items
SET body = 'Masukkan kode tiket, nomor WhatsApp, atau email Anda untuk memantau setiap tahapan pengerjaan langsung dari sistem bengkel.'
WHERE section = 'workflow_card'
  AND slug = 'realtime'
  AND body = 'Masukkan nomor tiket atau nomor WhatsApp Anda untuk memantau setiap tahapan pengerjaan langsung dari sistem bengkel.';

UPDATE public.cms_landing_items
SET meta = jsonb_set(
  meta,
  '{bullets,0}',
  '{"label":"Masukkan kode tiket, WhatsApp, atau email","text":"Ketik kode tiket (contoh: G26028), nomor WhatsApp, atau email terdaftar pada kolom Lacak Service."}'::jsonb,
  true
)
WHERE section = 'faq'
  AND slug = 'how-to-track'
  AND meta->'bullets'->0->>'label' = 'Masukkan nomor tiket atau WhatsApp';
