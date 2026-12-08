"use client";

import { useState } from "react";
import type { WorkflowOffer } from "@/lib/offer-approval";
import styles from "./offer-approval-workspace.module.css";

export default function OfferResponseActions({
  offer,
  en,
  disabled,
  onSave,
}: {
  offer: WorkflowOffer;
  en: boolean;
  disabled: boolean;
  onSave: (command: Record<string, unknown>) => void;
}) {
  const [response, setResponse] = useState("");
  const [note, setNote] = useState("");
  const [actualDate, setActualDate] = useState("");
  const t = (vi: string, english: string) => (en ? english : vi);

  if (offer.actual_onboarding_date) {
    return (
      <p className={styles.stageNote}>
        {t("Đã onboard", "Onboarded")} · {offer.actual_onboarding_date} · Hired
      </p>
    );
  }

  if (offer.can_record_response) {
    return (
      <form
        className={styles.approvalActions}
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled || !response) return;
          onSave({
            action: "respond",
            offer_id: offer.id,
            request_id: crypto.randomUUID(),
            accept: response === "ACCEPTED",
            note: note.trim(),
          });
        }}
      >
        <h3>{t("Ghi nhận phản hồi ứng viên", "Record candidate response")}</h3>
        <label>
          {t("Kết quả phản hồi", "Response")}
          <select required value={response} disabled={disabled} onChange={(event) => setResponse(event.target.value)}>
            <option value="">{t("Chọn kết quả", "Select a response")}</option>
            <option value="ACCEPTED">{t("Đồng ý offer", "Accepted")}</option>
            <option value="DECLINED">{t("Từ chối offer", "Declined")}</option>
          </select>
        </label>
        <label>
          {t("Ghi chú (không bắt buộc)", "Note (optional)")}
          <textarea value={note} rows={2} maxLength={4000} disabled={disabled} onChange={(event) => setNote(event.target.value)} />
        </label>
        <button type="submit" className={styles.primary} disabled={disabled || !response}>
          {t("Lưu phản hồi", "Save response")}
        </button>
      </form>
    );
  }

  if (!offer.can_confirm_onboarding) return null;
  // Onboarding can be confirmed ahead of time (Peter, 2026-12-08): TA locks the
  // agreed start date as soon as the candidate accepts, up to one year ahead.
  const latest = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok" }).format(new Date(Date.now() + 365 * 86400000));
  const expected = offer.fields?.start_date || "";
  return (
    <form
      className={styles.approvalActions}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || !actualDate || actualDate > latest) return;
        onSave({
          action: "confirm_onboarding",
          offer_id: offer.id,
          request_id: crypto.randomUUID(),
          actual_onboarding_date: actualDate,
        });
      }}
    >
      <h3>{t("Xác nhận ngày onboard", "Confirm onboarding date")}</h3>
      <p className={styles.small}>
        {t("Chọn ngày ứng viên bắt đầu làm (được chọn ngày tương lai). Ứng viên chuyển Hired ngay.", "Pick the candidate's start date (future dates allowed). The candidate becomes Hired right away.")}
        {expected ? ` ${t("Ngày dự kiến trên offer", "Expected on offer")}: ${expected}.` : ""}
      </p>
      <label>
        {t("Ngày onboard thực tế", "Actual onboarding date")}
        <input type="date" required max={latest} value={actualDate} disabled={disabled} onChange={(event) => setActualDate(event.target.value)} />
      </label>
      <button type="submit" className={styles.primary} disabled={disabled || !actualDate || actualDate > latest}>
        {t("Xác nhận onboard và chuyển Hired", "Confirm onboarding and mark Hired")}
      </button>
    </form>
  );
}
