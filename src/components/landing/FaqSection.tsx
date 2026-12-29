import { useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Plus, X } from "lucide-react";
import { FAQ_ITEMS, type FaqItem } from "./landingData";

interface FaqSectionProps {
  onContactSupport: (prompt: string) => void;
  items?: FaqItem[];
  heading?: string;
  subtitle?: string;
}

export function FaqSection({
  onContactSupport,
  items = FAQ_ITEMS,
  heading = "Ada Pertanyaan?\nKami Siap Bantu.",
  subtitle = "Temukan informasi lengkap seputar pelacakan servis, garansi toko, dan estimasi perbaikan laptop maupun PC desktop Anda.",
}: FaqSectionProps) {
  const [openIndex, setOpenIndex] = useState<number>(0);
  const [question, setQuestion] = useState("");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    const prompt =
      trimmed || "Halo Zona Service, saya punya pertanyaan seputar servis laptop/PC.";
    onContactSupport(prompt);
    setQuestion("");
  };

  return (
    <section id="faq" className="bg-white py-14 sm:py-20 md:py-24">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 sm:gap-8 lg:gap-x-14 lg:gap-y-8 items-start">
          {/* Heading Block */}
          <div className="order-1 lg:col-span-5">
            <h2 className="text-[28px] sm:text-[34px] lg:text-[36px] font-medium text-[#111111] leading-[1.15] tracking-[-0.02em] whitespace-pre-line">
              {heading}
            </h2>
            <p className="mt-3 sm:mt-4 text-xs sm:text-sm text-[#737373] leading-relaxed lg:max-w-sm">
              {subtitle}
            </p>
          </div>

          {/* Accordion Block (sits below heading on phone/tablet, full right column on desktop) */}
          <div className="order-2 lg:col-span-7 lg:row-span-2 space-y-3">
            {items.map((item, idx) => {
              const isOpen = openIndex === idx;
              return (
                <div
                  key={item.id}
                  className="rounded-2xl bg-[#F6F6F6] overflow-hidden transition-colors"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenIndex(isOpen ? -1 : idx)}
                    className="w-full flex items-center justify-between gap-4 px-5 sm:px-6 py-4 sm:py-5 text-left cursor-pointer group"
                  >
                    <span className="text-sm sm:text-[15px] font-medium text-[#111111] leading-snug">
                      {item.question}
                    </span>
                    <span className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-neutral-500 group-hover:text-[#111111] transition-colors">
                      {isOpen ? (
                        <X className="h-4 w-4" />
                      ) : (
                        <Plus className="h-4 w-4" />
                      )}
                    </span>
                  </button>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        key="content"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.24, ease: "easeOut" }}
                        className="overflow-hidden"
                      >
                        <div className="px-5 sm:px-6 pb-5 sm:pb-6 pt-0 text-xs sm:text-[13px] text-[#666666] leading-relaxed">
                          <p>{item.answer}</p>
                          {item.bullets && (
                            <ul className="mt-3.5 space-y-2.5 pl-4 list-disc marker:text-[#111111]">
                              {item.bullets.map((bullet) => (
                                <li key={bullet.label}>
                                  <span className="font-semibold text-[#333333]">
                                    {bullet.label}
                                  </span>{" "}
                                  — {bullet.text}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          {/* Ask Admin Form (full-width subtle card below accordion on phone/tablet, left bottom on desktop) */}
          <form
            onSubmit={handleSubmit}
            className="order-3 lg:col-span-5 lg:self-end w-full lg:max-w-sm rounded-2xl bg-[#F6F6F6] p-4 sm:p-5 lg:p-0 lg:bg-transparent lg:rounded-none space-y-3"
          >
            <textarea
              rows={4}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Punya pertanyaan lain soal servis laptop/PC?"
              aria-label="Pertanyaan untuk admin Zona Service"
              className="w-full rounded-xl border border-neutral-200 bg-white px-4 py-3.5 text-sm text-[#111111] placeholder:text-neutral-400 shadow-[0_2px_12px_rgba(0,0,0,0.03)] focus:outline-none focus:ring-2 focus:ring-[#EE543D]/25 focus:border-[#EE543D]/60 resize-none transition-all"
            />
            <button
              type="submit"
              className="w-full sm:w-auto inline-flex items-center justify-center rounded-lg bg-[#EE543D] hover:bg-[#D9442E] active:scale-[0.98] text-white text-xs sm:text-sm font-semibold px-7 py-2.5 shadow-sm transition-all cursor-pointer"
            >
              Kirim
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
