"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import {
  offerError,
  offerWorkflow,
  type OfferLetterTemplate,
} from "@/lib/offer-approval";
import { ApiError } from "@/lib/supabase";
import styles from "./offer-approval-workspace.module.css";

const fields = [
  "candidate_name",
  "job_title",
  "level",
  "department",
  "function",
  "salary",
  "currency",
  "salary_period",
  "start_date",
];
const emptyTemplate = { name: "", subject: "", body_text: "" };
type Preview = { subject: string; body_text: string; delivery_ready: boolean };

export default function OfferLetterComposer({
  jobId,
  offerId,
  recipient,
  templates,
  disabled,
  en,
  onCreated,
  onSend,
  onAccessLost,
}: {
  jobId: string;
  offerId: string;
  recipient: string;
  templates: OfferLetterTemplate[];
  disabled: boolean;
  en: boolean;
  onCreated: (template: OfferLetterTemplate) => void;
  onSend: (id: string) => void;
  onAccessLost: (cause: ApiError) => void;
}) {
  const tr = (vi: string, english: string) => (en ? english : vi);
  const [templateId, setTemplateId] = useState("");
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState(emptyTemplate);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ id: string; letter: Preview }>();
  const [previewError, setPreviewError] = useState<{
    id: string;
    message: string;
  }>();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const request = useRef<{ payload: string; id: string } | null>(null);
  const template = templates.find((entry) => entry.id === templateId);
  const inline = template?.format === "ATS";
  const currentPreview = preview?.id === templateId ? preview.letter : null;
  const currentPreviewError =
    previewError?.id === templateId ? previewError.message : "";

  useEffect(() => {
    if (!inline) return;
    let active = true;
    void offerWorkflow<Preview>({
      action: "preview_letter",
      offer_id: offerId,
      template_id: templateId,
    })
      .then((letter) => {
        if (active) setPreview({ id: templateId, letter });
      })
      .catch((cause) => {
        if (!active) return;
        if (
          cause instanceof ApiError &&
          (cause.status === 401 || cause.status === 403)
        )
          onAccessLost(cause);
        setPreviewError({ id: templateId, message: offerError(cause, en) });
      });
    return () => {
      active = false;
    };
  }, [en, inline, offerId, onAccessLost, templateId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || disabled) return;
    const payload = {
      name: draft.name.trim(),
      subject: draft.subject.trim(),
      body_text: draft.body_text.trim(),
    };
    if (!payload.name || !payload.subject || !payload.body_text) {
      setError(
        tr(
          "Nhập tên mẫu, tiêu đề và nội dung thư.",
          "Enter a name, subject, and message.",
        ),
      );
      return;
    }
    const encoded = JSON.stringify(payload);
    if (request.current?.payload !== encoded)
      request.current = { payload: encoded, id: crypto.randomUUID() };
    setSaving(true);
    setError("");
    try {
      const result = await offerWorkflow<OfferLetterTemplate>({
        action: "create_letter_template",
        job_id: jobId,
        request_id: request.current.id,
        ...payload,
      });
      if (!mounted.current) return;
      onCreated(result);
      setPreview(undefined);
      setPreviewError(undefined);
      setTemplateId(result.id);
      setCreating(false);
      setDraft(emptyTemplate);
      request.current = null;
    } catch (cause) {
      if (!mounted.current) return;
      if (
        cause instanceof ApiError &&
        (cause.status === 401 || cause.status === 403)
      )
        onAccessLost(cause);
      setError(offerError(cause, en));
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <section
      className={styles.approvalActions}
      aria-label={tr("Gửi Offer Letter", "Send Offer Letter")}
    >
      <div className={styles.letterHeading}>
        <h3>{tr("Offer Letter cho ứng viên", "Candidate Offer Letter")}</h3>
        {!creating && (
          <button
            type="button"
            className={styles.secondary}
            disabled={disabled}
            onClick={() => setCreating(true)}
          >
            <Plus size={16} aria-hidden="true" />{" "}
            {tr("Tạo mẫu Offer Letter", "New Offer Letter template")}
          </button>
        )}
      </div>
      <p className={styles.small}>
        {tr(
          "Mẫu ATS tự điền thông tin từ proposal đã duyệt của Job này.",
          "ATS templates fill in details from this Job’s approved proposal.",
        )}
      </p>
      {creating && (
        <form onSubmit={save} className={styles.letterTemplate}>
          <label>
            {tr("Tên mẫu", "Template name")}
            <input
              autoFocus
              required
              value={draft.name}
              maxLength={120}
              disabled={saving || disabled}
              onChange={(event) =>
                setDraft({ ...draft, name: event.target.value })
              }
            />
          </label>
          <label>
            {tr("Tiêu đề email", "Email subject")}
            <input
              required
              value={draft.subject}
              maxLength={240}
              disabled={saving || disabled}
              onChange={(event) =>
                setDraft({ ...draft, subject: event.target.value })
              }
            />
          </label>
          <label>
            {tr("Nội dung thư", "Message")}
            <textarea
              required
              rows={8}
              value={draft.body_text}
              maxLength={12000}
              disabled={saving || disabled}
              onChange={(event) =>
                setDraft({ ...draft, body_text: event.target.value })
              }
            />
          </label>
          <div>
            <p className={styles.small}>
              {tr(
                "Bấm để thêm biến vào nội dung thư. Có thể chép biến vào tiêu đề.",
                "Select a field to append it to the message. Fields can also be copied into the subject.",
              )}
            </p>
            <div className={styles.letterFields}>
              {fields.map((field) => {
                const token = "{{" + field + "}}";
                return (
                  <button
                    type="button"
                    className={styles.secondary}
                    key={field}
                    disabled={
                      saving ||
                      disabled ||
                      draft.body_text.length + token.length > 12000
                    }
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        body_text: current.body_text + token,
                      }))
                    }
                  >
                    {token}
                  </button>
                );
              })}
            </div>
          </div>
          {error && <p role="alert">{error}</p>}
          <div className={styles.letterHeading}>
            <button
              type="button"
              className={styles.secondary}
              disabled={saving || disabled}
              onClick={() => {
                setCreating(false);
                setError("");
                setDraft(emptyTemplate);
              }}
            >
              {tr("Hủy", "Cancel")}
            </button>
            <button
              type="submit"
              className={styles.primary}
              disabled={saving || disabled}
            >
              {saving
                ? tr("Đang lưu…", "Saving…")
                : tr("Lưu mẫu", "Save template")}
            </button>
          </div>
        </form>
      )}
      {!creating && (
        <>
          <label>
            {tr("Mẫu Offer Letter", "Offer Letter template")}
            <select
              value={templateId}
              disabled={disabled || !templates.length}
              onChange={(event) => {
                setPreview(undefined);
                setPreviewError(undefined);
                setTemplateId(event.target.value);
              }}
            >
              <option value="">{tr("Chọn mẫu", "Select template")}</option>
              {templates.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name} · v{entry.version}
                </option>
              ))}
            </select>
          </label>
          {!templates.length && (
            <p className={styles.small}>
              {tr(
                "Job chưa có mẫu. Tạo mẫu để xem trước thư.",
                "Create a template to preview the letter.",
              )}
            </p>
          )}
          {inline && (
            <div className={styles.letterTemplate} aria-live="polite">
              {currentPreviewError ? (
                <p role="alert">{currentPreviewError}</p>
              ) : currentPreview ? (
                <>
                  <h4>
                    {tr("Xem trước Offer Letter", "Offer Letter preview")}
                  </h4>
                  <div>
                    {tr("Người nhận", "To")}: {recipient}
                  </div>
                  <strong>{currentPreview.subject}</strong>
                  <div className={styles.letterBody}>
                    {currentPreview.body_text}
                  </div>
                  {!currentPreview.delivery_ready && (
                    <p role="status">
                      {tr(
                        "Dịch vụ gửi thư chưa sẵn sàng. Chọn lại mẫu sau khi dịch vụ được bật.",
                        "The delivery service is not ready. Select the template again after it is enabled.",
                      )}
                    </p>
                  )}
                </>
              ) : (
                <p role="status">
                  {tr(
                    "Đang điền thông tin proposal…",
                    "Filling in proposal details…",
                  )}
                </p>
              )}
            </div>
          )}
          <button
            type="button"
            className={styles.primary}
            disabled={
              disabled ||
              !template ||
              (inline && !currentPreview?.delivery_ready)
            }
            onClick={() => {
              if (
                template &&
                window.confirm(
                  tr(
                    `Gửi Offer Letter đến ${recipient}?`,
                    `Send the Offer Letter to ${recipient}?`,
                  ),
                )
              )
                onSend(template.id);
            }}
          >
            {tr("Gửi Offer Letter", "Send Offer Letter")}
          </button>
        </>
      )}
    </section>
  );
}
