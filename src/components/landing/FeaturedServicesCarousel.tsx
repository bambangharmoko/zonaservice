import { useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, ArrowUpRight, ChevronRight } from "lucide-react";
import { FEATURED_SERVICES, type FeaturedServiceItem } from "./landingData";
import { sanitizeClientUrl } from "@/services/cms/cmsService";

interface FeaturedServicesCarouselProps {
  onContactSupport: (prompt: string) => void;
  items?: FeaturedServiceItem[];
  heading?: string;
}

function SwirlWatermark({ color }: { color: string }) {
  return (
    <svg
      viewBox="0 0 220 220"
      fill="none"
      aria-hidden="true"
      className="pointer-events-none absolute -right-6 bottom-0 w-28 h-28 sm:w-36 sm:h-36 lg:w-44 lg:h-44 opacity-90"
    >
      <path
        d="M36 164C76 116 128 84 146 56C158 38 140 20 120 34C96 50 100 102 146 130C178 150 206 144 218 134"
        stroke={color}
        strokeWidth="34"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FeaturedServicesCarousel({
  onContactSupport,
  items = FEATURED_SERVICES,
  heading = "Jaga Performa Perangkat\nTetap Optimal",
}: FeaturedServicesCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const total = items.length;

  if (total === 0) return null;

  const safeIndex = activeIndex % total;
  const activeService = items[safeIndex];
  const secondaryFirst = total > 1 ? items[(safeIndex + 1) % total] : activeService;
  const secondarySecond = total > 2 ? items[(safeIndex + 2) % total] : secondaryFirst;

  const handleAction = (item: FeaturedServiceItem) => {
    const safeUrl = sanitizeClientUrl(item.ctaUrl);
    if (safeUrl) {
      window.open(safeUrl, "_blank", "noopener,noreferrer");
      return;
    }
    onContactSupport(item.prompt);
  };

  const handleNext = () => {
    setActiveIndex((prev) => (prev + 1) % total);
  };

  return (
    <section id="layanan" className="bg-[#F5F5F5] py-14 sm:py-20 md:py-24">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
        {/* Header Row */}
        <div className="flex items-center justify-between gap-4 mb-8 sm:mb-10">
          <h2 className="text-[24px] sm:text-[32px] lg:text-[34px] font-medium text-[#111111] leading-[1.16] tracking-[-0.02em] whitespace-pre-line">
            {heading}
          </h2>

          <button
            type="button"
            onClick={() =>
              onContactSupport("Halo Zona Service, layanan servis apa saja yang tersedia?")
            }
            aria-label="Tanya admin tentang layanan"
            className="inline-flex items-center gap-3 shrink-0 group cursor-pointer"
          >
            <span className="hidden sm:inline text-[11px] font-semibold tracking-[0.12em] uppercase text-[#111111]">
              Tanya Admin
            </span>
            <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#111318] text-white flex items-center justify-center group-hover:scale-105 group-hover:bg-[#EE543D] transition-all shadow-sm">
              <ArrowUpRight className="h-4 w-4" />
            </span>
          </button>
        </div>

        {/* Asymmetric 3-Card Showcase: Featured full-width + 2 pastel side-by-side on mobile/tablet; 6+3+3 row on desktop */}
        <div className="relative">
          <div className="grid grid-cols-2 lg:grid-cols-12 gap-3 sm:gap-4 lg:gap-5">
            {/* Active Wide Featured Card */}
            <motion.article
              key={activeService.id}
              initial={{ opacity: 0.7, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              style={{ backgroundColor: activeService.accentBg }}
              className="col-span-2 lg:col-span-6 rounded-[20px] sm:rounded-[22px] p-4 sm:p-6 grid grid-cols-1 sm:grid-cols-12 gap-4 sm:gap-5 min-h-0 sm:min-h-[260px] shadow-[0_2px_10px_rgba(0,0,0,0.02)]"
            >
              <div className="sm:col-span-6 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="text-base sm:text-[17px] font-medium text-[#111111] leading-snug">
                    {activeService.title}
                  </h3>
                  <p className="mt-2.5 sm:mt-3 text-xs text-neutral-600 leading-relaxed">
                    {activeService.description}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleAction(activeService)}
                  className="inline-flex items-center gap-3 w-fit group cursor-pointer"
                >
                  <span className="text-xs font-medium text-[#111111]">Selengkapnya</span>
                  <span className="w-8 h-8 rounded-full bg-[#111318] text-white flex items-center justify-center group-hover:bg-[#EE543D] transition-colors">
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              </div>

              <div className="sm:col-span-6 overflow-hidden rounded-[14px] sm:rounded-[16px] bg-white/40 aspect-[16/10] sm:aspect-auto sm:min-h-full">
                <img
                  src={activeService.image}
                  alt={activeService.imageAlt}
                  className="w-full h-full object-cover object-center transition-transform duration-500 hover:scale-105"
                  loading="lazy"
                />
              </div>
            </motion.article>

            {/* Narrow Pastel Card 2 */}
            <motion.article
              key={`${secondaryFirst.id}-slot-1`}
              initial={{ opacity: 0.8 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.25 }}
              style={{ backgroundColor: secondaryFirst.accentBg }}
              onClick={() => setActiveIndex((safeIndex + 1) % total)}
              className="col-span-1 lg:col-span-3 relative overflow-hidden rounded-[18px] sm:rounded-[22px] p-4 sm:p-5 lg:p-6 min-h-[155px] sm:min-h-[185px] lg:min-h-[260px] flex flex-col justify-between cursor-pointer group transition-transform hover:-translate-y-0.5"
            >
              <SwirlWatermark color={secondaryFirst.swirlColor} />
              <h3 className="relative z-10 text-[13px] sm:text-[15px] lg:text-base font-medium text-[#111111] leading-snug max-w-[95%]">
                {secondaryFirst.title}
              </h3>

              <div className="relative z-10 flex items-center justify-between gap-2 pt-4 sm:pt-6">
                <span className="text-[11px] sm:text-xs font-medium text-[#111111]">Lihat</span>
                <button
                  type="button"
                  aria-label={`Tanya detail ${secondaryFirst.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAction(secondaryFirst);
                  }}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#111318] text-white flex items-center justify-center group-hover:bg-[#EE543D] transition-colors cursor-pointer shrink-0"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.article>

            {/* Narrow Pastel Card 3 */}
            <motion.article
              key={`${secondarySecond.id}-slot-2`}
              initial={{ opacity: 0.8 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.25 }}
              style={{ backgroundColor: secondarySecond.accentBg }}
              onClick={() => setActiveIndex((safeIndex + 2) % total)}
              className="col-span-1 lg:col-span-3 relative overflow-hidden rounded-[18px] sm:rounded-[22px] p-4 sm:p-5 lg:p-6 min-h-[155px] sm:min-h-[185px] lg:min-h-[260px] flex flex-col justify-between cursor-pointer group transition-transform hover:-translate-y-0.5"
            >
              <SwirlWatermark color={secondarySecond.swirlColor} />
              <h3 className="relative z-10 text-[13px] sm:text-[15px] lg:text-base font-medium text-[#111111] leading-snug max-w-[95%]">
                {secondarySecond.title}
              </h3>

              <div className="relative z-10 flex items-center justify-between gap-2 pt-4 sm:pt-6">
                <span className="text-[11px] sm:text-xs font-medium text-[#111111]">Lihat</span>
                <button
                  type="button"
                  aria-label={`Tanya detail ${secondarySecond.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAction(secondarySecond);
                  }}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#111318] text-white flex items-center justify-center group-hover:bg-[#EE543D] transition-colors cursor-pointer shrink-0"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.article>
          </div>

          {/* Floating Next Button (Desktop) */}
          <button
            type="button"
            onClick={handleNext}
            aria-label="Layanan berikutnya"
            className="hidden lg:flex items-center justify-center w-10 h-10 rounded-full bg-white border border-black/5 shadow-md text-[#111111] hover:bg-[#111318] hover:text-white transition-all absolute -right-4 top-1/2 -translate-y-1/2 z-20 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          {/* Pagination Dots & Mobile/Tablet Next Control */}
          <div className="mt-5 flex items-center justify-between lg:justify-center gap-3">
            <div className="flex items-center gap-1.5">
              {items.map((svc, idx) => (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Pilih layanan ${svc.title}`}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === safeIndex
                      ? "w-6 bg-[#111318]"
                      : "w-2 bg-neutral-300 hover:bg-neutral-400"
                  }`}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={handleNext}
              aria-label="Layanan berikutnya"
              className="lg:hidden inline-flex items-center gap-1.5 rounded-full bg-white border border-neutral-200 px-3.5 py-1.5 text-xs font-medium text-[#111111] shadow-xs cursor-pointer"
            >
              <span>Berikutnya</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
