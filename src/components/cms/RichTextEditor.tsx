import { useEffect, useMemo, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import LinkExtension from "@tiptap/extension-link";
import ImageExtension from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import { marked } from "marked";
import TurndownService from "turndown";
import DOMPurify from "dompurify";
import {
  Bold,
  Code,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Underline as UnderlineIcon,
  Undo2,
  FileCode,
  Eye,
} from "lucide-react";
import { MediaPickerDialog } from "./MediaPickerDialog";
import { resolveCmsAssetUrl, sanitizeClientUrl } from "@/services/cms/cmsService";
import { cn } from "@/lib/utils";

const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });

interface RichTextEditorProps {
  html: string;
  markdown: string;
  mode: "wysiwyg" | "markdown";
  onChange: (next: { html: string; markdown: string; mode: "wysiwyg" | "markdown" }) => void;
}

export function RichTextEditor({ html, markdown, mode, onChange }: RichTextEditorProps) {
  const [mediaOpen, setMediaOpen] = useState(false);
  const lastEmittedHtmlRef = useRef<string>(html || "");

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
      }),
      Underline,
      LinkExtension.configure({
        openOnClick: false,
        HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" },
      }),
      ImageExtension.configure({
        HTMLAttributes: { class: "rounded-xl my-4 max-w-full" },
      }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Placeholder.configure({ placeholder: "Mulai menulis artikel atau panduan di sini..." }),
    ],
    content: html || "",
    onUpdate: ({ editor: ed }) => {
      const nextHtml = ed.getHTML();
      lastEmittedHtmlRef.current = nextHtml;
      // Avoid running synchronous turndown() on every keystroke; compute Markdown lazily on mode switch/blur.
      onChange({ html: nextHtml, markdown, mode: "wysiwyg" });
    },
    onBlur: ({ editor: ed }) => {
      const currentHtml = ed.getHTML();
      lastEmittedHtmlRef.current = currentHtml;
      onChange({ html: currentHtml, markdown: turndown.turndown(currentHtml), mode: "wysiwyg" });
    },
  });

  useEffect(() => {
    if (!editor || mode !== "wysiwyg") return;
    const incoming = html || "";
    if (incoming !== lastEmittedHtmlRef.current && editor.getHTML() !== incoming) {
      lastEmittedHtmlRef.current = incoming;
      editor.commands.setContent(incoming, { emitUpdate: false });
    }
  }, [editor, html, mode]);

  const switchMode = (nextMode: "wysiwyg" | "markdown") => {
    if (nextMode === mode) return;
    if (nextMode === "markdown") {
      const currentHtml = editor?.getHTML() || html;
      const md = turndown.turndown(currentHtml);
      onChange({ html: currentHtml, markdown: md, mode: "markdown" });
    } else {
      const parsedHtml = marked.parse(markdown || "", { async: false }) as string;
      const safeHtml = DOMPurify.sanitize(parsedHtml);
      lastEmittedHtmlRef.current = safeHtml;
      editor?.commands.setContent(safeHtml, { emitUpdate: false });
      onChange({ html: safeHtml, markdown, mode: "wysiwyg" });
    }
  };

  const handleMarkdownChange = (value: string) => {
    const parsedHtml = marked.parse(value, { async: false }) as string;
    const safeHtml = DOMPurify.sanitize(parsedHtml);
    lastEmittedHtmlRef.current = safeHtml;
    onChange({ html: safeHtml, markdown: value, mode: "markdown" });
  };

  const handleInsertLink = () => {
    if (!editor) return;
    const url = window.prompt("Masukkan URL tautan (https:// atau /path):", "https://");
    if (!url) return;
    const safe = sanitizeClientUrl(url);
    if (!safe) {
      window.alert("URL tidak valid. Gunakan https://, http://, mailto:, tel:, atau /path.");
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: safe }).run();
  };

  const previewHtml = useMemo(
    () => DOMPurify.sanitize(html || ""),
    [html]
  );

  const toolbarBtn = (active: boolean) =>
    cn(
      "p-1.5 rounded-lg text-neutral-600 hover:text-[#111111] hover:bg-neutral-200/70 transition-colors cursor-pointer",
      active && "bg-[#111318] text-white hover:bg-[#111318] hover:text-white"
    );

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-neutral-200 bg-[#FAFAFA]">
        {mode === "wysiwyg" && editor ? (
          <div className="flex flex-wrap items-center gap-0.5">
            <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} className={toolbarBtn(editor.isActive("heading", { level: 2 }))} title="Heading 2">
              <Heading2 className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} className={toolbarBtn(editor.isActive("heading", { level: 3 }))} title="Heading 3">
              <Heading3 className="h-4 w-4" />
            </button>
            <span className="w-px h-5 bg-neutral-200 mx-1" />
            <button type="button" onClick={() => editor.chain().focus().toggleBold().run()} className={toolbarBtn(editor.isActive("bold"))} title="Bold">
              <Bold className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => editor.chain().focus().toggleItalic().run()} className={toolbarBtn(editor.isActive("italic"))} title="Italic">
              <Italic className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => editor.chain().focus().toggleUnderline().run()} className={toolbarBtn(editor.isActive("underline"))} title="Underline">
              <UnderlineIcon className="h-4 w-4" />
            </button>
            <span className="w-px h-5 bg-neutral-200 mx-1" />
            <button type="button" onClick={() => editor.chain().focus().toggleBulletList().run()} className={toolbarBtn(editor.isActive("bulletList"))} title="Bullet List">
              <List className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => editor.chain().focus().toggleOrderedList().run()} className={toolbarBtn(editor.isActive("orderedList"))} title="Numbered List">
              <ListOrdered className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => editor.chain().focus().toggleBlockquote().run()} className={toolbarBtn(editor.isActive("blockquote"))} title="Quote">
              <Quote className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => editor.chain().focus().toggleCodeBlock().run()} className={toolbarBtn(editor.isActive("codeBlock"))} title="Code Block">
              <Code className="h-4 w-4" />
            </button>
            <span className="w-px h-5 bg-neutral-200 mx-1" />
            <button type="button" onClick={handleInsertLink} className={toolbarBtn(editor.isActive("link"))} title="Sisipkan Tautan">
              <Link2 className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setMediaOpen(true)} className={toolbarBtn(false)} title="Sisipkan Gambar WebP">
              <ImageIcon className="h-4 w-4" />
            </button>
            <span className="w-px h-5 bg-neutral-200 mx-1" />
            <button type="button" onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()} className="p-1.5 rounded-lg text-neutral-500 hover:text-[#111111] disabled:opacity-30 cursor-pointer" title="Undo">
              <Undo2 className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()} className="p-1.5 rounded-lg text-neutral-500 hover:text-[#111111] disabled:opacity-30 cursor-pointer" title="Redo">
              <Redo2 className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <span className="text-xs font-medium text-neutral-500 px-1">
            Mode Markdown (Live Preview di kanan)
          </span>
        )}

        {/* Dual-mode switch */}
        <div className="inline-flex items-center p-0.5 rounded-lg bg-neutral-200/70 text-[11px] font-medium">
          <button
            type="button"
            onClick={() => switchMode("wysiwyg")}
            className={cn(
              "inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors cursor-pointer",
              mode === "wysiwyg" ? "bg-white text-[#111111] shadow-xs" : "text-neutral-600"
            )}
          >
            <Eye className="h-3 w-3" />
            Visual
          </button>
          <button
            type="button"
            onClick={() => switchMode("markdown")}
            className={cn(
              "inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors cursor-pointer",
              mode === "markdown" ? "bg-white text-[#111111] shadow-xs" : "text-neutral-600"
            )}
          >
            <FileCode className="h-3 w-3" />
            Markdown
          </button>
        </div>
      </div>

      {/* Editor Surface */}
      {mode === "wysiwyg" ? (
        <div className="p-4 sm:p-5 prose prose-neutral max-w-none prose-headings:tracking-tight prose-a:text-[#EE543D]">
          <EditorContent editor={editor} />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-neutral-200 min-h-[360px]">
          <textarea
            value={markdown}
            onChange={(e) => handleMarkdownChange(e.target.value)}
            placeholder="## Judul Bagian&#10;&#10;Tulis konten dalam format Markdown..."
            className="w-full h-full min-h-[360px] p-4 font-mono text-xs sm:text-sm text-[#111111] bg-[#FAFAFA] focus:bg-white focus:outline-none resize-y"
          />
          <div
            className="p-4 prose prose-neutral prose-sm max-w-none overflow-auto max-h-[520px] prose-a:text-[#EE543D]"
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
        </div>
      )}

      <MediaPickerDialog
        open={mediaOpen}
        onOpenChange={setMediaOpen}
        defaultFolder="blog"
        onSelect={(media) => {
          const url = resolveCmsAssetUrl(media.storage_path);
          if (mode === "wysiwyg" && editor) {
            editor
              .chain()
              .focus()
              .setImage({ src: url, alt: media.alt_text || media.filename })
              .run();
          } else {
            handleMarkdownChange(
              `${markdown}\n\n![${media.alt_text || media.filename}](${url})\n`
            );
          }
        }}
      />
    </div>
  );
}
