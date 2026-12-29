import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { COST_GUIDES, type CostGuideItem } from "./landingData";
import { sanitizeClientUrl } from "@/services/cms/cmsService";

interface CostGuidesSectionProps {
  onContactSupport: (prompt: string) => void;
  items?: CostGuideItem[];
  heading?: string;
}

export function CostGuidesSection({
  onContactSupport,
  items = COST_GUIDES,
  heading = "Panduan Estimasi &\nPerawatan Perangkat",
}: CostGuidesSectionProps) {
  const [activeIndex, setActiveIndex] = useState(0);

  const handleAction = (guide: CostGuideItem) => {
    const safeUrl = sanitizeClientUrl(guide.ctaUrl);
    if (safeUrl) {
      window.open(safeUrl, "_blank", "noopener,noreferrer");
      return;
    }
    onContactSupport(guide.prompt);
  };

  return (
    <section id="panduan-biaya" className="bg-white py-14 sm:py-20 md:py-24">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
        {/* Header */}
        <div className="relative flex items-center justify-between md:justify-center mb-8 sm:mb-12 gap-4">
          <h2 className="text-[24px] sm:text-[32px] lg:text-[34px] font-medium text-[#111111] leading-[1.18] tracking-[-0.02em] md:text-center whitespace-pre-line">
            {heading}
          </h2>

          <button
            type="button"
            onClick={() =>
              onContactSupport("Berapa estimasi biaya servis dan sparepart di Zona Service Balikpapan?")
            }
            aria-label="Tanya estimasi biaya ke admin Zona Service"
            className="md:absolute md:right-0 md:top-1/2 md:-translate-y-1/2 shrink-0 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#111318] text-white flex items-center justify-center hover:bg-[#EE543D] transition-colors shadow-sm cursor-pointer"
          >
            <ArrowUpRight className="h-4 w-4" />
          </button>
        </div>

        {/* 3 Numbered Editorial Rows */}
        <div className="space-y-3.5 md:space-y-5">
          {items.map((guide, idx) => {
            const isActive = idx === activeIndex;
            return (
              <div
                key={guide.id}
                onClick={() => setActiveIndex(idx)}
                className="rounded-2xl border border-neutral-200/80 bg-[#FAFAFA] p-4 md:p-0 md:bg-transparent md:border-0 md:rounded-none md:grid md:grid-cols-12 md:gap-6 lg:gap-8 md:items-start cursor-pointer group"
              >
                {/* Tablet & Desktop Left Photo Thumbnail */}
                <div className="hidden md:block md:col-span-4">
                  <div
                    className={`overflow-hidden rounded-[18px] bg-[#F5F5F5] transition-all duration-300 ${
                      isActive ? "h-48 lg:h-52" : "h-[84px]"
                    }`}
                  >
                    <img
                      src={guide.image}
                      alt={guide.imageAlt}
                      className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
                      loading="lazy"
                    />
                  </div>
                </div>

                {/* Content Column (Full width card on mobile, right editorial divider row on tablet/desktop) */}
                <div
                  className={`md:col-span-8 md:border-t md:border-neutral-200 md:pt-5 ${
                    isActive ? "md:pb-4" : "md:py-6"
                  }`}
                >
                  <div className="flex items-start gap-3.5 sm:gap-5 lg:gap-8">
                    {/* Mobile Compact Thumbnail when collapsed */}
                    {!isActive && (
                      <div className="md:hidden w-16 h-12 rounded-lg overflow-hidden bg-neutral-200/70 shrink-0">
                        <img
                          src={guide.image}
                          alt={guide.imageAlt}
                          className="w-full h-full object-cover object-center"
                          loading="lazy"
                        />
                      </div>
                    )}

                    <span
                      className={`w-7 sm:w-9 shrink-0 text-base sm:text-xl font-medium tabular-nums leading-snug transition-colors ${
                        isActive ? "text-[#111111]" : "text-neutral-400 group-hover:text-neutral-700"
                      }`}
                    >
                      {guide.number}
                    </span>

                    <div className="flex-1 min-w-0">
                      <h3
                        className={`text-sm sm:text-lg font-medium leading-snug transition-colors ${
                          isActive ? "text-[#111111]" : "text-neutral-800 group-hover:text-[#111111]"
                        }`}
                      >
                        {guide.title}
                      </h3>

                      <AnimatePresence initial={false}>
                        {isActive && (
                          <motion.div
                            key="details"
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.24, ease: "easeOut" }}
                            className="overflow-hidden"
                          >
                            {/* Mobile Expanded Full-Width Photo */}
                            <div className="md:hidden mt-3.5 overflow-hidden rounded-xl bg-neutral-200/60 h-44">
                              <img
                                src={guide.image}
                                alt={guide.imageAlt}
                                className="w-full h-full object-cover object-center"
                                loading="lazy"
                              />
                            </div>

                            <p className="mt-3 text-xs sm:text-sm text-[#737373] leading-relaxed max-w-xl">
                              {guide.description}
                            </p>

                            <div className="mt-5 sm:mt-6 flex flex-wrap items-center justify-between gap-3">
                              <span className="text-xs font-medium text-neutral-500">
                                {guide.meta}
                              </span>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleAction(guide);
                                }}
                                className="inline-flex items-center justify-center rounded-lg bg-[#111318] hover:bg-[#EE543D] text-white text-xs font-semibold px-5 py-2.5 transition-colors cursor-pointer"
                              >
                                Tanya Estimasi
                              </button>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
