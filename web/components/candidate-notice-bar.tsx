"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, Send } from "lucide-react";
import { outcomeError } from "@/lib/application-outcomes";
import {
  listCandidateNotices, mailStatusLabel, markCandidateNotice, noticeDue, noticePending, noticeQueueable, noticeState, retryNoticeMail,
  NOTICE_DAYS, type CandidateNotice,
} from "@/lib/candidate-notice";
import NoticeMailDialog from "./notice-mail-dialog";
import styles from "./candidate-notice-bar.module.css";

const day = (iso: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit" }).format(new Date(iso));
const dayTime = (iso: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * Peter 2026-12-11: candidates closed as "Position filled" keep that status, but must get a polite
 * "position filled, we keep your profile" email (not a rejection) within 7 days. Shown on the Job pipeline.
 * Reads the Apps Script email queue: scheduled emails are not reminded; sent ones count as told.
 * Stays visible (green) once everyone is told, so the TA can check who was told and how (Peter 11/12).
 */
export default function CandidateNoticeBar({ jobId, en, version = 0 }: { jobId: string; en: boolean; version?: number }) {
  const tr = (vi: string, e: string) => (en ? e : vi);
  const [rows, setRows] = useState<CandidateNotice[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [compose, setCompose] = useState<CandidateNotice[] | null>(null);
  const load = useCallback(async () => {
    try { setRows(await listCandidateNotices(jobId, false)); setError(""); }
    catch { setRows(null); } // A reminder only: if it cannot load (e.g. SQL not run yet) it stays hidden.
  }, [jobId]);
  useEffect(() => { void load(); }, [load, version]);
  if (!rows?.length) return null;
  const pending = rows.filter(noticePending);
  const scheduled = rows.filter((r) => noticeState(r) === "scheduled");
  const queueable = pending.filter(noticeQueueable);
  const due = pending.length ? noticeDue(pending[0].closed_at) : null;
  const late = due != null && Date.parse(due) < Date.now();
  const noEmail = pending.filter((r) => noticeState(r) === "todo" && (!r.candidate_email || r.email_allowed === false)).length;
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await work(); await load(); } catch (e) { setError(outcomeError(e, en)); } finally { setBusy(false); }
  };
  const status = (r: CandidateNotice) => {
    const s = noticeState(r);
    if (s === "sent") return <span className={styles.sent}>{tr(`Đã gửi email ${day(r.mail_sent_at!)}`, `Email sent ${day(r.mail_sent_at!)}`)}</span>;
    if (s === "marked") return <span className={styles.sent}>{tr(`Đã báo cách khác ${day(r.sent_at!)}`, `Told another way ${day(r.sent_at!)}`)}{r.sent_by_name ? ` · ${r.sent_by_name}` : ""}</span>;
    if (s === "scheduled") return <span>{mailStatusLabel(r.mail_status, en)}{r.mail_due_at && r.mail_status === "QUEUED" ? ` · ${dayTime(r.mail_due_at)}` : ""}</span>;
    const overdue = Date.parse(noticeDue(r.closed_at)) < Date.now();
    const what = s === "todo" ? tr("Chưa báo", "Not told") : mailStatusLabel(r.mail_status, en);
    return <span className={overdue ? styles.overdue : undefined}>{what} · {tr("hạn", "due")} {day(noticeDue(r.closed_at))}</span>;
  };
  return <div className={`${styles.bar} ${late ? styles.late : !pending.length && !scheduled.length ? styles.done : ""}`} role="status">
    <div className={styles.head}>
      <Mail size={16} aria-hidden="true"/>
      <span className={styles.text}>{pending.length
        ? tr(`Còn ${pending.length} ứng viên chưa được báo "vị trí đã tuyển đủ". Hạn ${day(due!)} (${NOTICE_DAYS} ngày sau khi đóng)${late ? " · đã quá hạn" : ""}.`,
          `${pending.length} candidates have not been told the position is filled. Due ${day(due!)} (${NOTICE_DAYS} days after closing)${late ? " · overdue" : ""}.`)
        : scheduled.length ? tr("Không còn ứng viên nào cần báo.", "No candidates left to tell.")
        : tr(`Đã báo cả ${rows.length} ứng viên "vị trí đã tuyển đủ" (${rows.filter((r) => noticeState(r) === "sent").length} qua email, ${rows.filter((r) => noticeState(r) === "marked").length} báo cách khác).`,
          `All ${rows.length} candidates told the position is filled (${rows.filter((r) => noticeState(r) === "sent").length} by email, ${rows.filter((r) => noticeState(r) === "marked").length} another way).`)}
        {scheduled.length > 0 && tr(` ${scheduled.length} email đã lên lịch.`, ` ${scheduled.length} emails scheduled.`)}</span>
      {queueable.length > 0 && <button type="button" className={styles.primary} disabled={busy} onClick={() => { setInfo(""); setCompose(queueable); }}>
        <Send size={14} aria-hidden="true"/>{tr(`Gửi email (${queueable.length})`, `Send email (${queueable.length})`)}</button>}
      <button type="button" className={styles.link} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? tr("Ẩn danh sách", "Hide list") : tr("Xem danh sách", "Show list")}</button>
    </div>
    {info && <p className={styles.hint}>{info}</p>}
    {error && <p className={styles.hint} role="alert">{error}</p>}
    {noEmail > 0 && <p className={styles.hint}>{tr(`${noEmail} ứng viên không gửi được qua ATS (chưa có email hoặc ngoài danh sách TEST): hãy báo qua điện thoại rồi bấm "Đã báo cách khác".`, `${noEmail} candidates cannot be emailed from the ATS (no email or outside the TEST allowlist): call them, then click "Told another way".`)}</p>}
    {open && <table className={styles.table}>
      <thead><tr><th scope="col">{tr("Ứng viên", "Candidate")}</th><th scope="col">Email</th><th scope="col">{tr("Đóng ngày", "Closed")}</th><th scope="col">{tr("Trạng thái", "Status")}</th><th scope="col"><span className={styles.sr}>{tr("Thao tác", "Actions")}</span></th></tr></thead>
      <tbody>{rows.map((r) => {
        const s = noticeState(r);
        return <tr key={r.application_id}>
          <th scope="row">{r.candidate_name}</th>
          <td>{r.candidate_email || "—"}</td>
          <td>{day(r.closed_at)}</td>
          <td>{status(r)}</td>
          <td className={styles.actions}>
            {noticeQueueable(r) && <button type="button" className={styles.link} disabled={busy} onClick={() => { setInfo(""); setCompose([r]); }}>{tr("Gửi email", "Send email")}</button>}
            {s === "failed" && <button type="button" className={styles.link} disabled={busy} onClick={() => void act(async () => { if (!(await retryNoticeMail(r.application_id))) throw new Error("Retry unavailable"); })}>{tr("Gửi lại", "Retry")}</button>}
            {["todo", "failed", "uncertain"].includes(s) && <button type="button" className={styles.link} disabled={busy} onClick={() => void act(() => markCandidateNotice(r.application_id, true))}>{tr("Đã báo cách khác", "Told another way")}</button>}
            {s === "marked" && <button type="button" className={styles.link} disabled={busy} onClick={() => void act(() => markCandidateNotice(r.application_id, false))}>{tr("Bỏ đánh dấu", "Undo")}</button>}
          </td>
        </tr>;
      })}</tbody>
    </table>}
    {compose && <NoticeMailDialog en={en} jobId={jobId} rows={compose} onCancel={() => setCompose(null)}
      onDone={(message) => { setCompose(null); setInfo(message); void load(); }}/>}
  </div>;
}
