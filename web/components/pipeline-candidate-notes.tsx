"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { addApplicationNote, deleteApplicationNote, editApplicationNote, listApplicationNotes, type ApplicationNote, type ApplicationNoteScope } from "@/lib/applications";
import { reasonLabel, type ApplicationState } from "@/lib/application-outcomes";
import { ApiError } from "@/lib/supabase";
import NoticeStatusLine from "./notice-status-line";
import { offerHistoryText, type OfferHistory } from "@/lib/offer-history";
import styles from "./bosch-v2-pipeline.module.css";
import details from "./application-details.module.css";
import { NOTE_STORED_LIMIT, NOTE_TEXT_LIMIT, RichNoteEditor, RichNoteView, noteText } from "./rich-note";

const phoneScreenPrefix = "Phone Screen\n\n";

type NoteAction = { type: "add" } | { type: "edit" | "delete"; note: ApplicationNote };

function displayedBody(note: ApplicationNote) {
  return note.body.startsWith(phoneScreenPrefix) ? note.body.slice(phoneScreenPrefix.length) : note.body;
}

export default function PipelineCandidateNotes({ jobId, applicationId, en, onSessionLost, fullPage = false, outcome, offerHistory }: {
  jobId: string;
  applicationId: string;
  en: boolean;
  onSessionLost: () => void;
  fullPage?: boolean;
  outcome?: ApplicationState;
  offerHistory?: OfferHistory[];
}) {
  const [scope, setScope] = useState<ApplicationNoteScope>("SHARED");
  const [notes, setNotes] = useState<ApplicationNote[] | null>(null);
  const [nextBeforeId, setNextBeforeId] = useState<string>();
  const [draft, setDraft] = useState("");
  const [draftLength, setDraftLength] = useState(0);
  const [action, setAction] = useState<NoteAction | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<"saved" | "deleted" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const ticket = useRef(0);
  const request = useRef<{ id: string; body: string } | null>(null);
  const scopeGroup = useId();
  const preservedPrefix = action?.type === "edit" && action.note.body.startsWith(phoneScreenPrefix) ? phoneScreenPrefix : "";

  const showError = useCallback((cause: unknown) => {
    if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403 || cause.status === 404)) {
      setNotes(null);
      setNextBeforeId(undefined);
      setDraft("");
      setAction(null);
      request.current = null;
      if (cause.status === 401) onSessionLost();
    }
    setError(cause instanceof Error ? cause.message : "");
  }, [onSessionLost]);

  const load = useCallback(async (beforeId?: string) => {
    const current = ++ticket.current;
    setLoading(true);
    setError(null);
    setConflict(false);
    try {
      const page = await listApplicationNotes(jobId, applicationId, beforeId, scope);
      if (ticket.current !== current) return;
      setNextBeforeId(page.nextBeforeId);
      setNotes((previous) => beforeId && previous ? [...previous, ...page.notes] : page.notes);
    } catch (cause) {
      if (ticket.current === current) showError(cause);
    } finally {
      if (ticket.current === current) setLoading(false);
    }
  }, [jobId, applicationId, showError, scope]);

  useEffect(() => {
    setNotes(null);
    setNextBeforeId(undefined);
    setDraft("");
    setAction(null);
    setSaving(false);
    setResult(null);
    request.current = null;
    void load();
    return () => { ticket.current += 1; };
  }, [load]);

  function resetAction() {
    setAction(null);
    setDraft("");
    setDraftLength(0);
    setConflict(false);
    setError(null);
    request.current = null;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || saving || loading || conflict || !notes) return;
    const body = preservedPrefix + draft.trim();
    if (action.type !== "delete" && (!draft.trim() || draftLength > NOTE_TEXT_LIMIT || body.length > NOTE_STORED_LIMIT)) return;
    const current = ticket.current;
    setSaving(true);
    setError(null);
    setResult(null);
    try {
      if (action.type === "add") {
        const retry = request.current?.body === body ? request.current : { id: crypto.randomUUID(), body };
        request.current = retry;
        const note = await addApplicationNote(jobId, applicationId, retry.id, body, scope);
        if (ticket.current !== current) return;
        setNotes((previous) => [note, ...(previous ?? []).filter((item) => item.id !== note.id)]);
      } else if (action.type === "edit") {
        const note = await editApplicationNote(jobId, applicationId, action.note, body);
        if (ticket.current !== current) return;
        setNotes((previous) => previous?.map((item) => item.id === note.id ? note : item) ?? null);
      } else {
        await deleteApplicationNote(jobId, applicationId, action.note);
        if (ticket.current !== current) return;
        setNotes((previous) => previous?.filter((item) => item.id !== action.note.id) ?? null);
      }
      resetAction();
      setResult(action.type === "delete" ? "deleted" : "saved");
    } catch (cause) {
      if (ticket.current !== current) return;
      if (action.type !== "add" && cause instanceof ApiError && cause.status === 409) {
        setConflict(true);
        setError(en ? "This note has changed. Reload the notes and try again." : "Ghi chú đã thay đổi. Hãy tải lại danh sách và thử lại.");
      } else {
        showError(cause);
      }
    } finally {
      if (ticket.current === current) setSaving(false);
    }
  }

  function changeScope(next: ApplicationNoteScope) {
    if (next === scope || saving) return;
    setNotes(null);
    resetAction();
    setResult(null);
    setScope(next);
  }

  function startNote(next: NoteAction) {
    if (saving || loading || action) return;
    resetAction();
    const initial = next.type === "edit" ? displayedBody(next.note) : "";
    setDraft(initial);
    setDraftLength(noteText(initial).length);
    setResult(null);
    setAction(next);
  }

  const form = action && <form className={styles.noteForm} onSubmit={(event) => void save(event)}>
    {action.type === "delete"
      ? <p className={styles.noteConfirmation}>{en ? "Delete this note?" : "Xóa ghi chú này?"}</p>
      : <>
          <RichNoteEditor key={action.type === "edit" ? action.note.id : "new"} initial={draft} en={en} disabled={saving}
            label={action.type === "add" ? (en ? "New note" : "Ghi chú mới") : (en ? "Edit note" : "Sửa ghi chú")}
            onChange={(stored, length) => { setDraft(stored); setDraftLength(length); }}/>
          {(draftLength > NOTE_TEXT_LIMIT || preservedPrefix.length + draft.length > NOTE_STORED_LIMIT)
            ? <small role="alert" style={{ color: "#a61b1b" }}>{draftLength > NOTE_TEXT_LIMIT
              ? (en ? `The note is too long (${draftLength}/${NOTE_TEXT_LIMIT} characters).` : `Ghi chú quá dài (${draftLength}/${NOTE_TEXT_LIMIT} ký tự).`)
              : (en ? "Too much formatting. Remove some colours or styles." : "Định dạng quá nhiều. Hãy bớt màu hoặc kiểu chữ.")}</small>
            : <small style={{ color: "#64748b" }}>{draftLength}/{NOTE_TEXT_LIMIT}</small>}
        </>}
    <div className={styles.noteHeader}>
      <button type="button" className={styles.actionSecondary} disabled={saving} onClick={resetAction}>
        {en ? "Cancel" : "Hủy"}
      </button>
      <button type="submit" className={styles.actionPrimary} disabled={loading || saving || conflict || (action.type !== "delete" && (!draft.trim() || draftLength > NOTE_TEXT_LIMIT || preservedPrefix.length + draft.length > NOTE_STORED_LIMIT))}>
        {action.type === "delete"
          ? (saving ? (en ? "Deleting…" : "Đang xóa…") : (en ? "Delete note" : "Xóa ghi chú"))
          : (saving ? (en ? "Saving…" : "Đang lưu…") : (en ? "Save note" : "Lưu ghi chú"))}
      </button>
    </div>
  </form>;

  return <section className={`${styles.profileCard}${fullPage ? ` ${details.notes}` : ""}`}>
    <div className={styles.noteHeader}>
      <h3>{en ? (fullPage ? "Job notes" : "Notes") : (fullPage ? "Ghi chú theo Job" : "Ghi chú")}</h3>
      {notes && !action && <button type="button" className={styles.actionSecondary} disabled={loading}
        onClick={() => startNote({ type: "add" })}>{en ? "Add note" : "Thêm ghi chú"}</button>}
    </div>
    {outcome && ["REJECTED", "WITHDRAWN"].includes(outcome.status) && <div className={styles.outcomeNote} aria-label={en ? "Internal application outcome" : "Kết quả hồ sơ nội bộ"}>
      <strong>{outcome.outcome_reason === "POSITION_FILLED" ? (en ? "Position filled" : "Vị trí đã đủ người") : outcome.status === "REJECTED" ? (en ? "Candidate rejected" : "Ứng viên bị loại") : (en ? "Candidate withdrew" : "Ứng viên rút")}</strong>
      <p>{en ? "Reason" : "Lý do"}: {reasonLabel(outcome.outcome_reason, en) || (en ? "Not recorded" : "Chưa ghi nhận")}</p>
      {outcome.outcome_note && <p>{outcome.outcome_note}</p>}
      {outcome.closed_at && <small><time dateTime={outcome.closed_at}>{new Date(outcome.closed_at).toLocaleString(en ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</time> · {en ? "Internal only" : "Chỉ nội bộ"}</small>}
      {outcome.status === "REJECTED" && <NoticeStatusLine applicationId={applicationId} jobId={jobId} positionFilled={outcome.outcome_reason === "POSITION_FILLED"} closedAt={outcome.closed_at} en={en}/>}
    </div>}
    {!!offerHistory?.length && <p className={styles.offeredLine}><strong>{en ? "Previously offered" : "Từng được offer"}</strong>: {offerHistory.map((h) => offerHistoryText(h, en)).join("; ")}</p>}
    <div className={styles.noteVisibility} role="group" aria-label={en ? "Note visibility" : "Phạm vi ghi chú"}>
      <label><input name={scopeGroup} type="radio" checked={scope === "SHARED"} disabled={saving}
        onChange={() => changeScope("SHARED")}/>{en ? "Shared with job team" : "Ghi chú chung cho team"}</label>
      <label><input name={scopeGroup} type="radio" checked={scope === "PRIVATE"} disabled={saving}
        onChange={() => changeScope("PRIVATE")}/>{en ? "Only me" : "Chỉ mình tôi"}</label>
    </div>
    {notes && action?.type === "add" && form}
    {result && <p role="status">{result === "deleted" ? (en ? "Note deleted." : "Đã xóa ghi chú.") : (en ? "Note saved." : "Đã lưu ghi chú.")}</p>}
    {error !== null && <div className={`${styles.notice} ${styles.error}`} role="alert">{error || (en ? "Could not process the notes." : "Chưa xử lý được ghi chú.")}
      {!notes && <button type="button" className={styles.retry} onClick={() => void load()}>{en ? "Try again" : "Thử lại"}</button>}
      {conflict && <button type="button" className={styles.retry} onClick={() => { resetAction(); void load(); }}>
        {en ? "Reload notes" : "Tải lại ghi chú"}</button>}
    </div>}
    {loading && <p role="status">{en ? "Loading notes…" : "Đang tải ghi chú…"}</p>}
    {notes && (notes.length ? <ul className={styles.noteList}>
      {notes.map((note) => <li key={note.id}>
        <div className={styles.noteRow}>
          <div className={styles.noteContent}>
            <RichNoteView body={displayedBody(note)}/>
            <small>{note.author_name || (en ? "ATS user" : "Người dùng ATS")} · <time dateTime={note.created_at}>{new Date(note.created_at).toLocaleString(en ? "en-GB" : "vi-VN")}</time></small>
          </div>
          {note.can_manage && <div className={styles.noteActions}>
            <button type="button" className={styles.actionSecondary} disabled={loading || !!action}
              onClick={() => startNote({ type: "edit", note })}>{en ? "Edit" : "Sửa"}</button>
            <button type="button" className={styles.actionSecondary} disabled={loading || !!action}
              onClick={() => startNote({ type: "delete", note })}>{en ? "Delete" : "Xóa"}</button>
          </div>}
        </div>
        {action && action.type !== "add" && action.note.id === note.id && form}
      </li>)}
    </ul> : <p>{outcome && ["REJECTED", "WITHDRAWN"].includes(outcome.status) ? (en ? "No manual notes yet." : "Chưa có ghi chú thủ công.") : (en ? "No notes yet." : "Chưa có ghi chú.")}</p>)}
    {nextBeforeId && <button type="button" className={styles.actionSecondary} disabled={loading || !!action} onClick={() => void load(nextBeforeId)}>{en ? "Load older notes" : "Xem ghi chú cũ hơn"}</button>}
  </section>;
}
