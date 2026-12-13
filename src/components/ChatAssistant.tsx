import React, { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Send,
  RotateCcw,
  User,
  Loader2,
  ExternalLink,
  ChevronRight,
  Headphones,
  Maximize2,
  Minimize2,
  Info,
  MessageCircle,
  Bell,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { openDirectWhatsApp, openDirectWhatsAppFromUrl } from "@/lib/whatsapp";

interface ChatMessage {
  id: string;
  sender: "user" | "bot";
  text: string;
  timestamp: string;
}

const CHAT_STORAGE_KEY = "zontra_ai_chat_history_v3";
const PREV_CHAT_STORAGE_KEY = "zona_service_ai_chat_history";
const LEGACY_CHAT_STORAGE_KEY = atob("c3VwZXJib3RfY2hhdF9oaXN0b3J5");
const LEGACY_BRAND_REGEX = new RegExp(
  atob("c3VwZXJccyprb21wdXRlcnxzdW10cmF8c3VwZXJib3R8YXV0aG9yaXplZFxzK3NlcnZpY2V8Z2FyYW5zaVxzK3Jlc21pXHMrYXN1c3wwODExW1wtXHNdPzU0MA=="),
  "i"
);

const INITIAL_GREETING: ChatMessage = {
  id: "welcome-msg",
  sender: "bot",
  text: `Halo! Saya **ZONTRA AI**, asisten virtual resmi dari **Zona Service Balikpapan**. Ada keluhan pada laptop atau PC desktop Anda yang bisa saya bantu cek?`,
  timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
};

const QUICK_PROMPTS = [
  { label: "🔍 Cek Status Servis", prompt: "Saya ingin mengecek status pengerjaan tiket servis saya." },
  { label: "⏳ Cek Masa Garansi Toko", prompt: "Saya pernah servis di Zona Service dan sudah selesai. Apakah bisa bantu cek sisa masa garansi unit saya?" },
  { label: "🛡️ Ketentuan Garansi Servis", prompt: "Bagaimana ketentuan garansi servis toko di Zona Service Balikpapan?" },
  { label: "💻 Servis Laptop & PC", prompt: "Apakah melayani servis laptop dan PC desktop yang mati total atau rusak hardware?" },
  { label: "🔑 Lisensi Windows/Office", prompt: "Berapa harga instalasi Windows dan Office di Zona Service?" },
  { label: "📍 Jam Buka & Lokasi", prompt: "Dimana alamat toko Zona Service Balikpapan dan jam operasionalnya?" },
];

export function ChatAssistant() {
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showTeaser, setShowTeaser] = useState(true);
  const [inputMessage, setInputMessage] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      sessionStorage.removeItem(LEGACY_CHAT_STORAGE_KEY);
      sessionStorage.removeItem(PREV_CHAT_STORAGE_KEY);
      const saved = sessionStorage.getItem(CHAT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const hasLegacyBrand =
          Array.isArray(parsed) &&
          parsed.some((m: any) => LEGACY_BRAND_REGEX.test(String(m?.text || "")));
        if (Array.isArray(parsed) && parsed.length > 0 && !hasLegacyBrand) return parsed;
        if (hasLegacyBrand) sessionStorage.removeItem(CHAT_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
    return [INITIAL_GREETING];
  });
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  // Save history to sessionStorage
  useEffect(() => {
    try {
      sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // ignore
    }
  }, [messages]);

  // Auto-scroll to bottom
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  // Listen to external triggers to open chat
  useEffect(() => {
    const handleOpenChat = (e: any) => {
      setIsOpen(true);
      setShowTeaser(false);
      if (e.detail?.prompt) {
        handleSendMessage(e.detail.prompt);
      }
    };
    window.addEventListener("open-zona-service-ai-chat", handleOpenChat);
    return () => window.removeEventListener("open-zona-service-ai-chat", handleOpenChat);
  }, []);

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      setTimeout(() => {
        inputRef.current?.focus();
      }, 300);
    }
  }, [isOpen, messages, loading]);

  // Teaser auto-hide after 12 seconds
  useEffect(() => {
    const timer = setTimeout(() => {
      setShowTeaser(false);
    }, 12000);
    return () => clearTimeout(timer);
  }, []);

  const handleResetChat = () => {
    try {
      sessionStorage.removeItem(LEGACY_CHAT_STORAGE_KEY);
      sessionStorage.removeItem(PREV_CHAT_STORAGE_KEY);
      sessionStorage.removeItem(CHAT_STORAGE_KEY);
    } catch {
      // ignore
    }
    setMessages([
      {
        ...INITIAL_GREETING,
        id: `welcome-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
  };

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputMessage).trim();
    if (!text || loading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: "user",
      text,
      timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
    };

    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInputMessage("");
    setLoading(true);

    try {
      // Format conversation history payload
      const formattedMessages = newMessages.map((m) => ({
        role: m.sender === "user" ? "user" : "model",
        parts: [{ text: m.text }],
      }));

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);

      let botReply = "";

      try {
        const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "https://wytbkueaymkpbwmbvkul.supabase.co";
        const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

        const res = await fetch(`${supabaseUrl}/functions/v1/chat-assistant`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "apikey": anonKey,
            "Authorization": `Bearer ${anonKey}`,
          },
          body: JSON.stringify({
            messages: formattedMessages,
            client_time_iso: new Date().toISOString(),
          }),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        botReply = data?.reply || "Maaf, saya tidak menerima balasan. Silakan coba lagi.";
      } catch (fetchErr: any) {
        clearTimeout(timeoutId);
        if (fetchErr.name === "AbortError") {
          throw new Error("Waktu koneksi habis (Timeout). Silakan kirim ulang pesan Anda.");
        }
        throw fetchErr;
      }

      const botMsg: ChatMessage = {
        id: `bot-${Date.now()}`,
        sender: "bot",
        text: botReply,
        timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
      };

      setMessages((prev) => [...prev, botMsg]);
    } catch (err: any) {
      console.error("Chat Assistant Error:", err);
      const errMsg: ChatMessage = {
        id: `bot-err-${Date.now()}`,
        sender: "bot",
        text: `Maaf, terjadi kendala saat memproses jawaban: **${err.message || "Koneksi terputus"}**\n\nSilakan coba tanyakan kembali, atau hubungi Customer Service kami di WhatsApp: [+62 851-1708-1297](https://wa.me/6285117081297).`,
        timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setLoading(false);
    }
  };

  // Helper to render formatted markdown-like text
  const renderMessageContent = (content: string) => {
    // Split into paragraphs / lines
    const lines = content.split("\n");

    return lines.map((rawLine, idx) => {
      const isBullet = rawLine.trim().startsWith("- ") || rawLine.trim().startsWith("* ");
      const line = isBullet ? rawLine.trim().replace(/^[-*]\s+/, "") : rawLine;

      // Match markdown links [Label](url) robustly
      const linkRegex = /\[(.*?)\]\((.*?)\)/g;
      let lastIndex = 0;
      const elements: React.ReactNode[] = [];
      let match;

      while ((match = linkRegex.exec(line)) !== null) {
        const [fullMatch, rawLinkText, rawLinkUrl] = match;
        const textBefore = line.substring(lastIndex, match.index);

        if (textBefore) {
          elements.push(renderInlineFormatting(textBefore, `${idx}-tb-${lastIndex}`));
        }

        const linkText = rawLinkText.replace(/^\*\*|\*\*$/g, "").trim();
        const linkUrl = rawLinkUrl.trim();

        const isInternalTrackLink = linkUrl.startsWith("/track/");
        const isTechReminderLink = linkUrl.startsWith("/remind-tech/");
        const isWhatsAppLink = linkUrl.includes("wa.me") || linkUrl.includes("whatsapp.com");

        if (isInternalTrackLink) {
          elements.push(
            <button
              key={`${idx}-link-${match.index}`}
              onClick={() => {
                navigate(linkUrl);
                setIsOpen(false);
              }}
              className="inline-flex items-center gap-1 my-1 px-2.5 py-1 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary hover:text-primary-foreground rounded-md border border-primary/20 transition-all shadow-sm"
            >
              <ChevronRight className="w-3.5 h-3.5" />
              {linkText}
            </button>
          );
        } else if (isTechReminderLink) {
          const ticketNum = linkUrl.replace("/remind-tech/", "").trim();
          elements.push(
            <button
              key={`${idx}-link-${match.index}`}
              onClick={() => {
                handleSendMessage(`Tolong kirimkan Reminder Tiket ke Teknisi untuk tiket #${ticketNum}`);
              }}
              className="inline-flex items-center gap-1.5 my-1.5 px-3.5 py-2 text-xs font-semibold text-amber-950 dark:text-amber-100 bg-amber-500/20 hover:bg-amber-500/30 active:scale-95 rounded-xl border border-amber-500/40 transition-all shadow-sm"
            >
              <Bell className="w-4 h-4 text-amber-500 shrink-0" />
              <span>{linkText}</span>
            </button>
          );
        } else if (isWhatsAppLink) {
          elements.push(
            <a
              key={`${idx}-link-${match.index}`}
              href={linkUrl}
              onClick={(e) => {
                e.preventDefault();
                openDirectWhatsAppFromUrl(linkUrl);
              }}
              className="inline-flex items-center gap-1.5 my-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 active:scale-95 rounded-xl border border-emerald-700/30 transition-all shadow-md shadow-emerald-600/20 cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 fill-current text-white shrink-0" />
              <span>{linkText}</span>
              <ExternalLink className="w-3 h-3 ml-0.5 opacity-80 shrink-0" />
            </a>
          );
        } else {
          elements.push(
            <a
              key={`${idx}-link-${match.index}`}
              href={linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline font-medium text-xs break-all"
            >
              {linkText} <ExternalLink className="w-3 h-3 inline" />
            </a>
          );
        }

        lastIndex = match.index + fullMatch.length;
      }

      const textAfter = line.substring(lastIndex);
      if (textAfter) {
        elements.push(renderInlineFormatting(textAfter, `${idx}-ta-${lastIndex}`));
      }

      const formattedLine = elements.length > 0 ? elements : renderInlineFormatting(line, `${idx}-line`);

      if (isBullet) {
        return (
          <div key={idx} className="flex items-start gap-2 my-1 text-xs sm:text-sm">
            <span className="text-primary font-bold mt-0.5">•</span>
            <div className="flex-1">{formattedLine}</div>
          </div>
        );
      }

      if (!line.trim()) {
        return <div key={idx} className="h-2" />;
      }

      return (
        <p key={idx} className="my-0.5 leading-relaxed text-xs sm:text-sm">
          {formattedLine}
        </p>
      );
    });
  };

  // Helper for bold and italic inline
  const renderInlineFormatting = (text: string, keyPrefix: string): React.ReactNode => {
    // Replace **bold**
    const parts = text.split(/(\*\*.*?\*\*)/g);
    return parts.map((part, pIdx) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        const inner = part.slice(2, -2);
        return <strong key={`${keyPrefix}-b-${pIdx}`} className="font-semibold text-foreground">{inner}</strong>;
      }
      return part;
    });
  };

  return (
    <>
      {/* ═══ Floating Trigger Button ═══ */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2">
        {/* Teaser Bubble */}
        <AnimatePresence>
          {!isOpen && showTeaser && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="bg-card/95 backdrop-blur-md border border-border shadow-xl rounded-2xl p-3.5 max-w-[260px] text-left cursor-pointer hover:border-primary/50 transition-colors"
              onClick={() => {
                setShowTeaser(false);
                setIsOpen(true);
              }}
            >
              <div className="flex items-start justify-between gap-2 mb-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                  <div className="w-4 h-4 rounded-full bg-white p-0.5 border border-primary/20 flex items-center justify-center overflow-hidden shrink-0">
                    <img src="/zontra_v2.gif" alt="ZONTRA AI" className="w-full h-full object-contain" />
                  </div>
                  <span>ZONTRA AI</span>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowTeaser(false);
                  }}
                  className="text-muted-foreground hover:text-foreground text-xs"
                >
                  ✕
                </button>
              </div>
              <p className="text-xs text-muted-foreground leading-snug">
                Halo! Ada yang perlu dicek? Tanya status servis, troubleshooting, atau harga ke ZONTRA AI!
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Action Button */}
        <motion.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          onClick={() => {
            setShowTeaser(false);
            setIsOpen((prev) => !prev);
          }}
          className="relative flex items-center gap-2.5 px-4 py-3 bg-gradient-to-r from-blue-600 via-primary to-blue-700 text-white rounded-full shadow-lg shadow-primary/30 hover:shadow-primary/50 transition-all group"
          aria-label="Buka Chatbot ZONTRA AI"
        >
          <div className="relative">
            <div className="w-6 h-6 rounded-full bg-white p-0.5 flex items-center justify-center overflow-hidden shadow-xs">
              <img src="/zontra_v2.gif" alt="ZONTRA AI" className="w-full h-full object-contain group-hover:scale-110 transition-transform" />
            </div>
            <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
          </div>
          <span className="font-semibold text-sm tracking-wide hidden sm:inline">Tanya ZONTRA AI</span>
        </motion.button>
      </div>

      {/* ═══ Chat Window Dialog / Sheet ═══ */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ duration: 0.25 }}
            className={`fixed z-50 bg-background/95 backdrop-blur-xl border border-border shadow-2xl rounded-2xl flex flex-col overflow-hidden transition-all text-foreground ${isExpanded
              ? "inset-4 sm:inset-10"
              : "bottom-20 right-4 sm:right-6 w-[calc(100vw-32px)] sm:w-[420px] h-[580px] max-h-[calc(100vh-100px)]"
              }`}
          >
            {/* ═══ Header ═══ */}
            <div className="bg-gradient-to-r from-sidebar via-sidebar to-sidebar/95 text-sidebar-foreground px-4 py-3 border-b border-sidebar-border flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-white p-1 border border-sidebar-border/40 flex items-center justify-center relative shrink-0 shadow-sm overflow-hidden">
                  <img src="/zontra_v2.gif" alt="ZONTRA AI" className="w-full h-full object-contain" />
                  <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-sidebar" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-sm sm:text-base text-sidebar-primary-foreground tracking-wide">
                      ZONTRA AI
                    </h3>
                    <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-medium bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      Online
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                  onClick={handleResetChat}
                  title="Mulai Percakapan Baru"
                >
                  <RotateCcw className="w-4 h-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent hidden sm:flex"
                  onClick={() => setIsExpanded((prev) => !prev)}
                  title={isExpanded ? "Perkecil" : "Perbesar"}
                >
                  {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                  onClick={() => setIsOpen(false)}
                  title="Tutup"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>

            {/* ═══ Messages Body ═══ */}
            <div className="flex-1 p-4 overflow-y-auto space-y-4 bg-muted/20">
              {messages.map((msg) => {
                const isBot = msg.sender === "bot";
                return (
                  <div
                    key={msg.id}
                    className={`flex items-start gap-2.5 ${isBot ? "justify-start" : "justify-end"}`}
                  >
                    {isBot && (
                      <div className="w-7 h-7 rounded-full bg-white border border-border shadow-xs flex items-center justify-center shrink-0 mt-0.5 p-0.5 overflow-hidden">
                        <img src="/zontra_v2.gif" alt="ZONTRA AI" className="w-full h-full object-contain" />
                      </div>
                    )}
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${isBot
                        ? "bg-card border border-border text-card-foreground rounded-tl-none"
                        : "bg-primary text-primary-foreground rounded-tr-none"
                        }`}
                    >
                      {isBot && (
                        <div className="text-[10px] font-bold text-primary mb-1 tracking-wide">
                          ZONTRA AI
                        </div>
                      )}
                      {renderMessageContent(msg.text)}
                      <div
                        className={`text-[10px] mt-1 text-right ${isBot ? "text-muted-foreground/60" : "text-primary-foreground/70"
                          }`}
                      >
                        {msg.timestamp}
                      </div>
                    </div>
                    {!isBot && (
                      <div className="w-7 h-7 rounded-full bg-secondary border border-border flex items-center justify-center text-foreground shrink-0 mt-0.5">
                        <User className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Loading Thinking Indicator */}
              {loading && (
                <div className="flex items-start gap-2.5 justify-start">
                  <div className="w-7 h-7 rounded-full bg-white border border-border shadow-xs flex items-center justify-center shrink-0 mt-0.5 p-0.5 overflow-hidden">
                    <img src="/zontra_v2.gif" alt="ZONTRA AI" className="w-full h-full object-contain" />
                  </div>
                  <div className="bg-card border border-border text-card-foreground rounded-2xl rounded-tl-none px-4 py-3 text-sm shadow-sm flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    <span className="text-xs text-muted-foreground">ZONTRA AI sedang memeriksa data &amp; menganalisa...</span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* ═══ Quick Suggestions ═══ */}
            <div className="px-3 py-2 bg-background text-foreground border-t border-border/60 overflow-x-auto whitespace-nowrap scrollbar-none flex gap-1.5">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q.label}
                  disabled={loading}
                  onClick={() => handleSendMessage(q.prompt)}
                  className="px-2.5 py-1 rounded-full text-xs font-medium text-slate-800 dark:text-slate-100 bg-muted/90 hover:bg-primary/15 hover:text-primary dark:hover:text-primary border border-border hover:border-primary/40 transition-colors shrink-0 disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  {q.label}
                </button>
              ))}
            </div>

            {/* ═══ Footer Input Area ═══ */}
            <div className="p-3 bg-card border-t border-border flex items-center gap-2">
              <Input
                ref={inputRef}
                placeholder="Tanyakan keluhan laptop/PC Anda ke ZONTRA AI..."
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                disabled={loading}
                className="text-xs sm:text-sm text-slate-900 dark:text-slate-100 bg-background border-border/80 h-10 placeholder:text-muted-foreground focus-visible:text-slate-900 dark:focus-visible:text-slate-100"
              />
              <Button
                onClick={() => handleSendMessage()}
                disabled={loading || !inputMessage.trim()}
                size="icon"
                className="h-10 w-10 shrink-0 gradient-primary"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </Button>
            </div>

            {/* Sub-footer quick WA link */}
            <div className="px-3 py-1.5 bg-muted/40 text-[10px] text-muted-foreground flex items-center justify-between border-t border-border/30">
              <span className="flex items-center gap-1">
                <Info className="w-3 h-3 text-primary" /> Powered by ZONTRA AI
              </span>
              <a
                href="https://wa.me/6285117081297"
                onClick={(e) => {
                  e.preventDefault();
                  openDirectWhatsApp("6285117081297", "Halo Admin Zona Service, saya butuh bantuan.");
                }}
                className="text-primary hover:underline flex items-center gap-1 font-medium cursor-pointer"
              >
                <Headphones className="w-3 h-3" /> CS WhatsApp (+62 851-1708-1297)
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
