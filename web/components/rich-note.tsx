"use client";

// Peter 2026-12-10: candidate notes get a Word-like editor (bold, italic, underline, colour, highlight,
// font size, link, bullet / numbered / check lists, alignment). Saved as sanitised HTML with a prefix;
// old plain-text notes still show as before.
import DOMPurify from "dompurify";
import { useEffect, useId, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { Color, FontSize, TextStyle } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { AlignCenter, AlignLeft, AlignRight, Bold, Highlighter, Italic, Link2, List, ListChecks, ListOrdered, Minus, Plus, RemoveFormatting, Underline as UnderlineIcon } from "lucide-react";
import styles from "./rich-note.module.css";

export const RICH_NOTE_PREFIX = "ats-note-html:v1\n";
/** Visible text limit (same as before) and stored size limit (HTML included). */
export const NOTE_TEXT_LIMIT = 1000;
export const NOTE_STORED_LIMIT = 10000;

const COLORS = ["#111827", "#c8102e", "#d97706", "#15803d", "#1d4ed8", "#7c3aed"];
const HIGHLIGHTS = ["#fef08a", "#bbf7d0", "#bfdbfe", "#fbcfe8"];
const SIZES = [12, 14, 16, 18, 22, 26];
const DEFAULT_SIZE = 14;

function safeLink(value: string): string | null {
  try {
    const url = new URL(value.trim());
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i;

/** Keeps only the formatting the editor can make; strips scripts, events, images and foreign styles. */
export function cleanNoteHtml(value: string) {
  if (typeof document === "undefined") return "";
  const fragment = DOMPurify.sanitize(value, {
    ALLOWED_TAGS: ["p", "br", "strong", "b", "em", "i", "u", "s", "span", "mark", "ul", "ol", "li", "a", "label", "input", "div"],
    ALLOWED_ATTR: ["href", "style", "data-type", "data-checked", "type", "checked", "data-color"],
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  fragment.querySelectorAll<HTMLElement>("[style]").forEach((el) => {
    const { textAlign, color, backgroundColor, fontSize } = el.style;
    el.removeAttribute("style");
    if (el.tagName === "P" && ["left", "center", "right", "justify"].includes(textAlign)) el.style.textAlign = textAlign;
    if (color && COLOR_RE.test(color)) el.style.color = color;
    if (backgroundColor && COLOR_RE.test(backgroundColor)) el.style.backgroundColor = backgroundColor;
    const px = /^(\d{1,2})px$/.exec(fontSize)?.[1];
    if (px && Number(px) >= 10 && Number(px) <= 40) el.style.fontSize = `${px}px`;
  });
  fragment.querySelectorAll("input").forEach((el) => {
    if (el.getAttribute("type") !== "checkbox") { el.remove(); return; }
    el.setAttribute("disabled", "");
  });
  fragment.querySelectorAll("a").forEach((el) => {
    const url = safeLink(el.getAttribute("href") || "");
    if (!url) { el.replaceWith(...el.childNodes); return; }
    el.setAttribute("href", url);
    el.setAttribute("target", "_blank");
    el.setAttribute("rel", "noopener noreferrer");
  });
  const box = document.createElement("div");
  box.appendChild(fragment);
  return box.innerHTML;
}

export const isRichNote = (body: string) => body.startsWith(RICH_NOTE_PREFIX);

/** Editor content for a stored note (rich or old plain text). */
export function noteEditorContent(body: string) {
  if (typeof document === "undefined") return "";
  if (isRichNote(body)) return cleanNoteHtml(body.slice(RICH_NOTE_PREFIX.length));
  const box = document.createElement("div");
  for (const line of body.split(/\r?\n/)) { const p = document.createElement("p"); p.textContent = line; box.appendChild(p); }
  return box.innerHTML;
}

/** Plain text of a note, for counters and previews. */
export function noteText(body: string) {
  if (!isRichNote(body) || typeof document === "undefined") return body;
  const box = document.createElement("div");
  box.innerHTML = cleanNoteHtml(body.slice(RICH_NOTE_PREFIX.length));
  box.querySelectorAll("p, li, br").forEach((el) => el.after("\n"));
  return (box.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}

export function RichNoteView({ body }: { body: string }) {
  const rich = isRichNote(body);
  const html = useMemo(() => (rich ? cleanNoteHtml(body.slice(RICH_NOTE_PREFIX.length)) : ""), [rich, body]);
  if (!rich) return <p className={styles.plain}>{body}</p>;
  return <div className={styles.view} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Tool({ label, children, onClick, disabled, pressed }: { label: string; children: ReactNode; onClick: () => void; disabled?: boolean; pressed?: boolean }) {
  const keep = (e: MouseEvent<HTMLButtonElement>) => e.preventDefault();
  return <button type="button" className={styles.tool} aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onMouseDown={keep} onClick={onClick}>{children}</button>;
}

const extensions = [
  StarterKit.configure({
    blockquote: false, codeBlock: false, code: false, heading: false, horizontalRule: false, trailingNode: false,
    link: { openOnClick: false, autolink: true, linkOnPaste: true, isAllowedUri: (url, ctx) => ctx.defaultValidate(url) && Boolean(safeLink(url)) },
  }),
  TextStyle, Color, FontSize,
  Highlight.configure({ multicolor: true }),
  TaskList, TaskItem.configure({ nested: true }),
  TextAlign.configure({ types: ["paragraph"], alignments: ["left", "center", "right"] }),
];

/** Rich editor. onChange gets the value to store (prefix + HTML, or plain text when nothing is formatted) and the visible text length. */
export function RichNoteEditor({ initial, en, disabled, label, onChange }: {
  initial: string; en: boolean; disabled?: boolean; label: string;
  onChange: (stored: string, textLength: number) => void;
}) {
  const labelId = useId();
  const t = (vi: string, eng: string) => (en ? eng : vi);
  const [linkOpen, setLinkOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [badLink, setBadLink] = useState(false);
  const editor = useEditor({
    extensions,
    content: initial ? noteEditorContent(initial) : "",
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: { attributes: { role: "textbox", "aria-multiline": "true", "aria-labelledby": labelId, class: styles.content } },
    onUpdate: ({ editor: ed }) => {
      const text = ed.getText({ blockSeparator: "\n" }).trim();
      const plain = ed.state.doc.content.content.every((block) => block.type.name === "paragraph" && !block.attrs.textAlign
        && block.content.content.every((inline) => inline.isText && inline.marks.length === 0));
      onChange(!text ? "" : plain ? text : RICH_NOTE_PREFIX + cleanNoteHtml(ed.getHTML()), text.length);
    },
  });
  useEffect(() => { editor?.setEditable(!disabled, false); }, [disabled, editor]);
  const off = disabled || !editor;
  const size = Number(String(editor?.getAttributes("textStyle").fontSize || "").replace("px", "")) || DEFAULT_SIZE;
  const step = (dir: 1 | -1) => {
    const next = dir > 0 ? SIZES.find((s) => s > size) : [...SIZES].reverse().find((s) => s < size);
    if (!next || !editor) return;
    if (next === DEFAULT_SIZE) editor.chain().focus().unsetFontSize().run(); else editor.chain().focus().setFontSize(`${next}px`).run();
  };
  const applyLink = () => {
    if (!editor) return;
    if (!url.trim()) { editor.chain().focus().extendMarkRange("link").unsetLink().run(); setLinkOpen(false); return; }
    const href = safeLink(url.startsWith("http") ? url : `https://${url}`);
    if (!href) { setBadLink(true); return; }
    if (editor.state.selection.empty) editor.chain().focus().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    setLinkOpen(false);
  };

  return <div className={styles.field}>
    <span id={labelId} className={styles.label}>{label}</span>
    <div className={styles.frame}>
      <div className={styles.toolbar} role="toolbar" aria-label={t("Định dạng ghi chú", "Note formatting")}>
        <div className={styles.group}>
          <Tool label={t("Giảm cỡ chữ", "Smaller text")} disabled={off || size <= SIZES[0]} onClick={() => step(-1)}><Minus size={15} /></Tool>
          <span className={styles.size} aria-label={t("Cỡ chữ", "Font size")}>{size}</span>
          <Tool label={t("Tăng cỡ chữ", "Larger text")} disabled={off || size >= SIZES[SIZES.length - 1]} onClick={() => step(1)}><Plus size={15} /></Tool>
        </div>
        <div className={styles.group}>
          <Tool label={t("In đậm", "Bold")} pressed={!!editor?.isActive("bold")} disabled={off} onClick={() => editor?.chain().focus().toggleBold().run()}><Bold size={16} /></Tool>
          <Tool label={t("In nghiêng", "Italic")} pressed={!!editor?.isActive("italic")} disabled={off} onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic size={16} /></Tool>
          <Tool label={t("Gạch chân", "Underline")} pressed={!!editor?.isActive("underline")} disabled={off} onClick={() => editor?.chain().focus().toggleUnderline().run()}><UnderlineIcon size={16} /></Tool>
          <details className={styles.picker}>
            <summary aria-label={t("Màu chữ", "Text colour")} title={t("Màu chữ", "Text colour")}><span className={styles.colorA} style={{ borderBottomColor: editor?.getAttributes("textStyle").color || "#111827" }}>A</span></summary>
            <div className={styles.swatches}>{COLORS.map((c) => <button key={c} type="button" aria-label={c} style={{ background: c }} onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => { if (c === COLORS[0]) editor?.chain().focus().unsetColor().run(); else editor?.chain().focus().setColor(c).run(); (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; }} />)}</div>
          </details>
          <details className={styles.picker}>
            <summary aria-label={t("Tô sáng", "Highlight")} title={t("Tô sáng", "Highlight")}><Highlighter size={16} /></summary>
            <div className={styles.swatches}>{HIGHLIGHTS.map((c) => <button key={c} type="button" aria-label={c} style={{ background: c }} onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => { editor?.chain().focus().toggleHighlight({ color: c }).run(); (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; }} />)}
              <button type="button" className={styles.noFill} aria-label={t("Bỏ tô sáng", "No highlight")} onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => { editor?.chain().focus().unsetHighlight().run(); (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; }}>×</button></div>
          </details>
        </div>
        <div className={styles.group}>
          <Tool label={t("Chèn liên kết", "Insert link")} pressed={linkOpen || !!editor?.isActive("link")} disabled={off}
            onClick={() => { setUrl(editor?.getAttributes("link").href || ""); setBadLink(false); setLinkOpen((v) => !v); }}><Link2 size={16} /></Tool>
        </div>
        <div className={styles.group}>
          <Tool label={t("Căn trái", "Align left")} pressed={!!editor?.isActive({ textAlign: "left" })} disabled={off} onClick={() => editor?.chain().focus().setTextAlign("left").run()}><AlignLeft size={16} /></Tool>
          <Tool label={t("Căn giữa", "Center")} pressed={!!editor?.isActive({ textAlign: "center" })} disabled={off} onClick={() => editor?.chain().focus().setTextAlign("center").run()}><AlignCenter size={16} /></Tool>
          <Tool label={t("Căn phải", "Align right")} pressed={!!editor?.isActive({ textAlign: "right" })} disabled={off} onClick={() => editor?.chain().focus().setTextAlign("right").run()}><AlignRight size={16} /></Tool>
        </div>
        <div className={styles.group}>
          <Tool label={t("Danh sách việc cần làm", "Checklist")} pressed={!!editor?.isActive("taskList")} disabled={off} onClick={() => editor?.chain().focus().toggleTaskList().run()}><ListChecks size={16} /></Tool>
          <Tool label={t("Danh sách dấu chấm", "Bulleted list")} pressed={!!editor?.isActive("bulletList")} disabled={off} onClick={() => editor?.chain().focus().toggleBulletList().run()}><List size={16} /></Tool>
          <Tool label={t("Danh sách đánh số", "Numbered list")} pressed={!!editor?.isActive("orderedList")} disabled={off} onClick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered size={16} /></Tool>
        </div>
        <div className={styles.group}>
          <Tool label={t("Xoá định dạng", "Clear formatting")} disabled={off} onClick={() => editor?.chain().focus().unsetAllMarks().clearNodes().run()}><RemoveFormatting size={16} /></Tool>
        </div>
      </div>
      {linkOpen && <div className={styles.linkBar} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyLink(); } if (e.key === "Escape") { e.stopPropagation(); setLinkOpen(false); } }}>
        <input autoFocus type="text" inputMode="url" placeholder="https://" value={url} aria-label={t("Địa chỉ liên kết", "Link URL")} aria-invalid={badLink}
          onChange={(e) => { setUrl(e.target.value); setBadLink(false); }} />
        <button type="button" onClick={applyLink}>{t("Gắn liên kết", "Apply")}</button>
        <button type="button" onClick={() => setLinkOpen(false)}>{t("Huỷ", "Cancel")}</button>
        {badLink && <span role="alert">{t("Địa chỉ không hợp lệ.", "Enter a valid URL.")}</span>}
      </div>}
      <EditorContent editor={editor} />
    </div>
  </div>;
}
