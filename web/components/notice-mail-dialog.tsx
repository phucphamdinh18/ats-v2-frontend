"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Mail, X } from "lucide-react";
import { outcomeError } from "@/lib/application-outcomes";
import { noticeEmail, queueNoticeMail, type CandidateNotice, type Timing } from "@/lib/candidate-notice";
import styles from "./rejection-mail-dialog.module.css";

/**
 * Queue the "Position filled – keep your profile" email for candidates already closed as POSITION_FILLED
 * (closed without email). Same queue, look and timing choices as the Reject dialog; one email per candidate.
 */
export default function NoticeMailDialog({ en, jobId, rows, onCancel, onDone }: {
  en: boolean; jobId: string; rows: CandidateNotice[]; onCancel: () => void; onDone: (message: string) => void;
}) {
  const tr = (vi: string, e: string) => (en ? e : vi);
  const [lang, setLang] = useState<"vi" | "en">(en ? "en" : "vi");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [timing, setTiming] = useState<Timing>("NOW");
  const [custom, setCustom] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const t = noticeEmail(lang, "{{job_title}}", "{{candidate_name}}");
    setSubject(t.subject); setBody(t.body);
  }, [lang]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !saving) onCancel(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onCancel, saving]);
  async function confirm() {
    setError("");
    let customAt: string | null = null;
    if (timing === "CUSTOM") {
      const d = new Date(custom + ":00+07:00");
      if (!custom || !Number.isFinite(d.getTime()) || d.getTime() <= Date.now()) { setError(tr("Chọn thời gian trong tương lai.", "Choose a future time.")); return; }
      customAt = d.toISOString();
    }
    setSaving(true);
    try {
      const r = await queueNoticeMail(jobId, rows.map((x) => x.application_id), subject, body, timing, customAt);
      onDone(r.skipped
        ? tr(`Đã lên lịch ${r.queued} email, bỏ qua ${r.skipped} (${outcomeError(new Error(r.errors[0]?.error ?? ""), false)}).`, `Scheduled ${r.queued} emails, skipped ${r.skipped} (${outcomeError(new Error(r.errors[0]?.error ?? ""), true)}).`)
        : tr(`Đã lên lịch ${r.queued} email.`, `Scheduled ${r.queued} emails.`));
    } catch (e) { setError(outcomeError(e, en)); } finally { setSaving(false); }
  }
  const times: [Timing, string][] = [["NOW", tr("Ngay", "Immediately")], ["2", tr("Sau 2 ngày làm việc", "In 2 weekdays")], ["5", tr("Sau 5 ngày làm việc", "In 5 weekdays")], ["CUSTOM", tr("Hẹn giờ", "Schedule")]];
  return createPortal(<div className={styles.overlay} onPointerDown={(e) => { if (!saving && !box.current?.contains(e.target as Node)) onCancel(); }}>
    <section ref={box} role="dialog" aria-modal="true" aria-label={tr("Báo vị trí đã tuyển đủ", "Tell candidates the position is filled")} className={styles.dialog}>
      <header><div><h2>{tr("Báo vị trí đã tuyển đủ", "Tell candidates the position is filled")}</h2><p>{rows[0]?.job_title}</p></div>
        <button type="button" disabled={saving} aria-label={tr("Đóng", "Close")} onClick={onCancel}><X size={20}/></button></header>
      <form onSubmit={(e) => { e.preventDefault(); void confirm(); }}>
        <div className={styles.content}>
          <div className={styles.targets}>{rows.map((r) => <div key={r.application_id}>{r.candidate_name} <small>{r.candidate_email}</small></div>)}</div>
          <p className={styles.muted}><Mail size={13} aria-hidden="true"/> {tr("Mỗi ứng viên nhận một email riêng qua Apps Script. Đây là email báo đã tuyển đủ và xin lưu hồ sơ, không phải email loại.", "Each candidate gets a separate email via Apps Script. This is a 'position filled, we keep your profile' email, not a rejection.")}</p>
          <label>{tr("Thời gian gửi (VN)", "Delivery time (VN)")}</label>
          <div className={styles.timing}>{times.map(([v, l]) => <button type="button" key={v} className={timing === v ? styles.active : ""} onClick={() => setTiming(v)}>{l}</button>)}</div>
          {timing === "CUSTOM" && <input required type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)}/>}
          <p className={styles.muted}>{tr("Không tính thứ Bảy, Chủ Nhật; chưa trừ ngày lễ.", "Weekdays exclude weekends, not public holidays.")}</p>
          <label>{tr("Mẫu email", "Email template")}<select value={lang} onChange={(e) => setLang(e.target.value as "vi" | "en")}>
            <option value="vi">Position filled – keep your profile – VI</option><option value="en">Position filled – keep your profile – EN</option></select></label>
          <label>{tr("Tiêu đề", "Subject")}<input required maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)}/></label>
          <label>{tr("Nội dung", "Message")}<textarea required rows={10} maxLength={15000} value={body} onChange={(e) => setBody(e.target.value)}/></label>
          <p className={styles.muted}>{tr("Giữ {{candidate_name}} và {{job_title}} để cá nhân hóa.", "Keep {{candidate_name}} and {{job_title}} for personalization.")}</p>
          {error && <p role="alert" className={styles.warn}>{error}</p>}
        </div>
        <footer><button type="button" disabled={saving} onClick={onCancel}>{tr("Hủy", "Cancel")}</button>
          <button type="submit" className={styles.active} disabled={saving || !rows.length}>{saving ? tr("Đang xử lý…", "Processing…") : tr(`Lên lịch ${rows.length} email`, `Schedule ${rows.length} emails`)}</button></footer>
      </form>
    </section>
  </div>, document.body);
}
