"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, CalendarPlus, ChevronDown, ChevronLeft, LogOut, Pencil, RotateCcw, X } from "lucide-react";
import {
  closeApplication, outcomeError, reasonLabel, reopenApplication, suggestedRejectReason,
  REJECT_REASONS, WITHDRAW_REASONS, type CloseKind, type OutcomeReason,
} from "@/lib/application-outcomes";
import styles from "./candidate-actions-menu.module.css";
import RejectionMailDialog from "./rejection-mail-dialog";
import { mailStatusLabel } from "@/lib/candidate-notice";
import { getClient } from "@/lib/supabase";

export type CandidateMenuTarget = { application_id: string; candidate_name: string; stage: string; status: string; offer_status?: string | null };
type Move = { stage: string; label: string; hint: string; blocked?: string };

/** Peter 2026-12-08: the candidate's own "Thao tác" menu, styled like Job actions. */
export default function CandidateActionsMenu({ application, en, busy, previous, next, onMove, onInvite, onEdit, onChanged, jobLocked }: {
  application: CandidateMenuTarget; en: boolean; busy?: boolean;
  previous?: Move; next?: Move;
  onMove: (stage: string) => void;
  onInvite?: () => void;
  /** Opens the candidate profile editor (merged from the old "⋯" menu, Peter 2026-12-08). */
  onEdit?: () => void;
  onChanged: (message: string) => void;
  /** Reason the Job blocks stage moves, interviews and reopening (Job not Open). */
  jobLocked?: string;
}) {
  const [open, setOpen] = useState(false);
  const [rejectDialog,setRejectDialog]=useState(false);
  const [mailStatus,setMailStatus]=useState<string|null>(null);
  const [mailDue,setMailDue]=useState<string|null>(null);
  useEffect(()=>{if(application.status!=="REJECTED")return;let live=true;void getClient().rpc("ats_rejection_mail_context",{p_application_id:application.application_id}).then(({data,error})=>{if(live&&!error){setMailStatus(data?.status??null);setMailDue(data?.due_at??null);}});return()=>{live=false};},[application.application_id,application.status]);
  const [mode, setMode] = useState<"menu" | CloseKind>("menu");
  const [reason, setReason] = useState<OutcomeReason>(suggestedRejectReason(application.stage));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const wrapper = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), id = useId();
  const active = application.status === "ACTIVE";
  const closable = active && ["NEW", "SCREEN", "INTERVIEW"].includes(application.stage);
  const awaitingOnboarding = active && application.offer_status === "ACCEPTED";
  const closed = application.status === "REJECTED" || application.status === "WITHDRAWN";

  const [place, setPlace] = useState<CSSProperties>();

  useEffect(() => { setOpen(false); setMode("menu"); setError(""); }, [application.application_id, application.stage, application.status]);
  // Peter 2026-12-10: the menu was cut off by the snapshot panel. It now floats over the page (fixed),
  // next to the button, kept inside the window, and follows the button on scroll, resize and zoom.
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const r = trigger.current?.getBoundingClientRect();
      if (!r) return;
      const vw = window.innerWidth, vh = window.innerHeight, gap = 8;
      const width = Math.min(320, vw - 2 * gap);
      const left = Math.max(gap, Math.min(r.left + width <= vw - gap ? r.left : r.right - width, vw - width - gap));
      const below = vh - r.bottom - gap, above = r.top - gap;
      const up = below < 260 && above > below;
      setPlace({ position: "fixed", left, width, right: "auto", ...(up ? { top: "auto", bottom: vh - r.top + 5, maxHeight: above - 5 } : { top: r.bottom + 5, maxHeight: below - 5 }), overflowY: "auto" });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [open, mode]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (e.target instanceof Node && !wrapper.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    wrapper.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled), input, textarea')?.focus();
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, mode]);

  function close(focus = false) { setOpen(false); setMode("menu"); setError(""); if (focus) trigger.current?.focus(); }
  function startClose(kind: CloseKind) {
    if(kind==="REJECT"){close();setRejectDialog(true);return;}
    setMode(kind); setNote(""); setError("");
    setReason("ACCEPTED_OTHER_OFFER");
  }
  async function confirm() {
    if (mode === "menu") return;
    if ((reason === "OTHER_REJECT" || reason === "OTHER_WITHDRAW") && !note.trim()) { setError(en ? "Add a note for Other." : "Cần ghi chú khi chọn Khác."); return; }
    setSaving(true); setError("");
    try {
      await closeApplication(application.application_id, mode, reason, note);
      close(true);
      onChanged(mode === "REJECT" ? (en ? `${application.candidate_name} was rejected.` : `Đã loại ${application.candidate_name}.`)
        : (en ? `${application.candidate_name} was marked as withdrawn.` : `Đã ghi nhận ${application.candidate_name} rút hồ sơ.`));
    } catch (cause) { setError(outcomeError(cause, en)); } finally { setSaving(false); }
  }
  async function reopen() {
    if(["SENT","UNCERTAIN","PROCESSING"].includes(mailStatus||"")&&!window.confirm(en?"A rejection/position-filled email was sent or may be sending. Reopen anyway?":"Email đã gửi hoặc có thể đang gửi. Bạn vẫn muốn mở lại hồ sơ?"))return;
    setSaving(true); setError("");
    try {
      await reopenApplication(application.application_id);
      close(true);
      onChanged(en ? `${application.candidate_name} was reopened.` : `Đã mở lại hồ sơ ${application.candidate_name}.`);
    } catch (cause) { setError(outcomeError(cause, en)); } finally { setSaving(false); }
  }
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (mode !== "menu") setMode("menu"); else close(true); return; }
    if (mode !== "menu" || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    const items = Array.from(wrapper.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') || []);
    const at = items.findIndex((x) => x === document.activeElement);
    items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  }
  const item = (key: string, icon: React.ReactNode, title: string, hint: string, onClick: () => void, opts: { disabled?: boolean; danger?: boolean } = {}) =>
    <button key={key} type="button" role="menuitem" disabled={opts.disabled || busy || saving} className={opts.danger ? styles.danger : undefined} onClick={onClick}>
      {icon}<span>{title}<small>{hint}</small></span>
    </button>;
  const reasons = mode === "REJECT" ? REJECT_REASONS : WITHDRAW_REASONS;

  return <div className={styles.wrap} ref={wrapper}>
    <button type="button" ref={trigger} className={styles.trigger} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => { setMode("menu"); setOpen((x) => !x); }}>
      {busy || saving ? (en ? "Processing…" : "Đang xử lý…") : (en ? "Actions" : "Thao tác")} <ChevronDown size={15} aria-hidden="true"/>
    </button>
    {rejectDialog&&<RejectionMailDialog en={en} application={application} onCancel={()=>setRejectDialog(false)} onDone={message=>{setRejectDialog(false);onChanged(message);}}/>}
    {open && <div id={id} className={styles.panel} style={place} role={mode === "menu" ? "menu" : "dialog"} aria-label={en ? "Candidate actions" : "Thao tác ứng viên"} onKeyDown={keys}>
      {mode === "menu" ? <>
        {onEdit && item("edit", <Pencil size={17} aria-hidden="true"/>, en ? "Edit candidate" : "Sửa ứng viên",
          en ? "Name, contact, profile" : "Tên, liên hệ, hồ sơ", () => { close(); onEdit(); })}
        {onEdit && <div className={styles.sep} role="separator"/>}
        {jobLocked && active && <p className={styles.hint}>{jobLocked}</p>}
        {next && item("next", <ArrowRight size={17} aria-hidden="true"/>, next.label, jobLocked || next.blocked || next.hint, () => { close(); onMove(next.stage); }, { disabled: !active || !!jobLocked || !!next.blocked })}
        {onInvite && item("invite", <CalendarPlus size={17} aria-hidden="true"/>, en ? "Invite to interview" : "Mời phỏng vấn",
          en ? "Schedule the next round" : "Lên lịch vòng tiếp theo", () => { close(); onInvite(); }, { disabled: !(active && application.stage === "INTERVIEW") || !!jobLocked })}
        {previous && item("prev", <ArrowLeft size={17} aria-hidden="true"/>, previous.label, previous.hint, () => { close(); onMove(previous.stage); }, { disabled: !active || !!jobLocked })}
        <div className={styles.sep} role="separator"/>
        {item("reject", <X size={17} aria-hidden="true"/>, en ? "Reject candidate" : "Loại ứng viên",
          en ? "Failed CV, phone screen, interview…" : "Rớt CV, phone screen, phỏng vấn…", () => startClose("REJECT"), { disabled: !closable || awaitingOnboarding, danger: true })}
        {item("withdraw", <LogOut size={17} aria-hidden="true"/>, en ? "Candidate withdrew" : "Ứng viên rút",
          en ? "Took another offer, no response…" : "Nhận offer khác, không phản hồi…", () => startClose("WITHDRAW"), { disabled: !closable })}
        {item("reopen", <RotateCcw size={17} aria-hidden="true"/>, en ? "Reopen application" : "Mở lại hồ sơ",
          en ? "Only for closed applications" : "Chỉ dùng khi hồ sơ đã dừng", () => void reopen(), { disabled: !closed || !!jobLocked })}
        {mailStatus&&<p className={styles.hint}>Email: {mailStatusLabel(mailStatus,en)}{mailStatus==="QUEUED"&&mailDue?" · "+new Date(mailDue).toLocaleString(en?"en-GB":"vi-VN",{timeZone:"Asia/Ho_Chi_Minh"}):""}</p>}
        {mailStatus==="FAILED"&&item("retry",<RotateCcw size={17}/>,en?"Retry email":"Gửi lại email",en?"Only confirmed failures":"Chỉ lỗi xác nhận chưa gửi",()=>{setSaving(true);void Promise.resolve(getClient().rpc("ats_retry_rejection_mail",{p_application_id:application.application_id})).then(({data,error})=>{if(error||!data)setError(error?.message||"Retry unavailable");else setMailStatus("QUEUED");}).finally(()=>setSaving(false));})}
        {error && <p className={styles.error} role="alert">{error}</p>}
      </> : <form onSubmit={(e) => { e.preventDefault(); void confirm(); }}>
        <div className={styles.head}>
          <button type="button" aria-label={en ? "Back" : "Quay lại"} onClick={() => { setMode("menu"); setError(""); }}><ChevronLeft size={17} aria-hidden="true"/></button>
          <strong>{mode === "REJECT" ? (en ? "Reject candidate" : "Loại ứng viên") : (en ? "Candidate withdrew" : "Ứng viên rút")}</strong>
        </div>
        <fieldset className={styles.reasons}>
          <legend className={styles.srOnly}>{en ? "Reason" : "Lý do"}</legend>
          {reasons.map((r) => <label key={r} className={reason === r ? styles.on : undefined}>
            <input type="radio" name={`${id}-reason`} value={r} checked={reason === r} onChange={() => setReason(r)}/>
            <span>{reasonLabel(r, en)}</span>
            {mode === "REJECT" && r === suggestedRejectReason(application.stage) && <small>{en ? "suggested" : "gợi ý"}</small>}
          </label>)}
        </fieldset>
        <label className={styles.note}><span className={styles.srOnly}>{en ? "Note" : "Ghi chú"}</span>
          <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
            placeholder={en ? "Note (required for Other)" : "Ghi chú (bắt buộc với Khác)"}/>
        </label>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.row}>
          <button type="button" className={styles.secondary} onClick={() => { setMode("menu"); setError(""); }}>{en ? "Cancel" : "Hủy"}</button>
          <button type="submit" className={styles.primary} disabled={saving}>{saving ? (en ? "Saving…" : "Đang lưu…") : mode === "REJECT" ? (en ? "Confirm reject" : "Xác nhận loại") : (en ? "Confirm withdrawal" : "Xác nhận rút")}</button>
        </div>
        <p className={styles.hint}>{en ? "The candidate stays in the Talent Pool. You can reopen the application later." : "Ứng viên vẫn ở Talent Pool. Có thể mở lại hồ sơ sau."}</p>
      </form>}
    </div>}
  </div>;
}
