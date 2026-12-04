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
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok" }).format(new Date());
  return (
    <form
      className={styles.approvalActions}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || !actualDate || actualDate > today) return;
        onSave({
          action: "confirm_onboarding",
          offer_id: offer.id,
          request_id: crypto.randomUUID(),
          actual_onboarding_date: actualDate,
        });
      }}
    >
      <h3>{t("Xác nhận đã onboard", "Confirm actual onboarding")}</h3>
      <p className={styles.small}>{t("Chỉ xác nhận sau khi ứng viên đã bắt đầu làm việc.", "Confirm only after the candidate has started work.")}</p>
      <label>
        {t("Ngày onboard thực tế", "Actual onboarding date")}
        <input type="date" required max={today} value={actualDate} disabled={disabled} onChange={(event) => setActualDate(event.target.value)} />
      </label>
      <button type="submit" className={styles.primary} disabled={disabled || !actualDate || actualDate > today}>
        {t("Xác nhận onboard và chuyển Hired", "Confirm onboarding and mark Hired")}
      </button>
    </form>
  );
}
