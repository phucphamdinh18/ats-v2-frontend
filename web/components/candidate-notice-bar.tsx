"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Mail, Send } from "lucide-react";
import { outcomeError } from "@/lib/application-outcomes";
import {
  listCandidateNotices, mailStatusLabel, markCandidateNotice, noticeDue, noticePending, noticeQueueable, noticeState, retryNoticeMail,
  type CandidateNotice,
} from "@/lib/candidate-notice";
import NoticeMailDialog from "./notice-mail-dialog";
import styles from "./candidate-notice-bar.module.css";

const day = (iso: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit" }).format(new Date(iso));

/**
 * ONE strip above the Job's candidate table (Peter 11/12: less clutter). It shows only while there is work:
 * - "Job filled but N still in progress · Close all" (filledLine, from the pipeline), and/or
 * - candidates closed as "Position filled" not told yet (7-day reminder, reads the Apps Script email queue).
 * Who was told and how is on each candidate's Notes tab, not here.
 */
export default function CandidateNoticeBar({ jobId, en, version = 0, filledLine }: {
  jobId: string; en: boolean; version?: number; filledLine?: ReactNode;
}) {
  const tr = (vi: string, e: string) => (en ? e : vi);
  const [rows, setRows] = useState<CandidateNotice[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [compose, setCompose] = useState<CandidateNotice[] | null>(null);
  const load = useCallback(async () => {
    try { setRows(await listCandidateNotices(jobId, true)); setError(""); }
    catch { setRows([]); } // A reminder only: if it cannot load it stays hidden.
  }, [jobId]);
  useEffect(() => { void load(); }, [load, version]);
  const pending = rows.filter(noticePending);
  if (!pending.length && !filledLine && !info) return null;
  const queueable = pending.filter(noticeQueueable);
  const due = pending.length ? noticeDue(pending[0].closed_at) : null;
  const late = due != null && Date.parse(due) < Date.now();
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await work(); await load(); } catch (e) { setError(outcomeError(e, en)); } finally { setBusy(false); }
  };
  return <div className={`${styles.bar} ${late ? styles.late : ""}`} role="status">
    {filledLine && <div className={styles.head}>{filledLine}</div>}
    {pending.length > 0 && <div className={styles.head}>
      <Mail size={16} aria-hidden="true"/>
      <span className={styles.text}>{tr(`${pending.length} ứng viên chưa được báo "vị trí đã tuyển đủ" · hạn ${day(due!)}${late ? " (đã quá hạn)" : ""}`,
        `${pending.length} candidates not told the position is filled · due ${day(due!)}${late ? " (overdue)" : ""}`)}</span>
      {queueable.length > 0 && <button type="button" className={styles.primary} disabled={busy} onClick={() => { setInfo(""); setCompose(queueable); }}>
        <Send size={14} aria-hidden="true"/>{tr(`Gửi email (${queueable.length})`, `Send email (${queueable.length})`)}</button>}
      <button type="button" className={styles.link} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? tr("Ẩn", "Hide") : tr("Xem ai", "Who")}</button>
    </div>}
    {info && <p className={styles.hint}>{info}</p>}
    {error && <p className={styles.hint} role="alert">{error}</p>}
    {open && pending.length > 0 && <ul className={styles.list}>{pending.map((r) => {
      const s = noticeState(r);
      return <li key={r.application_id}>
        <span className={styles.name}>{r.candidate_name}</span>
        <span className={styles.why}>{s === "todo"
          ? (!r.candidate_email ? tr("chưa có email", "no email") : r.email_allowed === false ? tr("email ngoài danh sách TEST", "email outside TEST allowlist") : tr(`đóng ${day(r.closed_at)}`, `closed ${day(r.closed_at)}`))
          : mailStatusLabel(r.mail_status, en)}</span>
        {noticeQueueable(r) && <button type="button" className={styles.link} disabled={busy} onClick={() => { setInfo(""); setCompose([r]); }}>{tr("Gửi email", "Send email")}</button>}
        {s === "failed" && <button type="button" className={styles.link} disabled={busy} onClick={() => void act(async () => { if (!(await retryNoticeMail(r.application_id))) throw new Error("Retry unavailable"); })}>{tr("Gửi lại", "Retry")}</button>}
        <button type="button" className={styles.link} disabled={busy} title={tr("Đã gọi điện hoặc báo bằng cách khác", "Called or told another way")} onClick={() => void act(() => markCandidateNotice(r.application_id, true))}>{tr("Đã báo cách khác", "Told another way")}</button>
      </li>;
    })}</ul>}
    {compose && <NoticeMailDialog en={en} jobId={jobId} rows={compose} onCancel={() => setCompose(null)}
      onDone={(message) => { setCompose(null); setInfo(message); void load(); }}/>}
  </div>;
}
