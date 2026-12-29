export interface OrderResult {
  id: string;
  ticket_number: string;
  customer_name: string;
  status: string;
  device_type: string;
  device_brand: string;
  service_type: string;
  created_at: string;
}

export interface NavLinkItem {
  label: string;
  href: string;
}

export interface WorkflowCardItem {
  id: string;
  title: string;
  description: string;
  pill: string;
  image: string;
  imageAlt: string;
  action: "focus-tracking" | "scroll-guides" | "open-ai" | "external-link";
  aiPrompt?: string;
  ctaUrl?: string;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  bullets?: Array<{ label: string; text: string }>;
}

export interface FeaturedServiceItem {
  id: string;
  title: string;
  description: string;
  image: string;
  imageAlt: string;
  accentBg: string;
  swirlColor: string;
  prompt: string;
  ctaUrl?: string;
}

export interface CostGuideItem {
  id: string;
  number: string;
  title: string;
  description: string;
  meta: string;
  image: string;
  imageAlt: string;
  prompt: string;
  ctaUrl?: string;
}

export const NAV_LINKS: NavLinkItem[] = [
  { label: "Alur Servis", href: "#alur-servis" },
  { label: "Layanan", href: "#layanan" },
  { label: "Panduan Biaya", href: "#panduan-biaya" },
  { label: "FAQ", href: "#faq" },
  { label: "Lokasi", href: "#lokasi" },
];

export const WORKFLOW_CARDS: WorkflowCardItem[] = [
  {
    id: "realtime",
    title: "Pantau Status Secara Real-Time",
    description:
      "Masukkan kode tiket, nomor WhatsApp, atau email Anda untuk memantau setiap tahapan pengerjaan langsung dari sistem bengkel.",
    pill: "Real-Time",
    image: "/images/landing/step-realtime-v2.jpg",
    imageAlt: "Ilustrasi 3D pelacakan status servis real-time",
    action: "focus-tracking",
  },
  {
    id: "warranty",
    title: "Estimasi & Garansi Transparan",
    description:
      "Setiap tindakan wajib persetujuan biaya terlebih dahulu, lengkap dengan garansi servis toko yang tercatat jelas di nota.",
    pill: "Garansi Toko",
    image: "/images/landing/step-warranty-v2.jpg",
    imageAlt: "Ilustrasi 3D jaminan garansi dan transparansi",
    action: "scroll-guides",
  },
  {
    id: "whatsapp",
    title: "Konsultasi Cepat via WhatsApp",
    description:
      "Tanyakan gejala kerusakan laptop/PC, ketersediaan sparepart, atau estimasi awal perbaikan langsung dengan tim kami.",
    pill: "Chat WhatsApp",
    image: "/images/landing/step-ai-v2.jpg",
    imageAlt: "Ilustrasi konsultasi cepat via WhatsApp",
    action: "external-link",
    ctaUrl: "https://wa.me/6285117081297",
  },
];

export const FAQ_ITEMS: FaqItem[] = [
  {
    id: "how-to-track",
    question: "Bagaimana cara melacak status servis di Zona Service?",
    answer:
      "Pelacakan unit di Zona Service Balikpapan cepat dan transparan — terhubung langsung ke database toko secara real-time:",
    bullets: [
      {
        label: "Masukkan kode tiket, WhatsApp, atau email",
        text: "Ketik kode tiket (contoh: G26028), nomor WhatsApp, atau email terdaftar pada kolom Lacak Service.",
      },
      {
        label: "Pantau progres real-time",
        text: "Lihat tahapan unit mulai dari Antrean Masuk, Diagnosa, Perbaikan, hingga Siap Diambil.",
      },
      {
        label: "Notifikasi & ambil unit",
        text: "Setelah lolos quality check, unit siap diambil lengkap dengan nota garansi servis digital.",
      },
    ],
  },
  {
    id: "warranty-policy",
    question: "Bagaimana ketentuan garansi servis toko?",
    answer:
      "Garansi servis hardware mengikuti rincian masa garansi yang tertera pada nota transaksi resmi Zona Service Balikpapan. Untuk layanan instalasi software & OS tersedia garansi kestabilan 1 minggu, serta berlaku kebijakan tanpa biaya jika unit tidak dapat diperbaiki.",
  },
  {
    id: "approval-before-repair",
    question: "Apakah ada konfirmasi sebelum penggantian sparepart?",
    answer:
      "Ya. Teknisi kami wajib menyampaikan hasil diagnosa beserta estimasi biaya komponen dan jasa terlebih dahulu. Penggantian sparepart hanya dilakukan setelah Anda menyetujui estimasi tersebut — tanpa biaya terselubung.",
  },
  {
    id: "supported-services",
    question: "Apa saja layanan perbaikan yang ditangani Zona Service?",
    answer:
      "Kami menangani servis laptop dan PC desktop: diagnosa motherboard & mati total, overhaul pendingin dengan thermal paste high-end (Arctic MX-4 / Kingpin), upgrade SSD NVMe & RAM original, rekonstruksi engsel presisi, serta instalasi lisensi Windows & Office asli resmi.",
  },
];

export const FEATURED_SERVICES: FeaturedServiceItem[] = [
  {
    id: "thermal-overhaul",
    title: "Perawatan & Thermal Paste High-End",
    description:
      "Pembersihan menyeluruh kipas & heatsink dengan aplikasi thermal paste Arctic MX-4 atau Kingpin — suhu lebih dingin dan performa stabil.",
    image: "/images/landing/service-laptop-repair.jpg",
    imageAlt: "Teknisi membersihkan dan merawat laptop di meja kerja",
    accentBg: "#EAEAEA",
    swirlColor: "rgba(0,0,0,0.05)",
    prompt: "Berapa estimasi biaya perawatan dan ganti thermal paste di Zona Service?",
  },
  {
    id: "ssd-ram-upgrade",
    title: "Upgrade SSD NVMe & RAM Original",
    description:
      "Percepat booting dan multitasking dengan komponen original bergaransi resmi 3–5 tahun sesuai kapasitas pilihan Anda.",
    image: "/images/landing/guide-upgrade.jpg",
    imageAlt: "Pemasangan SSD NVMe dan modul RAM pada motherboard laptop",
    accentBg: "#EFE0C3",
    swirlColor: "rgba(181,148,91,0.18)",
    prompt: "Berapa estimasi biaya upgrade SSD NVMe dan RAM laptop di Zona Service?",
  },
  {
    id: "motherboard-hinge",
    title: "Perbaikan Motherboard & Engsel Presisi",
    description:
      "Diagnosa mendalam kasus mati total, blue screen, hingga rekonstruksi dudukan baut dan engsel laptop yang kokoh.",
    image: "/images/landing/guide-motherboard.jpg",
    imageAlt: "Teknisi mendiagnosa motherboard laptop dengan multimeter",
    accentBg: "#DBE4CA",
    swirlColor: "rgba(118,142,88,0.18)",
    prompt: "Laptop saya mengalami kendala motherboard atau engsel, bagaimana proses diagnosanya?",
  },
  {
    id: "windows-license",
    title: "Lisensi Windows & Office Asli Resmi",
    description:
      "Instalasi sistem operasi dan produktivitas 100% original resmi & permanen mulai Rp 150.000 dengan garansi kestabilan.",
    image: "/images/landing/guide-thermal.jpg",
    imageAlt: "Komponen internal laptop dan perawatan sistem pendingin",
    accentBg: "#DCE8F2",
    swirlColor: "rgba(77,125,168,0.16)",
    prompt: "Berapa harga instalasi lisensi Windows dan Office asli di Zona Service?",
  },
];

export const COST_GUIDES: CostGuideItem[] = [
  {
    id: "guide-01",
    number: "01",
    title: "Thermal Paste High-End & Overhaul Pendingin.",
    description:
      "Menggunakan thermal paste kelas atas seperti Arctic MX-4 atau Kingpin untuk menurunkan suhu kerja CPU/GPU secara optimal. Sudah termasuk jasa pembersihan debu internal kipas dan heatsink.",
    meta: "Termasuk Jasa • Garansi Toko",
    image: "/images/landing/guide-thermal.jpg",
    imageAlt: "Close-up heatpipe tembaga dan kipas pendingin laptop",
    prompt: "Berapa biaya ganti thermal paste Arctic MX-4 atau Kingpin di Zona Service?",
  },
  {
    id: "guide-02",
    number: "02",
    title: "Upgrade SSD NVMe, RAM & Lisensi Windows Asli.",
    description:
      "Pilihan SSD NVMe & RAM original bergaransi resmi 3–5 tahun sesuai kapasitas yang Anda butuhkan. Tersedia juga lisensi Windows & Office 100% asli permanen seharga Rp 150.000.",
    meta: "Lisensi Resmi Rp 150.000",
    image: "/images/landing/guide-upgrade.jpg",
    imageAlt: "Instalasi SSD NVMe dan RAM pada laptop",
    prompt: "Berapa estimasi biaya upgrade SSD NVMe, RAM, dan pasang Windows asli?",
  },
  {
    id: "guide-03",
    number: "03",
    title: "Diagnosa Motherboard & Rekonstruksi Engsel.",
    description:
      "Pemeriksaan menyeluruh jalur daya, IC, serta perbaikan dudukan baut dan frame engsel laptop. Estimasi wajib Anda setujui sebelum tindakan — tanpa biaya bila unit tidak dapat diperbaiki.",
    meta: "Konfirmasi Wajib • No Fix No Fee",
    image: "/images/landing/guide-motherboard.jpg",
    imageAlt: "Pemeriksaan motherboard laptop dengan alat ukur presisi",
    prompt: "Bagaimana alur dan estimasi biaya perbaikan motherboard atau engsel laptop?",
  },
];

export const STORE_INFO = {
  brand: "Zona Service",
  city: "Balikpapan",
  address: "Jalan Karya Mukti II No 28 RT 26, Balikpapan",
  addressShort: "Jalan Karya Mukti II No 28 RT 26",
  phoneDisplay: "+62 851-1708-1297",
  whatsappUrl: "https://wa.me/6285117081297",
  email: "zonaservicebalikpapan@gmail.com",
  hoursOpen: "Senin - Sabtu: 09.00 - 20.00 WITA",
  hoursClosed: "Minggu & Hari Libur Nasional: Tutup",
  mapsUrl: "https://maps.app.goo.gl/tvFqv5mW8LnUK5h17",
  mapsEmbedUrl:
    "https://maps.google.com/maps?q=Zona+Service@-1.2399723,116.8956648&t=&z=17&ie=UTF8&iwloc=&output=embed",
};
