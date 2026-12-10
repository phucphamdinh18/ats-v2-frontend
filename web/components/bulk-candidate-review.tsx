"use client";

import { useEffect, useRef, useState } from "react";
import type { Job } from "@/lib/policy";
import { ApiError } from "@/lib/supabase";
import { createManualCandidateApplication } from "@/lib/candidates";
import { CvReadError, driveLinkProblem, readCvPdf } from "@/lib/cv-autofill";
import { autoAssessCandidate } from "@/lib/auto-assess";
import { CANDIDATE_FIELDS, batchDuplicateErrors, blankCandidate, candidateErrors, validateCandidate } from "@/lib/candidate-form-rules";
import type { CandidateField, CandidateFieldErrors, CandidateForm } from "@/lib/candidate-form-rules";
import styles from "./bosch-v2-candidate-intake.module.css";

type SourceOption = { sub_source: string; source: string; source_ownership: string };
type RowStatus = "reading" | "ready" | "saving" | "saved" | "error";
type Row = { key: string; fileName: string; form: CandidateForm; status: RowStatus; note: string; error: string; fieldErrors: CandidateFieldErrors; requestId: string | null; payload: string | null };

const copyFor = (en: boolean) => en ? {
  heading: (n: number) => `Review ${n} CVs before saving`,
  help: "Each CV was read on this computer (not uploaded). After saving, ATS sends the CV text without name, email, phone, links or address to AI to assess fit and complete the profile. Check every card, paste the Drive link of that CV file and choose a source, then save one card or save all.",
  sourceAll: "Source for all cards without one", apply: "Apply", saveAll: (n: number) => `Save all (${n})`, saveOne: "Save this candidate", retryOne: "Retry saving", saving: "Saving…", remove: "Remove", cancel: "Close list",
  reading: "Reading CV…", saved: "Saved to the New stage.", assessing: "Saved · AI is assessing the CV…", assessed: "Saved · AI assessed the CV and completed the profile.", assessNoJd: "Saved · AI not run: the Job has no JD yet.", assessQuota: "Saved · AI not run: free AI quota used up today.", assessFail: "Saved · AI could not assess this CV; run it from the candidate.", check: "Check this card",
  confirmAll: (n: number, title: string) => `Save ${n} candidate(s) to the New stage of ${title}? CVs are stored only as Drive links; AI then assesses each CV (personal details removed).`,
  summary: (ok: number, bad: number) => `Saved ${ok} candidate(s).${bad ? ` ${bad} card(s) still need fixing (marked in red).` : ""}`,
  nothingToSave: "No card is ready to save. Fix the fields marked in red.",
  cvErr: { NOT_PDF: "Not a PDF: type the details in.", TOO_LARGE: "PDF larger than 15 MB: type the details in.", NO_TEXT: "Scanned PDF with no text: type the details in.", UNREADABLE: "Could not read this PDF: type the details in." },
  filled: "Filled from the CV. Check name and title.", nothingFound: "No details found in this PDF: type them in.",
  name: "Full name", email: "Email", phone: "Phone number", currentTitle: "Current job title", source: "Candidate source", choose: "Choose a source", drive: "Google Drive CV link", fileName: "CV file name", addError: "Could not add the candidate.",
} : {
  heading: (n: number) => `Kiểm tra ${n} CV trước khi lưu`,
  help: "Mỗi CV được đọc ngay trên máy (không tải lên). Sau khi lưu, ATS gửi nội dung CV đã xoá họ tên, email, SĐT, link, địa chỉ cho AI để đánh giá độ phù hợp và điền thêm hồ sơ. Kiểm tra từng thẻ, dán link Drive của đúng file CV đó và chọn Nguồn, rồi lưu từng thẻ hoặc Lưu tất cả.",
  sourceAll: "Nguồn cho các thẻ chưa chọn", apply: "Áp dụng", saveAll: (n: number) => `Lưu tất cả (${n})`, saveOne: "Lưu ứng viên này", retryOne: "Thử lưu lại", saving: "Đang lưu…", remove: "Bỏ thẻ này", cancel: "Đóng danh sách",
  reading: "Đang đọc CV…", saved: "Đã lưu vào vòng Mới ứng tuyển.", assessing: "Đã lưu · AI đang đánh giá CV…", assessed: "Đã lưu · AI đã đánh giá CV và điền thêm hồ sơ.", assessNoJd: "Đã lưu · Chưa chạy AI: Job chưa có JD.", assessQuota: "Đã lưu · Chưa chạy AI: hết lượt AI miễn phí hôm nay.", assessFail: "Đã lưu · AI chưa đánh giá được CV này, hãy chạy lại trong hồ sơ ứng viên.", check: "Cần kiểm tra thẻ này",
  confirmAll: (n: number, title: string) => `Lưu ${n} ứng viên vào vòng Mới ứng tuyển của vị trí ${title}? CV chỉ lưu dưới dạng link Drive; sau đó AI đánh giá từng CV (đã xoá thông tin cá nhân).`,
  summary: (ok: number, bad: number) => `Đã lưu ${ok} ứng viên.${bad ? ` Còn ${bad} thẻ cần sửa (đánh dấu đỏ).` : ""}`,
  nothingToSave: "Chưa có thẻ nào đủ thông tin để lưu. Sửa các ô đánh dấu đỏ.",
  cvErr: { NOT_PDF: "Không phải PDF: vui lòng nhập tay.", TOO_LARGE: "PDF lớn hơn 15 MB: vui lòng nhập tay.", NO_TEXT: "PDF scan dạng ảnh, không có chữ: vui lòng nhập tay.", UNREADABLE: "Không đọc được PDF này: vui lòng nhập tay." },
  filled: "Đã tự điền từ CV. Kiểm tra lại họ tên và chức danh.", nothingFound: "Không tìm thấy thông tin trong PDF: vui lòng nhập tay.",
  name: "Họ và tên ứng viên", email: "Email ứng viên", phone: "Số điện thoại ứng viên", currentTitle: "Chức danh hiện tại", source: "Nguồn ứng viên", choose: "Chọn nguồn", drive: "Link CV Google Drive", fileName: "Tên tệp CV", addError: "Chưa thêm được ứng viên.",
};

let keySeq = 0;

export default function BulkCandidateReview({ job, files, en, sourceOptions, defaultSource, onClose, onCreated, onSessionLost }: {
  job: Job; files: File[]; en: boolean; sourceOptions: SourceOption[]; defaultSource: string;
  onClose: () => void; onCreated: () => Promise<void>; onSessionLost: () => void;
}) {
  const copy = copyFor(en);
  const err = en ? candidateErrors.en : candidateErrors.vi;
  const [rows, setRows] = useState<Row[]>(() => files.map((file) => ({ key: `cv-${++keySeq}`, fileName: file.name, form: { ...blankCandidate, documentName: file.name.slice(0, 255), subSource: defaultSource }, status: "reading", note: copy.reading, error: "", fieldErrors: {}, requestId: null, payload: null })));
  const [sourceAll, setSourceAll] = useState(defaultSource);
  const [summary, setSummary] = useState("");
  const [savingAll, setSavingAll] = useState(false);
  const alive = useRef(true);
  const cvTexts = useRef(new Map<string, string>());
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const open = job.status === "OPEN";

  useEffect(() => {
    alive.current = true;
    const keys = rowsRef.current.map((row) => row.key);
    void (async () => {
      for (const [index, file] of files.entries()) {
        let patch: Partial<Row>;
        try {
          const guess = await readCvPdf(file);
          const filled: Partial<CandidateForm> = {};
          if (guess.fullName) filled.fullName = guess.fullName.slice(0, 160);
          if (guess.email) filled.email = guess.email.slice(0, 254);
          if (guess.phone) filled.phone = guess.phone.slice(0, 40);
          if (guess.currentTitle) filled.currentTitle = guess.currentTitle.slice(0, 160);
          if (guess.cvText) cvTexts.current.set(keys[index], guess.cvText);
          const found = Object.keys(filled).length > 0;
          patch = { status: "ready", note: found ? copy.filled : copy.nothingFound };
          if (!alive.current) return;
          setRows((current) => current.map((row) => row.key === keys[index] ? { ...row, ...patch, form: { ...row.form, ...filled } } : row));
          continue;
        } catch (cause) {
          const code = cause instanceof CvReadError ? cause.code : "UNREADABLE";
          patch = { status: "ready", note: copy.cvErr[code] };
        }
        if (!alive.current) return;
        setRows((current) => current.map((row) => row.key === keys[index] ? { ...row, ...patch } : row));
      }
    })();
    return () => { alive.current = false; };
    // Files are fixed for the life of this review list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patchRow = (key: string, patch: Partial<Row>) => setRows((current) => current.map((row) => row.key === key ? { ...row, ...patch } : row));
  const editRow = (key: string, field: CandidateField, value: string) => setRows((current) => current.map((row) => {
    if (row.key !== key || row.form[field] === value) return row;
    const fieldErrors = { ...row.fieldErrors };
    delete fieldErrors[field];
    if (field === "email" || field === "phone") { delete fieldErrors.email; delete fieldErrors.phone; }
    // A changed payload is a new operation; never reuse an uncertain write's ID.
    return { ...row, form: { ...row.form, [field]: value }, fieldErrors, error: "", status: row.status === "error" ? "ready" : row.status, requestId: null, payload: null };
  }));

  /** Validates every unsaved row (including duplicates inside the list) and marks errors. */
  function checkRows(current: Row[]) {
    const pending = current.filter((row) => row.status !== "saved");
    const dupes = batchDuplicateErrors(pending.map((row) => row.form), err);
    const result = new Map<string, CandidateFieldErrors>();
    pending.forEach((row, index) => result.set(row.key, { ...validateCandidate(row.form, err), ...dupes[index] }));
    return result;
  }

  async function saveRow(row: Row): Promise<boolean> {
    const values: CandidateForm = { ...row.form, driveUrl: driveLinkProblem(row.form.driveUrl).url ?? row.form.driveUrl };
    const payload = JSON.stringify({ jobId: job.id, ...values });
    const id = row.payload === payload && row.requestId ? row.requestId : crypto.randomUUID();
    patchRow(row.key, { status: "saving", error: "", requestId: id, payload });
    try {
      const result = await createManualCandidateApplication({ requestId: id, jobId: job.id, ...values });
      const cvText = cvTexts.current.get(row.key);
      const assess = !!result?.application_id && !!cvText;
      if (alive.current) patchRow(row.key, { status: "saved", note: assess ? copy.assessing : copy.saved, error: "", fieldErrors: {}, requestId: null, payload: null });
      if (assess) {
        cvTexts.current.delete(row.key);
        void autoAssessCandidate(result.application_id, cvText, values.fullName, en ? "en" : "vi").then((outcome) => {
          const note = { done: copy.assessed, skipped: copy.saved, no_jd: copy.assessNoJd, quota: copy.assessQuota, error: copy.assessFail }[outcome];
          if (alive.current) patchRow(row.key, { note });
          if (outcome === "done") void onCreated();
        });
      }
      return true;
    } catch (cause) {
      const apiError = cause instanceof ApiError ? cause : undefined;
      if (apiError?.status === 401) onSessionLost();
      const definitive = !!apiError?.status && [400, 403, 404, 409, 413].includes(apiError.status);
      const message = cause instanceof Error ? cause.message : copy.addError;
      const field = apiError?.field as CandidateField | undefined;
      if (alive.current) patchRow(row.key, { status: "error", error: message, fieldErrors: field && CANDIDATE_FIELDS.includes(field) ? { [field]: message } : {}, ...(definitive ? { requestId: null, payload: null } : {}) });
      return false;
    }
  }

  async function saveOne(key: string) {
    const row = rowsRef.current.find((item) => item.key === key);
    if (!row || !open || row.status === "saving" || row.status === "saved") return;
    const errors = checkRows(rowsRef.current).get(key) ?? {};
    if (Object.keys(errors).length) { patchRow(key, { status: "error", fieldErrors: errors, error: copy.check }); return; }
    if (await saveRow(row)) await onCreated();
  }

  async function saveAll() {
    if (!open || savingAll) return;
    const current = rowsRef.current;
    const checks = checkRows(current);
    const ready = current.filter((row) => row.status !== "saved" && row.status !== "reading" && !Object.keys(checks.get(row.key) ?? {}).length);
    setRows((list) => list.map((row) => {
      const errors = checks.get(row.key);
      return errors && Object.keys(errors).length ? { ...row, status: "error", fieldErrors: errors, error: copy.check } : row;
    }));
    if (!ready.length) { setSummary(copy.nothingToSave); return; }
    if (!window.confirm(copy.confirmAll(ready.length, job.title))) return;
    setSavingAll(true);
    setSummary("");
    let ok = 0;
    for (const row of ready) {
      if (!alive.current) return;
      if (await saveRow(row)) ok += 1;
    }
    if (!alive.current) return;
    setSavingAll(false);
    // rowsRef may not have re-rendered yet: count from the snapshot taken before saving.
    const left = current.filter((row) => row.status !== "saved").length - ok;
    setSummary(copy.summary(ok, left));
    if (ok) await onCreated();
  }

  const unsaved = rows.filter((row) => row.status !== "saved").length;
  const invalid = (row: Row, field: CandidateField) => row.fieldErrors[field] ? { "aria-invalid": true as const, style: { borderColor: "#c8102e", background: "#fff7f8" } } : {};
  const fieldError = (row: Row, field: CandidateField) => row.fieldErrors[field] && <span style={{ color: "#922139", fontWeight: 600 }}>{row.fieldErrors[field]}</span>;

  return <div aria-label={copy.heading(rows.length)} role="region">
    <div className={styles.header}><div><h3>{copy.heading(rows.length)}</h3><p>{copy.help}</p></div></div>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end", margin: "0 0 12px" }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontWeight: 700, minWidth: 260, flex: "1 1 260px" }}>{copy.sourceAll}
        <select aria-label={copy.sourceAll} value={sourceAll} onChange={(event) => setSourceAll(event.target.value)} style={{ minHeight: 37, borderRadius: 5, border: "1px solid #bfccd9", padding: "8px 10px" }}><option value="">{copy.choose}</option>{sourceOptions.map((source) => <option key={source.sub_source} value={source.sub_source}>{source.sub_source} · {source.source} · {source.source_ownership}</option>)}</select></label>
      <button type="button" className={styles.retry} style={{ marginBottom: 8 }} disabled={!sourceAll} onClick={() => setRows((list) => list.map((row) => row.status === "saved" || row.form.subSource ? row : { ...row, form: { ...row.form, subSource: sourceAll }, fieldErrors: { ...row.fieldErrors, subSource: undefined } }))}>{copy.apply}</button>
      <span style={{ flex: "1 1 auto" }} />
      <button type="button" className={styles.retry} style={{ marginBottom: 8 }} onClick={onClose} disabled={savingAll}>{copy.cancel}</button>
      <button type="button" className={styles.submit} onClick={() => void saveAll()} disabled={!open || savingAll || !unsaved}>{savingAll ? copy.saving : copy.saveAll(unsaved)}</button>
    </div>
    {summary && <p className={`${styles.notice} ${summary === copy.nothingToSave ? styles.error : styles.success}`} role="status">{summary}</p>}
    {rows.map((row, index) => {
      const n = index + 1;
      const locked = !open || row.status === "saving" || row.status === "saved" || row.status === "reading" || savingAll;
      const label = (text: string) => `${text} (CV ${n})`;
      return <article key={row.key} aria-label={`CV ${n}: ${row.fileName}`} style={{ border: `1px solid ${row.status === "error" ? "#e7adb7" : row.status === "saved" ? "#b3ddbd" : "#d7dee8"}`, background: row.status === "saved" ? "#f3fbf5" : "#fff", borderRadius: 7, padding: 14, margin: "0 0 12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline", margin: "0 0 10px", flexWrap: "wrap" }}>
          <strong>{n}/{rows.length} · {row.fileName}</strong>
          <span role="status" style={{ fontWeight: 600, color: row.status === "error" ? "#922139" : row.status === "saved" ? "#206a36" : "#526277" }}>{row.status === "error" ? row.error : row.note}</span>
        </div>
        {row.status !== "saved" && <div className={styles.form}>
          <label>{copy.name} *<input aria-label={label(copy.name)} value={row.form.fullName} onChange={(event) => editRow(row.key, "fullName", event.target.value)} maxLength={160} disabled={locked} {...invalid(row, "fullName")} />{fieldError(row, "fullName")}</label>
          <label>{copy.email}<input aria-label={label(copy.email)} type="email" value={row.form.email} onChange={(event) => editRow(row.key, "email", event.target.value)} maxLength={254} disabled={locked} {...invalid(row, "email")} />{fieldError(row, "email")}</label>
          <label>{copy.phone}<input aria-label={label(copy.phone)} value={row.form.phone} onChange={(event) => editRow(row.key, "phone", event.target.value)} maxLength={40} disabled={locked} {...invalid(row, "phone")} />{fieldError(row, "phone")}</label>
          <label>{copy.currentTitle}<input aria-label={label(copy.currentTitle)} value={row.form.currentTitle} onChange={(event) => editRow(row.key, "currentTitle", event.target.value)} maxLength={160} disabled={locked} {...invalid(row, "currentTitle")} />{fieldError(row, "currentTitle")}</label>
          <label>{copy.source} *<select aria-label={label(copy.source)} value={row.form.subSource} onChange={(event) => editRow(row.key, "subSource", event.target.value)} disabled={locked} {...invalid(row, "subSource")}><option value="">{copy.choose}</option>{sourceOptions.map((source) => <option key={source.sub_source} value={source.sub_source}>{source.sub_source} · {source.source} · {source.source_ownership}</option>)}</select>{fieldError(row, "subSource")}</label>
          <label>{copy.drive} *<input aria-label={label(copy.drive)} type="url" value={row.form.driveUrl} onChange={(event) => editRow(row.key, "driveUrl", event.target.value)} placeholder="https://drive.google.com/file/d/..." disabled={locked} {...invalid(row, "driveUrl")} />{fieldError(row, "driveUrl")}</label>
          <label>{copy.fileName} *<input aria-label={label(copy.fileName)} value={row.form.documentName} onChange={(event) => editRow(row.key, "documentName", event.target.value)} maxLength={255} disabled={locked} {...invalid(row, "documentName")} />{fieldError(row, "documentName")}</label>
          <div className={styles.actions}>
            <button type="button" className={styles.retry} onClick={() => setRows((list) => list.filter((item) => item.key !== row.key))} disabled={locked}>{copy.remove}</button>
            <button type="button" className={styles.submit} onClick={() => void saveOne(row.key)} disabled={locked}>{row.status === "saving" ? copy.saving : row.requestId ? copy.retryOne : copy.saveOne}</button>
          </div>
        </div>}
        {row.status === "saved" && <p style={{ margin: 0 }}>{row.form.fullName} · {row.form.email || row.form.phone}</p>}
      </article>;
    })}
  </div>;
}
