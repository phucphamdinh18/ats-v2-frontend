"use client";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock3, Send, XCircle } from "lucide-react";
import { approvalError, decideJobApproval, listJobApprovals, listJobApprovers, requestJobApproval, type JobApproval, type JobApprover } from "@/lib/job-workflow";
import type { Job } from "@/lib/policy";
import { useLanguage } from "./language";
import styles from "./job-approval.module.css";

function when(value: string | null, en: boolean) {
  if (!value) return "";
  return new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

/** Decide buttons shared by the Job panel and the Home inbox. */
function DecideActions({ item, onDone }: { item: JobApproval; onDone: () => void }) {
  const { locale } = useLanguage(), en = locale === "en";
  const [note, setNote] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const decide = async (decision: "APPROVED" | "REJECTED") => {
    setBusy(true); setError("");
    try { await decideJobApproval(item.id, decision, note.trim()); onDone(); }
    catch (cause) { setError(approvalError(cause, en)); }
    finally { setBusy(false); }
  };
  return <div className={styles.decide}>
    <input aria-label={en ? "Note (required to reject)" : "Ghi chú (bắt buộc khi từ chối)"} placeholder={en ? "Note (required to reject)" : "Ghi chú (bắt buộc khi từ chối)"}
      maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy}/>
    <button type="button" className={styles.approve} disabled={busy} onClick={() => decide("APPROVED")}><CheckCircle2 size={16}/>{en ? "Approve" : "Duyệt"}</button>
    <button type="button" className={styles.reject} disabled={busy || !note.trim()} title={!note.trim() ? (en ? "Write a reason first" : "Nhập lý do trước") : undefined} onClick={() => decide("REJECTED")}><XCircle size={16}/>{en ? "Reject" : "Từ chối"}</button>
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </div>;
}

/** Approval state of one Job, shown on top of Job detail. */
export function JobApprovalPanel({ job, canRequest, onChanged }: { job: Job; canRequest: boolean; onChanged?: () => void }) {
  const { locale } = useLanguage(), en = locale === "en";
  const [items, setItems] = useState<JobApproval[] | null>(null), [error, setError] = useState("");
  const [approvers, setApprovers] = useState<JobApprover[]>([]), [approver, setApprover] = useState(""), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false), [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    try { setItems(await listJobApprovals(job.id)); setError(""); }
    catch (cause) { setItems([]); setError(approvalError(cause, en)); }
  }, [job.id, en]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (open && !approvers.length) listJobApprovers().then(setApprovers).catch((cause) => setError(approvalError(cause, en))); }, [open, approvers.length, en]);
  const done = () => { void load(); onChanged?.(); };
  const pending = items?.find((i) => i.status === "PENDING");
  const last = items?.find((i) => i.status !== "PENDING" && i.status !== "CANCELLED");
  const send = async () => {
    setBusy(true); setError("");
    try { await requestJobApproval(job.id, approver, note.trim()); setOpen(false); setNote(""); done(); }
    catch (cause) { setError(approvalError(cause, en)); }
    finally { setBusy(false); }
  };
  const cancel = async (item: JobApproval) => {
    setBusy(true); setError("");
    try { await decideJobApproval(item.id, "CANCELLED", ""); done(); } catch (cause) { setError(approvalError(cause, en)); } finally { setBusy(false); }
  };
  if (items === null) return null;
  // Opened Jobs with no request: approval happened before this step existed; nothing to show.
  if (!items.length && job.status !== "DRAFT") return null;
  return <section className={styles.panel} aria-label={en ? "Job approval" : "Phê duyệt Job"}>
    {pending ? <div className={styles.row}>
      <Clock3 size={20} className={styles.wait}/>
      <div className={styles.text}><strong>{en ? `Waiting for ${pending.approver_name} to approve` : `Đang chờ ${pending.approver_name} duyệt`}</strong>
        <span>{en ? `Sent by ${pending.requester_name} on ${when(pending.created_at, en)}` : `${pending.requester_name} gửi ngày ${when(pending.created_at, en)}`}{pending.request_note ? ` · “${pending.request_note}”` : ""}</span></div>
      {pending.is_mine_to_decide ? <DecideActions item={pending} onDone={done}/>
        : canRequest && <button type="button" className={styles.secondary} disabled={busy} onClick={() => cancel(pending)}>{en ? "Withdraw request" : "Rút yêu cầu"}</button>}
    </div> : last?.status === "APPROVED" ? <div className={styles.row}>
      <CheckCircle2 size={20} className={styles.ok}/>
      <div className={styles.text}><strong>{en ? `Approved by ${last.approver_name} on ${when(last.decided_at, en)}` : `${last.approver_name} đã duyệt ngày ${when(last.decided_at, en)}`}</strong>
        <span>{job.status === "DRAFT" ? (en ? "An Admin can now open this Job." : "Admin có thể mở Job này.") : (en ? "Approved date is filled in automatically." : "Ngày duyệt đã được tự ghi.")}{last.decision_note ? ` · “${last.decision_note}”` : ""}</span></div>
    </div> : <div className={styles.row}>
      {last?.status === "REJECTED" ? <XCircle size={20} className={styles.bad}/> : <Send size={20} className={styles.wait}/>}
      <div className={styles.text}><strong>{last?.status === "REJECTED" ? (en ? `Rejected by ${last.approver_name}` : `${last.approver_name} đã từ chối`) : (en ? "Not sent for approval yet" : "Chưa gửi duyệt")}</strong>
        <span>{last?.status === "REJECTED" ? `“${last.decision_note}” · ${en ? "Edit the Job and send again." : "Sửa Job rồi gửi lại."}` : (en ? "The headcount needs approval before the Job opens. The approved date is recorded automatically." : "Số HC cần được duyệt trước khi mở Job. Ngày duyệt sẽ tự ghi khi được duyệt.")}</span></div>
      {canRequest && job.status === "DRAFT" && !open && <button type="button" className={styles.primary} onClick={() => setOpen(true)}><Send size={16}/>{en ? "Send for approval" : "Gửi duyệt"}</button>}
    </div>}
    {open && <div className={styles.form}>
      <label>{en ? "Approver" : "Người duyệt"}<select value={approver} onChange={(e) => setApprover(e.target.value)} disabled={busy}>
        <option value="">{en ? "Choose…" : "Chọn…"}</option>{approvers.map((a) => <option key={a.user_id} value={a.user_id}>{a.display_name} ({a.email})</option>)}</select></label>
      <label className={styles.grow}>{en ? "Note" : "Ghi chú"}<input maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} placeholder={en ? "Why this headcount is needed" : "Lý do cần tuyển"}/></label>
      <button type="button" className={styles.primary} disabled={busy || !approver} onClick={send}>{en ? "Send" : "Gửi"}</button>
      <button type="button" className={styles.secondary} disabled={busy} onClick={() => setOpen(false)}>{en ? "Cancel" : "Hủy"}</button>
    </div>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </section>;
}

/** Job requests waiting for the signed-in user, shown at the top of Home. */
export function JobApprovalInbox({ onOpenJob, jobs }: { onOpenJob?: (job: Job) => void; jobs: Job[] }) {
  const { locale } = useLanguage(), en = locale === "en";
  const [items, setItems] = useState<JobApproval[]>([]);
  const load = useCallback(async () => {
    try { setItems((await listJobApprovals()).filter((i) => i.is_mine_to_decide)); } catch { setItems([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!items.length) return null;
  return <section className={styles.inbox} aria-label={en ? "Job requests waiting for you" : "Yêu cầu tuyển dụng chờ bạn duyệt"}>
    <h2>{en ? `Job requests waiting for you (${items.length})` : `Yêu cầu tuyển dụng chờ bạn duyệt (${items.length})`}</h2>
    {items.map((item) => {
      const job = jobs.find((j) => j.id === item.job_id);
      return <div key={item.id} className={styles.inboxRow}>
        <div className={styles.text}>
          {job && onOpenJob ? <button type="button" className={styles.link} onClick={() => onOpenJob(job)}>{item.job_title}</button> : <strong>{item.job_title}</strong>}
          <span>{[item.business_unit, `${item.headcount ?? 1} HC`, `${en ? "from" : "từ"} ${item.requester_name}`, when(item.created_at, en)].filter(Boolean).join(" · ")}{item.request_note ? ` · “${item.request_note}”` : ""}</span>
        </div>
        <DecideActions item={item} onDone={load}/>
      </div>;
    })}
  </section>;
}
