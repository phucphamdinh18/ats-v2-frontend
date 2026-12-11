"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, MailCheck } from "lucide-react";
import { outcomeError } from "@/lib/application-outcomes";
import { listCandidateNotices, markCandidateNotice, noticeDue, noticeMailto, NOTICE_DAYS, type CandidateNotice } from "@/lib/candidate-notice";
import styles from "./candidate-notice-bar.module.css";

const day = (iso: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit" }).format(new Date(iso));

/**
 * Peter 2026-12-11: candidates closed as "Position filled" keep that status, but must get a polite
 * "position filled, we keep your profile" email (not a rejection) within 7 days. Shown on the Job pipeline.
 */
export default function CandidateNoticeBar({ jobId, jobTitle, en, version = 0 }: { jobId: string; jobTitle: string; en: boolean; version?: number }) {
  const tr = (vi: string, e: string) => (en ? e : vi);
  const [rows, setRows] = useState<CandidateNotice[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setRows(await listCandidateNotices(jobId, false)); setError(""); }
    catch { setRows(null); } // A reminder only: if it cannot load (e.g. SQL not run yet) it stays hidden.
  }, [jobId]);
  useEffect(() => { void load(); }, [load, version]);
  if (!rows?.length) return null;
  const pending = rows.filter((r) => !r.sent_at);
  if (!pending.length && !open) return null;
  const due = pending.length ? noticeDue(pending[0].closed_at) : null;
  const late = due != null && Date.parse(due) < Date.now();
  const noEmail = pending.filter((r) => !r.candidate_email).length;
  const mark = async (ids: string[], sent: boolean) => {
    setBusy(true); setError("");
    try { for (const id of ids) await markCandidateNotice(id, sent); await load(); }
    catch (e) { setError(outcomeError(e, en)); } finally { setBusy(false); }
  };
  return <div className={`${styles.bar} ${late ? styles.late : ""}`} role="status">
    <div className={styles.head}>
      <Mail size={16} aria-hidden="true"/>
      <span className={styles.text}>{pending.length
        ? tr(`Còn ${pending.length} ứng viên chưa được báo "vị trí đã tuyển đủ". Gửi email trước ${day(due!)} (${NOTICE_DAYS} ngày sau khi đóng)${late ? " · đã quá hạn" : ""}.`,
          `${pending.length} candidates have not been told the position is filled. Send the email by ${day(due!)} (${NOTICE_DAYS} days after closing)${late ? " · overdue" : ""}.`)
        : tr("Đã báo kết quả cho tất cả ứng viên.", "All candidates have been told.")}</span>
      {pending.length > 0 && <>
        <a className={styles.btn} href={noticeMailto("vi", jobTitle, pending)} title={tr("Mở email soạn sẵn trong Outlook/Gmail, ứng viên ở BCC", "Opens a ready email in Outlook/Gmail, candidates in BCC")}>{tr("Soạn email (Tiếng Việt)", "Compose (Vietnamese)")}</a>
        <a className={styles.btn} href={noticeMailto("en", jobTitle, pending)}>{tr("Soạn email (English)", "Compose (English)")}</a>
        <button type="button" className={styles.primary} disabled={busy} onClick={() => void mark(pending.map((r) => r.application_id), true)}><MailCheck size={14} aria-hidden="true"/>{tr("Đánh dấu tất cả đã gửi", "Mark all as sent")}</button>
      </>}
      <button type="button" className={styles.link} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? tr("Ẩn danh sách", "Hide list") : tr("Xem danh sách", "Show list")}</button>
    </div>
    {error && <p className={styles.hint} role="alert">{error}</p>}
    {noEmail > 0 && <p className={styles.hint}>{tr(`${noEmail} ứng viên chưa có email trong ATS: hãy báo qua điện thoại rồi đánh dấu đã gửi.`, `${noEmail} candidates have no email in the ATS: call them, then mark as sent.`)}</p>}
    <p className={styles.hint}>{tr("Đây là email báo đã tuyển đủ và xin lưu hồ sơ, khác email loại. Email mở trong ứng dụng mail của bạn để bạn xem lại trước khi gửi.", "This is a 'position filled, we keep your profile' email, not a rejection. It opens in your own mail app so you can review it before sending.")}</p>
    {open && <table className={styles.table}>
      <thead><tr><th scope="col">{tr("Ứng viên", "Candidate")}</th><th scope="col">Email</th><th scope="col">{tr("Đóng ngày", "Closed")}</th><th scope="col">{tr("Trạng thái", "Status")}</th><th scope="col"><span className={styles.sr}>{tr("Thao tác", "Actions")}</span></th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.application_id}>
        <th scope="row">{r.candidate_name}</th>
        <td>{r.candidate_email || "—"}</td>
        <td>{day(r.closed_at)}</td>
        <td>{r.sent_at ? <span className={styles.sent}>{tr(`Đã gửi ${day(r.sent_at)}`, `Sent ${day(r.sent_at)}`)}{r.sent_by_name ? ` · ${r.sent_by_name}` : ""}</span>
          : <span className={Date.parse(noticeDue(r.closed_at)) < Date.now() ? styles.overdue : undefined}>{tr(`Chưa gửi · hạn ${day(noticeDue(r.closed_at))}`, `Not sent · due ${day(noticeDue(r.closed_at))}`)}</span>}</td>
        <td className={styles.actions}>{r.sent_at
          ? <button type="button" className={styles.link} disabled={busy} onClick={() => void mark([r.application_id], false)}>{tr("Bỏ đánh dấu", "Undo")}</button>
          : <>{r.candidate_email && <a className={styles.link} href={noticeMailto(en ? "en" : "vi", jobTitle, [r])}>{tr("Soạn riêng", "Compose")}</a>}
            <button type="button" className={styles.link} disabled={busy} onClick={() => void mark([r.application_id], true)}>{tr("Đã gửi", "Mark sent")}</button></>}</td>
      </tr>)}</tbody>
    </table>}
  </div>;
}
