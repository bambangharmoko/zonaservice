-- Idempotent seed for ZONTRA Built-in CMS Landing Page & Blog Categories.
-- Matches current static defaults in src/components/landing/landingData.ts and src/pages/Index.tsx.

INSERT INTO public.cms_site_settings (key, data)
VALUES (
  'landing_settings',
  '{
    "hero_title": "Lacak progres servis unit Anda secara real-time",
    "hero_subtitle": "Masukkan nomor tiket atau nomor WhatsApp untuk memantau status perbaikan laptop, PC desktop, dan masa garansi servis langsung dari tim teknisi Zona Service Balikpapan.",
    "hero_image": "/images/landing/hero-technician.jpg",
    "hero_image_alt": "Teknisi Zona Service memeriksa laptop di meja kerja modern",
    "seo_title": "Servis Laptop & PC Balikpapan | Zona Service — Lacak Tiket Servis",
    "seo_description": "Zona Service Balikpapan — layanan servis laptop, PC, dan printer terpercaya. Cek estimasi biaya, lacak progres tiket servis real-time, dan konsultasi gratis via WhatsApp.",
    "tracking_placeholder": "No. tiket (G26028) atau WhatsApp",
    "tracking_cta_label": "Lacak Service",
    "workflow_heading": "Alur Servis di Zona Service",
    "workflow_subtitle": "Pantau perbaikan perangkat Anda dengan cepat — mulai dari pelacakan tiket real-time, transparansi garansi, hingga konsultasi langsung.",
    "workflow_cta_label": "Lacak Service Sekarang",
    "faq_heading": "Ada Pertanyaan?\nKami Siap Bantu.",
    "faq_subtitle": "Temukan informasi lengkap seputar pelacakan servis, garansi toko, dan estimasi perbaikan laptop maupun PC desktop Anda.",
    "services_heading": "Jaga Performa Perangkat\nTetap Optimal",
    "cost_guides_heading": "Panduan Estimasi &\nPerawatan Perangkat",
    "bottom_cta_title": "Servis transparan tanpa biaya terselubung — cek unit Anda sekarang juga.",
    "bottom_cta_subtitle": "Masukkan nomor tiket atau WhatsApp terdaftar untuk memantau progres servis langsung dari database toko.",
    "bottom_cta_image": "/images/landing/guide-thermal.jpg",
    "bottom_cta_image_alt": "Komponen pendingin laptop presisi Zona Service",
    "footer_tagline": "Pusat layanan perbaikan independen untuk laptop dan PC desktop di Balikpapan, Kalimantan Timur.",
    "footer_guarantee_text": "Garansi Servis Toko & Transparansi Biaya"
  }'::jsonb
)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.cms_site_settings (key, data)
VALUES (
  'store_info',
  '{
    "brand": "Zona Service",
    "city": "Balikpapan",
    "address": "Jalan Karya Mukti II No 28 RT 26, Balikpapan",
    "addressShort": "Jalan Karya Mukti II No 28 RT 26",
    "phoneDisplay": "+62 851-1708-1297",
    "whatsappUrl": "https://wa.me/6285117081297",
    "email": "zonaservicebalikpapan@gmail.com",
    "hoursOpen": "Senin - Sabtu: 09.00 - 20.00 WITA",
    "hoursClosed": "Minggu & Hari Libur Nasional: Tutup",
    "mapsUrl": "https://maps.app.goo.gl/tvFqv5mW8LnUK5h17",
    "mapsEmbedUrl": "https://maps.google.com/maps?q=Zona+Service@-1.2399723,116.8956648&t=&z=17&ie=UTF8&iwloc=&output=embed"
  }'::jsonb
)
ON CONFLICT (key) DO NOTHING;

-- Nav Links
INSERT INTO public.cms_landing_items (section, slug, title, meta, sort_order, status, published_at)
VALUES
  ('nav_link', 'alur-servis', 'Alur Servis', '{"href":"#alur-servis"}'::jsonb, 0, 'published', NOW()),
  ('nav_link', 'layanan', 'Layanan', '{"href":"#layanan"}'::jsonb, 1, 'published', NOW()),
  ('nav_link', 'panduan-biaya', 'Panduan Biaya', '{"href":"#panduan-biaya"}'::jsonb, 2, 'published', NOW()),
  ('nav_link', 'blog', 'Blog', '{"href":"/blog"}'::jsonb, 3, 'published', NOW()),
  ('nav_link', 'faq', 'FAQ', '{"href":"#faq"}'::jsonb, 4, 'published', NOW()),
  ('nav_link', 'lokasi', 'Lokasi', '{"href":"#lokasi"}'::jsonb, 5, 'published', NOW())
ON CONFLICT (section, slug) DO NOTHING;

-- Workflow Cards (3rd card defaults to WhatsApp consultation, editable in CMS)
INSERT INTO public.cms_landing_items (section, slug, title, body, image_url, image_alt, meta, sort_order, status, published_at)
VALUES
  (
    'workflow_card',
    'realtime',
    'Pantau Status Secara Real-Time',
    'Masukkan nomor tiket atau nomor WhatsApp Anda untuk memantau setiap tahapan pengerjaan langsung dari sistem bengkel.',
    '/images/landing/step-realtime.jpg',
    'Ilustrasi 3D pelacakan status servis real-time',
    '{"pill":"Real-Time","action":"focus-tracking"}'::jsonb,
    0,
    'published',
    NOW()
  ),
  (
    'workflow_card',
    'warranty',
    'Estimasi & Garansi Transparan',
    'Setiap tindakan wajib persetujuan biaya terlebih dahulu, lengkap dengan garansi servis toko yang tercatat jelas di nota.',
    '/images/landing/step-warranty.jpg',
    'Ilustrasi 3D jaminan garansi dan transparansi',
    '{"pill":"Garansi Toko","action":"scroll-guides"}'::jsonb,
    1,
    'published',
    NOW()
  ),
  (
    'workflow_card',
    'consult',
    'Konsultasi Cepat via WhatsApp',
    'Tanyakan gejala kerusakan laptop/PC, ketersediaan sparepart, atau estimasi awal perbaikan langsung dengan tim teknisi kami.',
    '/images/landing/step-ai.jpg',
    'Ilustrasi 3D konsultasi instan Zona Service',
    '{"pill":"Tanya Admin","action":"external-link","cta_url":"https://wa.me/6285117081297"}'::jsonb,
    2,
    'published',
    NOW()
  )
ON CONFLICT (section, slug) DO NOTHING;

-- FAQs
INSERT INTO public.cms_landing_items (section, slug, title, body, meta, sort_order, status, published_at)
VALUES
  (
    'faq',
    'how-to-track',
    'Bagaimana cara melacak status servis di Zona Service?',
    'Pelacakan unit di Zona Service Balikpapan cepat dan transparan — terhubung langsung ke database toko secara real-time:',
    '{"bullets":[{"label":"Masukkan nomor tiket atau WhatsApp","text":"Ketik kode tiket (contoh: G26028) atau nomor WhatsApp terdaftar pada kolom Lacak Service."},{"label":"Pantau progres real-time","text":"Lihat tahapan unit mulai dari Antrean Masuk, Diagnosa, Perbaikan, hingga Siap Diambil."},{"label":"Notifikasi & ambil unit","text":"Setelah lolos quality check, unit siap diambil lengkap dengan nota garansi servis digital."}]}'::jsonb,
    0,
    'published',
    NOW()
  ),
  (
    'faq',
    'warranty-policy',
    'Bagaimana ketentuan garansi servis toko?',
    'Garansi servis hardware mengikuti rincian masa garansi yang tertera pada nota transaksi resmi Zona Service Balikpapan. Untuk layanan instalasi software & OS tersedia garansi kestabilan 1 minggu, serta berlaku kebijakan tanpa biaya jika unit tidak dapat diperbaiki.',
    '{}'::jsonb,
    1,
    'published',
    NOW()
  ),
  (
    'faq',
    'approval-before-repair',
    'Apakah ada konfirmasi sebelum penggantian sparepart?',
    'Ya. Teknisi kami wajib menyampaikan hasil diagnosa beserta estimasi biaya komponen dan jasa terlebih dahulu. Penggantian sparepart hanya dilakukan setelah Anda menyetujui estimasi tersebut — tanpa biaya terselubung.',
    '{}'::jsonb,
    2,
    'published',
    NOW()
  ),
  (
    'faq',
    'supported-services',
    'Apa saja layanan perbaikan yang ditangani Zona Service?',
    'Kami menangani servis laptop dan PC desktop: diagnosa motherboard & mati total, overhaul pendingin dengan thermal paste high-end (Arctic MX-4 / Kingpin), upgrade SSD NVMe & RAM original, rekonstruksi engsel presisi, serta instalasi lisensi Windows & Office asli resmi.',
    '{}'::jsonb,
    3,
    'published',
    NOW()
  )
ON CONFLICT (section, slug) DO NOTHING;

-- Featured Services
INSERT INTO public.cms_landing_items (section, slug, title, body, image_url, image_alt, meta, sort_order, status, published_at)
VALUES
  (
    'featured_service',
    'thermal-overhaul',
    'Perawatan & Thermal Paste High-End',
    'Pembersihan menyeluruh kipas & heatsink dengan aplikasi thermal paste Arctic MX-4 atau Kingpin — suhu lebih dingin dan performa stabil.',
    '/images/landing/service-laptop-repair.jpg',
    'Teknisi membersihkan dan merawat laptop di meja kerja',
    '{"accentBg":"#EAEAEA","swirlColor":"rgba(0,0,0,0.05)","prompt":"Berapa estimasi biaya perawatan dan ganti thermal paste di Zona Service?","cta_url":"https://wa.me/6285117081297"}'::jsonb,
    0,
    'published',
    NOW()
  ),
  (
    'featured_service',
    'ssd-ram-upgrade',
    'Upgrade SSD NVMe & RAM Original',
    'Percepat booting dan multitasking dengan komponen original bergaransi resmi 3–5 tahun sesuai kapasitas pilihan Anda.',
    '/images/landing/guide-upgrade.jpg',
    'Pemasangan SSD NVMe dan modul RAM pada motherboard laptop',
    '{"accentBg":"#EFE0C3","swirlColor":"rgba(181,148,91,0.18)","prompt":"Berapa estimasi biaya upgrade SSD NVMe dan RAM laptop di Zona Service?","cta_url":"https://wa.me/6285117081297"}'::jsonb,
    1,
    'published',
    NOW()
  ),
  (
    'featured_service',
    'motherboard-hinge',
    'Perbaikan Motherboard & Engsel Presisi',
    'Diagnosa mendalam kasus mati total, blue screen, hingga rekonstruksi dudukan baut dan engsel laptop yang kokoh.',
    '/images/landing/guide-motherboard.jpg',
    'Teknisi mendiagnosa motherboard laptop dengan multimeter',
    '{"accentBg":"#DBE4CA","swirlColor":"rgba(118,142,88,0.18)","prompt":"Laptop saya mengalami kendala motherboard atau engsel, bagaimana proses diagnosanya?","cta_url":"https://wa.me/6285117081297"}'::jsonb,
    2,
    'published',
    NOW()
  ),
  (
    'featured_service',
    'windows-license',
    'Lisensi Windows & Office Asli Resmi',
    'Instalasi sistem operasi dan produktivitas 100% original resmi & permanen mulai Rp 150.000 dengan garansi kestabilan.',
    '/images/landing/guide-thermal.jpg',
    'Komponen internal laptop dan perawatan sistem pendingin',
    '{"accentBg":"#DCE8F2","swirlColor":"rgba(77,125,168,0.16)","prompt":"Berapa harga instalasi lisensi Windows dan Office asli di Zona Service?","cta_url":"https://wa.me/6285117081297"}'::jsonb,
    3,
    'published',
    NOW()
  )
ON CONFLICT (section, slug) DO NOTHING;

-- Cost Guides
INSERT INTO public.cms_landing_items (section, slug, title, subtitle, body, image_url, image_alt, meta, sort_order, status, published_at)
VALUES
  (
    'cost_guide',
    'guide-01',
    'Thermal Paste High-End & Overhaul Pendingin.',
    'Termasuk Jasa • Garansi Toko',
    'Menggunakan thermal paste kelas atas seperti Arctic MX-4 atau Kingpin untuk menurunkan suhu kerja CPU/GPU secara optimal. Sudah termasuk jasa pembersihan debu internal kipas dan heatsink.',
    '/images/landing/guide-thermal.jpg',
    'Close-up heatpipe tembaga dan kipas pendingin laptop',
    '{"number":"01","prompt":"Berapa biaya ganti thermal paste Arctic MX-4 atau Kingpin di Zona Service?","cta_url":"https://wa.me/6285117081297"}'::jsonb,
    0,
    'published',
    NOW()
  ),
  (
    'cost_guide',
    'guide-02',
    'Upgrade SSD NVMe, RAM & Lisensi Windows Asli.',
    'Lisensi Resmi Rp 150.000',
    'Pilihan SSD NVMe & RAM original bergaransi resmi 3–5 tahun sesuai kapasitas yang Anda butuhkan. Tersedia juga lisensi Windows & Office 100% asli permanen seharga Rp 150.000.',
    '/images/landing/guide-upgrade.jpg',
    'Instalasi SSD NVMe dan RAM pada laptop',
    '{"number":"02","prompt":"Berapa estimasi biaya upgrade SSD NVMe, RAM, dan pasang Windows asli?","cta_url":"https://wa.me/6285117081297"}'::jsonb,
    1,
    'published',
    NOW()
  ),
  (
    'cost_guide',
    'guide-03',
    'Diagnosa Motherboard & Rekonstruksi Engsel.',
    'Konfirmasi Wajib • No Fix No Fee',
    'Pemeriksaan menyeluruh jalur daya, IC, serta perbaikan dudukan baut dan frame engsel laptop. Estimasi wajib Anda setujui sebelum tindakan — tanpa biaya bila unit tidak dapat diperbaiki.',
    '/images/landing/guide-motherboard.jpg',
    'Pemeriksaan motherboard laptop dengan alat ukur presisi',
    '{"number":"03","prompt":"Bagaimana alur dan estimasi biaya perbaikan motherboard atau engsel laptop?","cta_url":"https://wa.me/6285117081297"}'::jsonb,
    2,
    'published',
    NOW()
  )
ON CONFLICT (section, slug) DO NOTHING;

-- Default Blog Categories
INSERT INTO public.cms_blog_categories (name, slug, description, sort_order)
VALUES
  ('Tips & Panduan', 'tips-panduan', 'Tips perawatan laptop, PC desktop, dan panduan upgrade perangkat.', 0),
  ('Berita Bengkel', 'berita-bengkel', 'Kabar terbaru, promo, dan pengumuman resmi dari Zona Service Balikpapan.', 1)
ON CONFLICT (slug) DO NOTHING;
