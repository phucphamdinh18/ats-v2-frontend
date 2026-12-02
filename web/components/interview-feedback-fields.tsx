"use client";

import { useEffect, useId, useState, type MouseEvent, type ReactNode } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import { AlignCenter, AlignLeft, AlignRight, Bold, ChevronDown, Italic, Link2, List, ListOrdered, Star, Table2 } from "lucide-react";
import type { InterviewFeedback } from "@/lib/interviews";
import { encodeFeedbackSummary, FEEDBACK_SUMMARY_LIMIT, feedbackLink, feedbackSummaryEditorContent } from "./feedback-summary";
import { feedbackRatings, feedbackRecommendations } from "./interview-feedback-labels";
import styles from "./interview-feedback.module.css";

type Recommendation = InterviewFeedback["recommendation"];
type Menu = "align" | "table" | null;
const alignmentOptions = [
  { value: "left", en: "Align left", vi: "Căn trái", icon: AlignLeft },
  { value: "center", en: "Center", vi: "Căn giữa", icon: AlignCenter },
  { value: "right", en: "Align right", vi: "Căn phải", icon: AlignRight },
];
const extensions = [
  StarterKit.configure({
    blockquote: false, codeBlock: false, code: false, heading: false, horizontalRule: false,
    strike: false, underline: false, trailingNode: false,
    link: { openOnClick: false, autolink: false, linkOnPaste: false,
      isAllowedUri: (url, context) => context.defaultValidate(url) && Boolean(feedbackLink(url)) },
  }),
  TextAlign.configure({ types: ["paragraph"], alignments: alignmentOptions.map(({ value }) => value) }),
  TableKit,
];

function ToolbarButton({ label, children, onClick, disabled, pressed, expanded }: {
  label: string; children: ReactNode; onClick: () => void; disabled?: boolean; pressed?: boolean; expanded?: boolean;
}) {
  function preserveSelection(event: MouseEvent<HTMLButtonElement>) { event.preventDefault(); }
  return <button type="button" aria-label={label} title={label} aria-pressed={pressed} aria-expanded={expanded}
    disabled={disabled} onMouseDown={preserveSelection} onClick={onClick}>{children}</button>;
}

function SummaryEditor({ en, disabled, onChange, length, initialSummary }: {
  en: boolean; disabled: boolean; onChange: (value: string) => void; length: number; initialSummary?: string;
}) {
  const editorLabel = en ? "Summary" : "Nhận xét";
  const summaryId = useId();
  const [menu, setMenu] = useState<Menu>(null);
  const [selection, setSelection] = useState<{ from: number; to: number }>();
  const [url, setUrl] = useState("");
  const [invalidLink, setInvalidLink] = useState(false);
  const editor = useEditor({
    extensions,
    content: initialSummary ? feedbackSummaryEditorContent(initialSummary) : undefined,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: { attributes: { role: "textbox", "aria-multiline": "true", "aria-labelledby": summaryId } },
    onUpdate: ({ editor: current }) => {
      const plain = current.state.doc.content.content.every((block) =>
        block.type.name === "paragraph" && !block.attrs.textAlign
        && block.content.content.every((inline) => inline.isText && inline.marks.length === 0));
      onChange(encodeFeedbackSummary(current.getText({ blockSeparator: "\n" }), plain ? undefined : current.getHTML()));
    },
  });
  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [disabled, editor]);
  const unavailable = disabled || !editor || Boolean(selection);

  function toggleMenu(next: Menu) { setMenu((current) => current === next ? null : next); }
  function openLink() {
    if (!editor || editor.state.selection.empty) return;
    const { from, to } = editor.state.selection;
    setSelection({ from, to });
    setUrl(editor.getAttributes("link").href || "");
    setInvalidLink(false);
    setMenu(null);
  }
  function closeLink() {
    setSelection(undefined);
    editor?.commands.focus();
  }
  function applyLink() {
    if (!editor || !selection || disabled) return;
    const href = feedbackLink(url);
    if (!href) { setInvalidLink(true); return; }
    editor.chain().focus().setTextSelection(selection).setLink({ href }).run();
    setSelection(undefined);
  }

  return <div className={styles.summaryField}>
    <span className={styles.fieldLabel} id={summaryId}>{editorLabel}</span>
    <div className={styles.editorFrame} onKeyDown={(event) => {
      if (event.key !== "Escape" || !menu) return;
      setMenu(null);
      event.stopPropagation();
    }}>
      <div className={styles.toolbar} role="group" aria-label={en ? "Summary formatting" : "Định dạng nhận xét"}>
        <div className={styles.toolGroup}>
          <ToolbarButton label={en ? "Bold" : "In đậm"} pressed={editor?.isActive("bold") || false} disabled={unavailable}
            onClick={() => editor?.chain().focus().toggleBold().run()}><Bold size={17}/></ToolbarButton>
          <ToolbarButton label={en ? "Italic" : "In nghiêng"} pressed={editor?.isActive("italic") || false} disabled={unavailable}
            onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic size={17}/></ToolbarButton>
        </div>
        <div className={styles.toolGroup}>
          <ToolbarButton label={en ? "Bulleted list" : "Danh sách dấu đầu dòng"} pressed={editor?.isActive("bulletList") || false} disabled={unavailable}
            onClick={() => editor?.chain().focus().toggleBulletList().run()}><List size={18}/></ToolbarButton>
          <ToolbarButton label={en ? "Numbered list" : "Danh sách đánh số"} pressed={editor?.isActive("orderedList") || false} disabled={unavailable}
            onClick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered size={18}/></ToolbarButton>
        </div>
        <div className={styles.toolGroup}>
          <ToolbarButton label={en ? "Align" : "Căn lề"} expanded={menu === "align"} disabled={unavailable}
            onClick={() => toggleMenu("align")}><AlignLeft size={18}/>{en ? "Align" : "Căn lề"}<ChevronDown size={14}/></ToolbarButton>
          {menu === "align" && <div className={styles.toolMenu}>
            {alignmentOptions.map(({ value, icon: Icon, en: english, vi }) =>
              <ToolbarButton key={value} label={en ? english : vi} disabled={unavailable}
                onClick={() => { editor?.chain().focus().setTextAlign(value).run(); setMenu(null); }}>
                <Icon size={17}/>{en ? english : vi}
              </ToolbarButton>
            )}
          </div>}
        </div>
        <div className={styles.toolGroup}>
          <ToolbarButton label={en ? "Table" : "Bảng"} expanded={menu === "table"} disabled={unavailable}
            onClick={() => toggleMenu("table")}><Table2 size={18}/>{en ? "Table" : "Bảng"}<ChevronDown size={14}/></ToolbarButton>
          {menu === "table" && <div className={styles.toolMenu}>
            <ToolbarButton label={en ? "Insert table" : "Chèn bảng"} disabled={unavailable || editor.isActive("table")}
              onClick={() => { editor?.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run(); setMenu(null); }}>
              {en ? "Insert table" : "Chèn bảng"}
            </ToolbarButton>
            <ToolbarButton label={en ? "Insert row above" : "Thêm hàng phía trên"} disabled={unavailable || !editor.can().addRowBefore()}
              onClick={() => { editor?.chain().focus().addRowBefore().run(); setMenu(null); }}>
              {en ? "Insert row above" : "Thêm hàng phía trên"}
            </ToolbarButton>
            <ToolbarButton label={en ? "Insert row below" : "Thêm hàng phía dưới"} disabled={unavailable || !editor.can().addRowAfter()}
              onClick={() => { editor?.chain().focus().addRowAfter().run(); setMenu(null); }}>
              {en ? "Insert row below" : "Thêm hàng phía dưới"}
            </ToolbarButton>
          </div>}
        </div>
        <div className={styles.toolGroup}>
          <ToolbarButton label={en ? "Insert link" : "Chèn liên kết"} expanded={Boolean(selection)}
            disabled={unavailable || editor.state.selection.empty} onClick={openLink}>
            <Link2 size={18}/>{en ? "Insert link" : "Chèn liên kết"}
          </ToolbarButton>
        </div>
      </div>
      {selection && <div className={styles.linkPanel} onKeyDown={(event) => {
        if (event.key === "Escape") { event.stopPropagation(); closeLink(); }
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) { event.preventDefault(); applyLink(); }
      }}>
        <label>{en ? "Link URL" : "Địa chỉ liên kết"}
          <input autoFocus type="text" inputMode="url" placeholder="https://" value={url} disabled={disabled}
            aria-invalid={invalidLink} onChange={(event) => { setUrl(event.target.value); setInvalidLink(false); }}/>
        </label>
        <button type="button" onClick={applyLink} disabled={disabled}>{en ? "Apply link" : "Gắn liên kết"}</button>
        <button type="button" onClick={closeLink}>{en ? "Cancel link" : "Hủy chèn"}</button>
        {invalidLink && <span role="alert">{en ? "Enter a valid HTTPS URL." : "Nhập địa chỉ HTTPS hợp lệ."}</span>}
      </div>}
      <div className={styles.content} onPointerDown={() => { setMenu(null); setSelection(undefined); }}><EditorContent editor={editor}/></div>
    </div>
    {length > FEEDBACK_SUMMARY_LIMIT && <span className={styles.limit} role="alert">{en
      ? "The summary is too long with its formatting. Shorten it before submitting."
      : "Nhận xét vượt giới hạn khi lưu kèm định dạng. Rút ngắn nội dung trước khi gửi."}</span>}
  </div>;
}

export default function InterviewFeedbackFields({
  en, score, recommendation, summaryLength, disabled, onScore, onRecommendation, onSummary, initialSummary,
}: {
  en: boolean;
  score: number;
  recommendation: Recommendation;
  summaryLength: number;
  initialSummary?: string;
  disabled: boolean;
  onScore: (score: number) => void;
  onRecommendation: (recommendation: Recommendation) => void;
  onSummary: (summary: string) => void;
}) {
  const starGroup = useId();
  return <div className={styles.fields}>
    <div className={styles.evaluation}>
      <fieldset className={styles.rating} disabled={disabled}>
        <legend className={styles.fieldLabel}>{en ? "Score" : "Điểm"}</legend>
        <div className={styles.ratingValues}>
          <div className={styles.stars}>{feedbackRatings.map((value) => <label className={styles.star} key={value} data-filled={value <= score}>
            <input type="radio" name={starGroup} checked={score === value} value={value}
              aria-label={en ? `${value}/5 stars` : `${value}/5 sao`} onChange={() => onScore(value)}/>
            <Star size={29} strokeWidth={1.4} aria-hidden="true"/>
          </label>)}</div>
          <output className={styles.scoreValue} aria-live="polite">{score}/5</output>
        </div>
      </fieldset>
      <label className={styles.recommendation}>{en ? "Recommendation" : "Đề xuất"}
        <select value={recommendation} disabled={disabled}
          onChange={(event) => onRecommendation(event.target.value as Recommendation)}>
          {Object.entries(feedbackRecommendations).map(([value, label]) => <option key={value} value={value}>{label[en ? "en" : "vi"]}</option>)}
        </select>
      </label>
    </div>
    <SummaryEditor en={en} disabled={disabled} onChange={onSummary} length={summaryLength} initialSummary={initialSummary}/>
  </div>;
}
