"use client";

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import type { Job } from "@/lib/policy";
import { ApiError } from "@/lib/supabase";
import { getClient } from "@/lib/supabase";
import { createManualCandidateApplication } from "@/lib/candidates";
import { CvReadError, driveLinkProblem, readCvPdf } from "@/lib/cv-autofill";
import { useLanguage } from "./language";
import styles from "./bosch-v2-candidate-intake.module.css";

type Status = "idle" | "saving" | "success" | "error";
type Form = { fullName: string; email: string; phone: string; currentTitle: string; driveUrl: string; documentName: string; subSource: string };
type Field = keyof Form;
type FieldErrors = Partial<Record<Field, string>>;
type SourceOption = { sub_source: string; source: string; source_ownership: string };
type CvState = { kind: "idle" | "reading" | "done" | "error"; text: string };
const blank: Form = { fullName: "", email: "", phone: "", currentTitle: "", driveUrl: "", documentName: "", subSource: "" };
const FIELDS: Field[] = ["fullName", "email", "phone", "currentTitle", "subSource", "driveUrl", "documentName"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ManualCandidateForm({ job, onCreated, onSessionLost }: { job: Job; onCreated: () => Promise<void>; onSessionLost: () => void }) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const copy = en ? {
    aria: "Add candidate manually", title: "Add candidate to job", intro: "Pick the CV PDF to fill the form automatically. The PDF is read on this computer only: it is not uploaded or sent to AI. ATS saves only the Google Drive CV link.", onlyOpen: "Candidates can only be added to an open job.", success: "Candidate added to the job at the New stage.", retry: "Retry with the same request_id", name: "Full name", email: "Email", phone: "Phone number", currentTitle: "Current job title", source: "Candidate source", choose: "Choose a source", drive: "Google Drive CV link", fileName: "CV file name", duplicate: "An email address or phone number is required to prevent duplicates.", addPipeline: "Add to pipeline", retryAdd: "Retry adding candidate", saving: "Adding…", addTitle: "Add candidate to the pipeline", confirm: (title: string) => `Add this candidate to the New stage of ${title}? Their CV will be saved as a Drive link and won’t be sent to AI.`, addError: "Could not add the candidate to the job.", sourceError: "Could not load candidate sources. Reload the page or contact an Admin.",
    fixFields: (n: number) => `Check ${n} highlighted field${n > 1 ? "s" : ""} below.`,
    cvPick: "Auto-fill from CV (PDF)", cvHint: "Choose a PDF file", cvReading: "Reading the CV on this computer…",
    cvFilled: (names: string) => `Filled from the CV: ${names}. Check the name and title, then paste the Drive link and choose the source.`,
    cvNothing: "Could not find candidate details in this PDF. Please type them in.",
    cvErr: { NOT_PDF: "Only PDF files can be read.", TOO_LARGE: "The PDF is larger than 15 MB.", NO_TEXT: "This PDF is a scanned image with no text, so it can’t be read. Please type the details in.", UNREADABLE: "Could not read this PDF. Please type the details in." },
    err: { fullName: "Full name: required.", contact: "Enter an email or phone number to prevent duplicates.", email: "Email: invalid format (e.g. name@gmail.com).", phone: "Phone number: digits, +, spaces only; at least 8 digits.", subSource: "Candidate source: not chosen.", EMPTY: "Google Drive CV link: required.", NOT_URL: "Google Drive CV link: not a valid link.", NOT_DRIVE: "Google Drive CV link: must be a drive.google.com file link.", FOLDER: "Google Drive CV link: this is a FOLDER link. Open the CV file itself in Drive, click Share > Copy link (it looks like /file/d/...).", NO_FILE_ID: "Google Drive CV link: no file id found. A correct link looks like https://drive.google.com/file/d/<file id>/view", documentName: "CV file name: required.", documentUrl: "CV file name: type the file name (e.g. Nguyen_Van_A_CV.pdf), not a link." },
  } : {
    aria: "Thêm ứng viên thủ công", title: "Thêm ứng viên vào vị trí", intro: "Chọn file CV dạng PDF để tự điền form. File chỉ được đọc ngay trên máy anh/chị: không tải lên, không gửi sang AI. ATS chỉ lưu link CV trên Google Drive.", onlyOpen: "Chỉ Job đang mở tuyển mới có thể nhận ứng viên.", success: "Đã thêm ứng viên vào vị trí ở vòng Mới ứng tuyển.", retry: "Thử lại với cùng request_id", name: "Họ và tên ứng viên", email: "Email ứng viên", phone: "Số điện thoại ứng viên", currentTitle: "Chức danh hiện tại", source: "Nguồn ứng viên", choose: "Chọn nguồn", drive: "Link CV Google Drive", fileName: "Tên tệp CV", duplicate: "Cần có email hoặc số điện thoại để hạn chế hồ sơ trùng.", addPipeline: "Thêm vào pipeline", retryAdd: "Thử thêm ứng viên lại", saving: "Đang thêm…", addTitle: "Thêm ứng viên vào pipeline", confirm: (title: string) => `Thêm ứng viên vào vòng Mới ứng tuyển của vị trí ${title}? CV chỉ được lưu dưới dạng link Drive, không gửi sang AI.`, addError: "Chưa thêm được ứng viên vào vị trí.", sourceError: "Chưa tải được danh sách nguồn ứng viên. Hãy tải lại trang hoặc báo Admin.",
    fixFields: (n: number) => `Kiểm tra ${n} ô được đánh dấu đỏ bên dưới.`,
    cvPick: "Tự điền từ CV (PDF)", cvHint: "Chọn file PDF", cvReading: "Đang đọc CV trên máy…",
    cvFilled: (names: string) => `Đã tự điền từ CV: ${names}. Kiểm tra lại họ tên và chức danh, rồi dán link Drive và chọn Nguồn.`,
    cvNothing: "Không tìm thấy thông tin ứng viên trong PDF này. Vui lòng nhập tay.",
    cvErr: { NOT_PDF: "Chỉ đọc được file PDF.", TOO_LARGE: "File PDF lớn hơn 15 MB.", NO_TEXT: "PDF này là ảnh scan, không có chữ nên không đọc được. Vui lòng nhập tay.", UNREADABLE: "Không đọc được file PDF này. Vui lòng nhập tay." },
    err: { fullName: "Họ và tên ứng viên: chưa nhập.", contact: "Cần nhập Email hoặc Số điện thoại để tránh hồ sơ trùng.", email: "Email ứng viên: sai định dạng (ví dụ ten@gmail.com).", phone: "Số điện thoại: chỉ gồm số, dấu +, khoảng trắng; ít nhất 8 chữ số.", subSource: "Nguồn ứng viên: chưa chọn.", EMPTY: "Link CV Google Drive: chưa nhập.", NOT_URL: "Link CV Google Drive: không phải đường link hợp lệ.", NOT_DRIVE: "Link CV Google Drive: phải là link file trên drive.google.com.", FOLDER: "Link CV Google Drive: đây là link THƯ MỤC. Hãy mở đúng file CV trong Drive, bấm Chia sẻ > Sao chép đường liên kết (dạng /file/d/...).", NO_FILE_ID: "Link CV Google Drive: không tìm thấy mã file. Link đúng có dạng https://drive.google.com/file/d/<mã file>/view", documentName: "Tên tệp CV: chưa nhập.", documentUrl: "Tên tệp CV: hãy nhập tên file (ví dụ Nguyen_Van_A_CV.pdf), không dán link." },
  };
  const [form, setForm] = useState<Form>(blank);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [cv, setCv] = useState<CvState>({ kind: "idle", text: "" });
  const [sourceOptions, setSourceOptions] = useState<SourceOption[]>([]);
  const [sourceLoadError, setSourceLoadError] = useState("");
  const requestId = useRef<string | null>(null);
  const requestPayload = useRef<string | null>(null);
  const ticket = useRef(0);
  const cvTicket = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    let current = true;
    void getClient().from("hiring_source_catalog").select("sub_source,source,source_ownership").order("source").order("sub_source")
      .then(({ data, error: catalogError }) => {
        if (!current) return;
        if (catalogError) setSourceLoadError(copy.sourceError);
        else setSourceOptions((data || []) as SourceOption[]);
      });
    return () => { current = false; ticket.current += 1; cvTicket.current += 1; };
  }, [copy.sourceError]);
  const open = job.status === "OPEN";
  const disabledReason = open ? "" : copy.onlyOpen;
  const busy = !open || status === "saving";
  const resetRequest = () => {
    // A changed payload is a new operation; never reuse an uncertain write's ID.
    requestId.current = null;
    requestPayload.current = null;
    setStatus("idle");
    setError("");
  };
  const update = (field: Field, value: string) => {
    if (form[field] === value) return;
    resetRequest();
    setFieldErrors((current) => {
      if (!current[field] && !((field === "email" || field === "phone") && (current.email || current.phone))) return current;
      const next = { ...current };
      delete next[field];
      if (field === "email" || field === "phone") { delete next.email; delete next.phone; }
      return next;
    });
    setForm((current) => ({ ...current, [field]: value }));
  };

  function validate(values: Form): FieldErrors {
    const errors: FieldErrors = {};
    if (!values.fullName.trim()) errors.fullName = copy.err.fullName;
    const email = values.email.trim(), phone = values.phone.trim();
    if (email && !EMAIL.test(email)) errors.email = copy.err.email;
    if (phone && (!/^[0-9+().\s-]{6,40}$/.test(phone) || phone.replace(/\D/g, "").length < 8)) errors.phone = copy.err.phone;
    if (!email && !phone) { errors.email = copy.err.contact; errors.phone = copy.err.contact; }
    if (!values.subSource) errors.subSource = copy.err.subSource;
    const drive = driveLinkProblem(values.driveUrl);
    if (drive.problem) errors.driveUrl = copy.err[drive.problem];
    if (!values.documentName.trim()) errors.documentName = copy.err.documentName;
    else if (/^https?:\/\//i.test(values.documentName.trim())) errors.documentName = copy.err.documentUrl;
    return errors;
  }

  async function pickCv(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const current = ++cvTicket.current;
    setCv({ kind: "reading", text: copy.cvReading });
    try {
      const guess = await readCvPdf(file);
      if (current !== cvTicket.current) return;
      const filled: Partial<Form> = {};
      if (guess.fullName) filled.fullName = guess.fullName.slice(0, 160);
      if (guess.email) filled.email = guess.email.slice(0, 254);
      if (guess.phone) filled.phone = guess.phone.slice(0, 40);
      if (guess.currentTitle) filled.currentTitle = guess.currentTitle.slice(0, 160);
      filled.documentName = guess.documentName;
      resetRequest();
      setForm((prev) => ({ ...prev, ...filled }));
      setFieldErrors((prev) => { const next = { ...prev }; for (const key of Object.keys(filled) as Field[]) delete next[key]; if (filled.email || filled.phone) { delete next.email; delete next.phone; } return next; });
      const labels: Record<Field, string> = { fullName: copy.name, email: copy.email, phone: copy.phone, currentTitle: copy.currentTitle, documentName: copy.fileName, driveUrl: copy.drive, subSource: copy.source };
      const found = (Object.keys(filled) as Field[]).filter((key) => key !== "documentName");
      setCv({ kind: "done", text: found.length ? copy.cvFilled([...found, "documentName" as Field].map((key) => labels[key]).join(", ")) : copy.cvNothing });
    } catch (cause) {
      if (current !== cvTicket.current) return;
      const code = cause instanceof CvReadError ? cause.code : "UNREADABLE";
      setCv({ kind: "error", text: copy.cvErr[code] });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!open || status === "saving") return;
    const errors = validate(form);
    const wrong = FIELDS.filter((field) => errors[field]);
    if (wrong.length) {
      setFieldErrors(errors);
      setStatus("error");
      setError(wrong.length === 1 ? errors[wrong[0]] ?? "" : copy.fixFields(wrong.length));
      formRef.current?.querySelector<HTMLElement>(`[data-field="${wrong[0]}"]`)?.focus();
      return;
    }
    setFieldErrors({});
    const values: Form = { ...form, driveUrl: driveLinkProblem(form.driveUrl).url ?? form.driveUrl };
    const payload = JSON.stringify({ jobId: job.id, ...values });
    if (requestPayload.current !== payload) requestId.current = null;
    const retrying = requestId.current !== null;
    if (!retrying && !window.confirm(copy.confirm(job.title))) return;
    const id = requestId.current ?? crypto.randomUUID();
    requestId.current = id;
    requestPayload.current = payload;
    const currentTicket = ++ticket.current;
    setStatus("saving");
    setError("");
    try {
      await createManualCandidateApplication({ requestId: id, jobId: job.id, ...values });
      if (currentTicket !== ticket.current) return;
      requestId.current = null;
      requestPayload.current = null;
      setStatus("success");
      setForm(blank);
      setCv({ kind: "idle", text: "" });
      await onCreated();
    } catch (cause) {
      if (currentTicket !== ticket.current) return;
      const apiError = cause instanceof ApiError ? cause : undefined;
      if (apiError?.status === 401) onSessionLost();
      // Validation/permission/conflict responses are definitive failures. A corrected
      // submission needs a new ID; transport/5xx failures keep the exact retry ID.
      if (apiError?.status && [400, 403, 404, 409, 413].includes(apiError.status)) {
        requestId.current = null;
        requestPayload.current = null;
      }
      const message = cause instanceof Error ? cause.message : copy.addError;
      const field = apiError?.field as Field | undefined;
      if (field && FIELDS.includes(field)) setFieldErrors({ [field]: message });
      setStatus("error");
      setError(message);
    }
  }

  const fieldProps = (field: Field) => ({
    "data-field": field,
    "aria-invalid": fieldErrors[field] ? true : undefined,
    "aria-describedby": fieldErrors[field] ? `mcf-${field}-error` : undefined,
    style: fieldErrors[field] ? { borderColor: "#c8102e", background: "#fff7f8" } : undefined,
  });
  const fieldError = (field: Field) => fieldErrors[field] && <span id={`mcf-${field}-error`} style={{ color: "#922139", fontWeight: 600 }}>{fieldErrors[field]}</span>;

  return <section className={styles.root} aria-label={copy.aria}>
    <div className={styles.header}><div><h3>{copy.title}</h3><p>{copy.intro}</p></div></div>
    {!open && <p className={`${styles.notice} ${styles.disabled}`} role="status">{disabledReason}</p>}
    {status === "success" && <p className={`${styles.notice} ${styles.success}`} role="status">{copy.success}</p>}
    {status === "error" && <div className={`${styles.notice} ${styles.error}`} role="alert">{error}{requestId.current && <button className={styles.retry} type="button" onClick={() => formRef.current?.requestSubmit()}>{copy.retry}</button>}</div>}
    <form ref={formRef} className={styles.form} onSubmit={submit} noValidate>
      <label className={styles.wide}>{copy.cvPick}<input aria-label={copy.cvPick} type="file" accept="application/pdf,.pdf" onChange={(event) => void pickCv(event)} disabled={busy || cv.kind === "reading"} title={copy.cvHint} />
        {cv.text && <span role="status" style={{ fontWeight: 600, color: cv.kind === "error" ? "#922139" : cv.kind === "done" ? "#206a36" : "#526277" }}>{cv.text}</span>}</label>
      <label>{copy.name} *<input aria-label={copy.name} value={form.fullName} onChange={(event) => update("fullName", event.target.value)} maxLength={160} disabled={busy} {...fieldProps("fullName")} />{fieldError("fullName")}</label>
      <label>{copy.email}<input aria-label={copy.email} type="email" value={form.email} onChange={(event) => update("email", event.target.value)} maxLength={254} disabled={busy} {...fieldProps("email")} />{fieldError("email")}</label>
      <label>{copy.phone}<input aria-label={copy.phone} value={form.phone} onChange={(event) => update("phone", event.target.value)} maxLength={40} disabled={busy} {...fieldProps("phone")} />{fieldError("phone")}</label>
      <label>{copy.currentTitle}<input aria-label={copy.currentTitle} value={form.currentTitle} onChange={(event) => update("currentTitle", event.target.value)} maxLength={160} disabled={busy} {...fieldProps("currentTitle")} />{fieldError("currentTitle")}</label>
      <label>{copy.source} *<select aria-label={copy.source} value={form.subSource} onChange={(event) => update("subSource", event.target.value)} disabled={busy || !!sourceLoadError} {...fieldProps("subSource")}><option value="">{copy.choose}</option>{sourceOptions.map((source) => <option key={source.sub_source} value={source.sub_source}>{source.sub_source} · {source.source} · {source.source_ownership}</option>)}</select>{fieldError("subSource")}</label>
      {sourceLoadError && <p className={`${styles.notice} ${styles.error}`} role="alert">{sourceLoadError}</p>}
      <label>{copy.drive} *<input aria-label={copy.drive} type="url" value={form.driveUrl} onChange={(event) => update("driveUrl", event.target.value)} placeholder="https://drive.google.com/file/d/..." disabled={busy} {...fieldProps("driveUrl")} />{fieldError("driveUrl")}</label>
      <label>{copy.fileName} *<input aria-label={copy.fileName} value={form.documentName} onChange={(event) => update("documentName", event.target.value)} maxLength={255} placeholder="Nguyen_Van_A_CV.pdf" disabled={busy} {...fieldProps("documentName")} />{fieldError("documentName")}</label>
      <div className={styles.actions}><p>{copy.duplicate}</p><button className={styles.submit} type="submit" disabled={busy} title={disabledReason || copy.addTitle}>{status === "saving" ? copy.saving : requestId.current ? copy.retryAdd : copy.addPipeline}</button></div>
    </form>
  </section>;
}
