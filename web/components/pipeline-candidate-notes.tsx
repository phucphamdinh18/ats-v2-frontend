"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { addApplicationNote, APPLICATION_NOTE_LIMIT, listApplicationNotes, type ApplicationNote, type ApplicationNoteScope } from "@/lib/applications";
import { ApiError } from "@/lib/supabase";
import styles from "./bosch-v2-pipeline.module.css";
import details from "./application-details.module.css";

const phoneScreenPrefix = "Phone Screen\n\n";

export default function PipelineCandidateNotes({ jobId, applicationId, en, onSessionLost, canWriteShared, fullPage = false }: {
  jobId: string;
  applicationId: string;
  en: boolean;
  onSessionLost: () => void;
  canWriteShared: boolean;
  fullPage?: boolean;
}) {
  const [scope, setScope] = useState<ApplicationNoteScope>("SHARED");
  const [notes, setNotes] = useState<ApplicationNote[] | null>(null);
  const [nextBeforeId, setNextBeforeId] = useState<string>();
  const [draft, setDraft] = useState("");
  const [composer, setComposer] = useState<"note" | "phone" | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ticket = useRef(0);
  const request = useRef<{ id: string; body: string } | null>(null);
  const scopeGroup = useId();
  const limit = APPLICATION_NOTE_LIMIT - (composer === "phone" ? phoneScreenPrefix.length : 0);

  const showError = useCallback((cause: unknown) => {
    if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403 || cause.status === 404)) {
      setNotes(null);
      setNextBeforeId(undefined);
      setDraft("");
      request.current = null;
      if (cause.status === 401) onSessionLost();
    }
    setError(cause instanceof Error ? cause.message : "");
  }, [onSessionLost]);

  const load = useCallback(async (beforeId?: string) => {
    const current = ++ticket.current;
    setLoading(true);
    setError(null);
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
    request.current = null;
    void load();
    return () => { ticket.current += 1; };
  }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!composer || !text || text.length > limit || saving || loading || !notes || (scope === "SHARED" && !canWriteShared)) return;
    const body = composer === "phone" ? phoneScreenPrefix + text : text;
    const retry = request.current?.body === body ? request.current : { id: crypto.randomUUID(), body };
    request.current = retry;
    const current = ticket.current;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const note = await addApplicationNote(jobId, applicationId, retry.id, body, scope);
      if (ticket.current !== current) return;
      setNotes((previous) => [note, ...(previous ?? []).filter((item) => item.id !== note.id)]);
      setDraft("");
      setComposer(null);
      request.current = null;
      setSaved(true);
    } catch (cause) {
      if (ticket.current === current) showError(cause);
    } finally {
      if (ticket.current === current) setSaving(false);
    }
  }

  function changeScope(next: ApplicationNoteScope) {
    if (next === scope || saving) return;
    setNotes(null);
    setDraft("");
    setComposer(null);
    setSaved(false);
    request.current = null;
    setScope(next);
  }

  function startNote(kind: "note" | "phone") {
    if (saving) return;
    setDraft("");
    setSaved(false);
    setComposer(kind);
    request.current = null;
  }

  function renderNotes(entries: ApplicationNote[], phone = false) {
    return <ul className={styles.noteList}>
      {entries.map((note) => <li key={note.id}>
        <p>{phone ? note.body.slice(phoneScreenPrefix.length) : note.body}</p>
        <small>{note.author_name || (en ? "ATS user" : "Người dùng ATS")} · <time dateTime={note.created_at}>{new Date(note.created_at).toLocaleString(en ? "en-GB" : "vi-VN")}</time></small>
      </li>)}
    </ul>;
  }

  const phoneScreens = notes?.filter((note) => note.body.startsWith(phoneScreenPrefix)) ?? [];
  const generalNotes = notes?.filter((note) => !note.body.startsWith(phoneScreenPrefix)) ?? [];
  return <section className={`${styles.profileCard}${fullPage ? ` ${details.notes}` : ""}`}>
    {scope === "SHARED" && <>
      <div className={styles.noteHeader}>
        <h3>Phone Screen</h3>
        {canWriteShared && notes && !composer && <button type="button" className={styles.actionSecondary} onClick={() => startNote("phone")}>
          {en ? "Add screening brief" : "Thêm tóm tắt sơ vấn"}
        </button>}
      </div>
      <p className={styles.profileMuted}>{en ? "TA handoff · Shared with job team" : "Tóm tắt của TA · Chia sẻ với nhóm Job"}</p>
      {phoneScreens.length ? renderNotes(phoneScreens, true) : notes && <p>
        {en ? "No screening brief on this page." : "Trang này chưa có tóm tắt sơ vấn."}
      </p>}
      <hr className={styles.noteDivider}/>
    </>}
    <div className={styles.noteHeader}>
      <h3>{en ? (fullPage ? "Job notes" : "Notes") : (fullPage ? "Ghi chú theo Job" : "Ghi chú")}</h3>
      {notes && !composer && (scope === "PRIVATE" || canWriteShared) && <button type="button" className={styles.actionSecondary}
        onClick={() => startNote("note")}>{en ? "Add note" : "Thêm ghi chú"}</button>}
    </div>
    <div className={styles.noteVisibility} role="group" aria-label={en ? "Note visibility" : "Phạm vi ghi chú"}>
      <label><input name={scopeGroup} type="radio" checked={scope === "SHARED"} disabled={saving}
        onChange={() => changeScope("SHARED")}/>{en ? "Shared with job team" : "Ghi chú chung cho team"}</label>
      <label><input name={scopeGroup} type="radio" checked={scope === "PRIVATE"} disabled={saving}
        onChange={() => changeScope("PRIVATE")}/>{en ? "Only me" : "Chỉ mình tôi"}</label>
    </div>
    {notes && composer && <form className={styles.noteForm} onSubmit={(event) => void save(event)}>
      <label>{composer === "phone" ? (en ? "Screening brief" : "Tóm tắt sơ vấn") : (en ? "New note" : "Ghi chú mới")}
        <textarea rows={4} maxLength={limit} value={draft} disabled={saving}
          onChange={(event) => { setDraft(event.target.value); setSaved(false); }}/>
      </label>
      <div className={styles.noteHeader}>
        <button type="button" className={styles.actionSecondary} disabled={saving} onClick={() => { setComposer(null); setDraft(""); request.current = null; }}>
          {en ? "Cancel" : "Hủy"}
        </button>
        <button type="submit" className={styles.actionPrimary} disabled={!draft.trim() || loading || saving || (scope === "SHARED" && !canWriteShared)}>
          {saving ? (en ? "Saving…" : "Đang lưu…") : composer === "phone" ? (en ? "Share screening brief" : "Chia sẻ tóm tắt sơ vấn") : (en ? "Save note" : "Lưu ghi chú")}
        </button>
      </div>
    </form>}
    {saved && <p role="status">{en ? "Note saved." : "Đã lưu ghi chú."}</p>}
    {error !== null && <div className={`${styles.notice} ${styles.error}`} role="alert">{error || (en ? "Could not process the notes." : "Chưa xử lý được ghi chú.")}
      {!notes && <button type="button" className={styles.retry} onClick={() => void load()}>{en ? "Try again" : "Thử lại"}</button>}
    </div>}
    {loading && <p role="status">{en ? "Loading notes…" : "Đang tải ghi chú…"}</p>}
    {notes && (generalNotes.length ? renderNotes(generalNotes) : <p>{en ? "No notes yet." : "Chưa có ghi chú."}</p>)}
    {nextBeforeId && <button type="button" className={styles.actionSecondary} disabled={loading || saving} onClick={() => void load(nextBeforeId)}>{en ? "Load older notes" : "Xem ghi chú cũ hơn"}</button>}
  </section>;
}
