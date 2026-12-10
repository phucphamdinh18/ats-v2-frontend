"use client";

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import type { Job } from "@/lib/policy";
import { ApiError } from "@/lib/supabase";
import { getClient } from "@/lib/supabase";
import { createManualCandidateApplication } from "@/lib/candidates";
import { CvReadError, driveLinkProblem, readCvPdf } from "@/lib/cv-autofill";
import { autoAssessCandidate, type AutoAssessResult } from "@/lib/auto-assess";
import { candidateErrors, validateCandidate } from "@/lib/candidate-form-rules";
import BulkCandidateReview from "./bulk-candidate-review";
import { useLanguage } from "./language";
import styles from "./bosch-v2-candidate-intake.module.css";

type Status = "idle" | "saving" | "success" | "error";
type Form = { fullName: string; email: string; phone: string; currentTitle: string; driveUrl: string; documentName: string; subSource: string };
type Field = keyof Form;
type FieldErrors = Partial<Record<Field, string>>;
type SourceOption = { sub_source: string; source: string; source_ownership: string };
type CvState = { kind: "idle" | "reading" | "done" | "error"; text: string };
const blank: Form = { fullName: "", email: "", phone: "", currentTitle: "", driveUrl: "", documentName: "", subSource: "" };
const MAX_BATCH = 20;
const FIELDS: Field[] = ["fullName", "email", "phone", "currentTitle", "subSource", "driveUrl", "documentName"];

export default function ManualCandidateForm({ job, onCreated, onSessionLost }: { job: Job; onCreated: () => Promise<void>; onSessionLost: () => void }) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const copy = en ? {
    aria: "Add candidate manually", title: "Add candidate to job", intro: "Pick the CV PDF to fill the form automatically. The PDF is read on this computer and is not uploaded. After the candidate is added, ATS sends the CV text without name, email, phone, links or address to AI to assess fit with the JD and complete the profile (company, years of experience, seniority…). ATS stores only the Drive CV link and the result.", onlyOpen: "Candidates can only be added to an open job.", success: "Candidate added to the job at the New stage.", assess: { running: "AI is assessing the CV and completing the profile…", done: "AI assessed the CV and completed the profile. Open the candidate to see the result.", skipped: "", no_jd: "AI not run: the Job has no JD yet.", quota: "AI not run: free AI quota is used up today.", error: "AI could not assess this CV. Run it from the candidate snapshot." } as Record<AutoAssessResult | "running", string>, retry: "Retry with the same request_id", name: "Full name", email: "Email", phone: "Phone number", currentTitle: "Current job title", source: "Candidate source", choose: "Choose a source", drive: "Google Drive CV link", fileName: "CV file name", duplicate: "An email address or phone number is required to prevent duplicates.", addPipeline: "Add to pipeline", retryAdd: "Retry adding candidate", saving: "Adding…", addTitle: "Add candidate to the pipeline", confirm: (title: string) => `Add this candidate to the New stage of ${title}? The CV is saved as a Drive link; AI then assesses the CV with personal details removed.`, addError: "Could not add the candidate to the job.", sourceError: "Could not load candidate sources. Reload the page or contact an Admin.",
    fixFields: (n: number) => `Check ${n} highlighted field${n > 1 ? "s" : ""} below.`,
    cvPick: "Auto-fill from CV (PDF, choose one or several)", cvHint: "Choose one or several PDF files (max 20)", cvReading: "Reading the CV on this computer…",
    cvFilled: (names: string) => `Filled from the CV: ${names}. Check the name and title, then paste the Drive link and choose the source.`,
    cvNothing: "Could not find candidate details in this PDF. Please type them in.",
    cvErr: { NOT_PDF: "Only PDF files can be read.", TOO_LARGE: "The PDF is larger than 15 MB.", NO_TEXT: "This PDF is a scanned image with no text, so it can’t be read. Please type the details in.", UNREADABLE: "Could not read this PDF. Please type the details in." },
  } : {
    aria: "Thêm ứng viên thủ công", title: "Thêm ứng viên vào vị trí", intro: "Chọn file CV dạng PDF để tự điền form. File được đọc ngay trên máy anh/chị, không tải lên. Sau khi thêm, ATS gửi nội dung CV đã xoá họ tên, email, SĐT, link, địa chỉ cho AI để đánh giá độ phù hợp với JD và điền thêm hồ sơ (công ty, số năm kinh nghiệm, cấp bậc…). ATS chỉ lưu link CV và kết quả.", onlyOpen: "Chỉ Job đang mở tuyển mới có thể nhận ứng viên.", success: "Đã thêm ứng viên vào vị trí ở vòng Mới ứng tuyển.", assess: { running: "AI đang đánh giá CV và điền thêm hồ sơ…", done: "AI đã đánh giá CV và điền thêm hồ sơ. Mở ứng viên để xem kết quả.", skipped: "", no_jd: "Chưa chạy AI: Job chưa có JD.", quota: "Chưa chạy AI: hết lượt AI miễn phí hôm nay.", error: "AI chưa đánh giá được CV này. Hãy chạy lại trong hồ sơ ứng viên." } as Record<AutoAssessResult | "running", string>, retry: "Thử lại với cùng request_id", name: "Họ và tên ứng viên", email: "Email ứng viên", phone: "Số điện thoại ứng viên", currentTitle: "Chức danh hiện tại", source: "Nguồn ứng viên", choose: "Chọn nguồn", drive: "Link CV Google Drive", fileName: "Tên tệp CV", duplicate: "Cần có email hoặc số điện thoại để hạn chế hồ sơ trùng.", addPipeline: "Thêm vào pipeline", retryAdd: "Thử thêm ứng viên lại", saving: "Đang thêm…", addTitle: "Thêm ứng viên vào pipeline", confirm: (title: string) => `Thêm ứng viên vào vòng Mới ứng tuyển của vị trí ${title}? CV được lưu dưới dạng link Drive; sau đó AI đánh giá CV (đã xoá thông tin cá nhân).`, addError: "Chưa thêm được ứng viên vào vị trí.", sourceError: "Chưa tải được danh sách nguồn ứng viên. Hãy tải lại trang hoặc báo Admin.",
    fixFields: (n: number) => `Kiểm tra ${n} ô được đánh dấu đỏ bên dưới.`,
    cvPick: "Tự điền từ CV (PDF, chọn 1 hoặc nhiều file)", cvHint: "Chọn 1 hoặc nhiều file PDF (tối đa 20)", cvReading: "Đang đọc CV trên máy…",
    cvFilled: (names: string) => `Đã tự điền từ CV: ${names}. Kiểm tra lại họ tên và chức danh, rồi dán link Drive và chọn Nguồn.`,
    cvNothing: "Không tìm thấy thông tin ứng viên trong PDF này. Vui lòng nhập tay.",
    cvErr: { NOT_PDF: "Chỉ đọc được file PDF.", TOO_LARGE: "File PDF lớn hơn 15 MB.", NO_TEXT: "PDF này là ảnh scan, không có chữ nên không đọc được. Vui lòng nhập tay.", UNREADABLE: "Không đọc được file PDF này. Vui lòng nhập tay." },
  };
  const err = en ? candidateErrors.en : candidateErrors.vi;
  const [form, setForm] = useState<Form>(blank);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [cv, setCv] = useState<CvState>({ kind: "idle", text: "" });
  const [assess, setAssess] = useState<AutoAssessResult | "running" | "">("");
  const cvText = useRef<string | undefined>(undefined);
  const [batch, setBatch] = useState<File[]>([]);
  const [batchKey, setBatchKey] = useState(0);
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

  const validate = (values: Form): FieldErrors => validateCandidate(values, err);

  async function pickCv(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!picked.length) return;
    if (picked.length > 1) { cvTicket.current += 1; setCv({ kind: "idle", text: "" }); setStatus("idle"); setBatch(picked.slice(0, MAX_BATCH)); setBatchKey((value) => value + 1); return; }
    const file = picked[0];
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
      cvText.current = guess.cvText;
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
      const result = await createManualCandidateApplication({ requestId: id, jobId: job.id, ...values });
      if (currentTicket !== ticket.current) return;
      const text = cvText.current;
      cvText.current = undefined;
      if (result?.application_id && text) {
        setAssess("running");
        void autoAssessCandidate(result.application_id, text, values.fullName, en ? "en" : "vi").then((outcome) => {
          if (currentTicket !== ticket.current) return;
          setAssess(outcome);
          if (outcome === "done") void onCreated();
        });
      } else setAssess("");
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
    {status === "success" && <p className={`${styles.notice} ${styles.success}`} role="status">{copy.success}{assess && copy.assess[assess] ? ` ${copy.assess[assess]}` : ""}</p>}
    {status === "error" && <div className={`${styles.notice} ${styles.error}`} role="alert">{error}{requestId.current && <button className={styles.retry} type="button" onClick={() => formRef.current?.requestSubmit()}>{copy.retry}</button>}</div>}
    {batch.length > 0 && <BulkCandidateReview key={batchKey} job={job} files={batch} en={en} sourceOptions={sourceOptions} defaultSource={form.subSource} onClose={() => setBatch([])} onCreated={onCreated} onSessionLost={onSessionLost} />}
    <form ref={formRef} className={styles.form} onSubmit={submit} noValidate hidden={batch.length > 0}>
      <label className={styles.wide}>{copy.cvPick}<input aria-label={copy.cvPick} type="file" multiple accept="application/pdf,.pdf" onChange={(event) => void pickCv(event)} disabled={busy || cv.kind === "reading"} title={copy.cvHint} />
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
