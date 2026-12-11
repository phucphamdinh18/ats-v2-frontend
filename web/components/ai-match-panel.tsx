"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, ElementType } from "react";
import { ApiError } from "@/lib/supabase";
import { evaluateAiMatch, getAiMatch, importSrJd, localizeAiMatch, readDriveCv, saveJobJd, translateAiMatch, type AiMatchDetails, type AiMatchDetailsV3, type AiMatchView } from "@/lib/ai-match";
import { CvReadError, extractPdfLines } from "@/lib/cv-autofill";
import { redactCvText } from "@/lib/cv-redact";
import detailsStyles from "./application-details.module.css";
import AiConnectionCheck from "./ai-connection-check";
import AiMatchDetailsView, { AiMatchDetailsV3View, AiRecommendation, levelLook } from "./ai-match-details";

type Props = { applicationId: string; candidateName: string; jobTitle: string; en: boolean; heading: ElementType; onSessionLost: () => void; onScored?: (applicationId: string, score: number) => void };
type Pending = { text: string; fileName: string };

const verdictTone = { STRONG: "#1d7a3a", GOOD: "#2f6db3", PARTIAL: "#a36500", WEAK: "#b3261e" } as const;

export default function AiMatchPanel({ applicationId, candidateName, jobTitle, en, heading: Heading, onSessionLost, onScored }: Props) {
  const t = (vi: string, eng: string) => (en ? eng : vi);
  const [view, setView] = useState<AiMatchView | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<"" | "reading" | "evaluating" | "saving-jd" | "importing" | "drive-cv">("");
  const [error, setError] = useState("");
  // Short, friendly hint when a stored link (SR / Drive CV) can't be read: no technical detail, just what to do instead.
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [editingJd, setEditingJd] = useState(false);
  const [jdDraft, setJdDraft] = useState("");
  const [imported, setImported] = useState(false);
  const autoImport = useRef("");
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState("");
  const autoTranslate = useRef("");
  const ticket = useRef(0);

  const handle = useCallback((cause: unknown) => {
    if (cause instanceof ApiError && cause.status === 401) onSessionLost();
    setError(cause instanceof Error ? cause.message : t("Có lỗi xảy ra.", "Something went wrong."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSessionLost, en]);

  useEffect(() => {
    const current = ++ticket.current;
    setView(null); setLoadError(""); setError(""); setNotice(""); setPending(null); setEditingJd(false);
    getAiMatch(applicationId).then((result) => { if (current === ticket.current) setView(result); })
      .catch((cause) => { if (current !== ticket.current) return; if (cause instanceof ApiError && cause.status === 401) onSessionLost(); setLoadError(cause instanceof Error ? cause.message : ""); });
    return () => { ticket.current += 1; };
  }, [applicationId, onSessionLost]);

  async function importJd() {
    const current = ticket.current;
    setBusy("importing"); setError(""); setNotice(""); setImported(false);
    try {
      const result = await importSrJd(applicationId);
      if (current !== ticket.current) return;
      setView(result); setEditingJd(false); setImported(true);
    } catch (cause) {
      if (current !== ticket.current) return;
      if (cause instanceof ApiError && cause.field === "jd") setNotice(t("Chưa lấy được JD từ SR link. Bạn dán nội dung JD hoặc chọn file JD (PDF) nhé.", "Couldn't read the JD from the SR link. Paste the JD text or choose the JD PDF."));
      else handle(cause);
    } finally { if (current === ticket.current) setBusy(""); }
  }

  // The Job's SR / JD link already holds the JD: fetch it once automatically instead of asking to paste.
  useEffect(() => {
    const c = view?.context;
    if (!c || !c.can_run || c.has_jd || !c.has_sr_link || autoImport.current === c.job_id) return;
    autoImport.current = c.job_id;
    void importJd();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  async function readPdf(file: File, maxPages: number) {
    try { return (await extractPdfLines(file, maxPages)).join("\n"); }
    catch (cause) {
      const code = cause instanceof CvReadError ? cause.code : "UNREADABLE";
      throw new Error({
        NOT_PDF: t("Chỉ đọc được file PDF.", "Only PDF files can be read."),
        TOO_LARGE: t("File PDF lớn hơn 15 MB.", "The PDF is larger than 15 MB."),
        NO_TEXT: t("PDF là ảnh scan, không có chữ nên không đọc được.", "This PDF is a scanned image with no text."),
        UNREADABLE: t("Không đọc được file PDF này.", "Could not read this PDF."),
      }[code]);
    }
  }

  async function pickCv(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy("reading"); setError(""); setNotice(""); setPending(null);
    try {
      const text = redactCvText(await readPdf(file, 6), [candidateName]);
      if (text.length < 200) throw new Error(t("CV quá ngắn hoặc không đọc được chữ.", "The CV is too short or has no readable text."));
      setPending({ text, fileName: file.name }); setShowPreview(false);
    } catch (cause) { handle(cause); } finally { setBusy(""); }
  }

  // CV from the link already stored in ATS: the server reads it (service account) and returns it already redacted.
  async function useDriveCv() {
    const current = ticket.current;
    setBusy("drive-cv"); setError(""); setNotice(""); setPending(null);
    try {
      const got = await readDriveCv(applicationId);
      if (current !== ticket.current) return;
      setPending({ text: redactCvText(got.cv_text, [candidateName]), fileName: got.file_name || "CV" }); setShowPreview(false);
    } catch (cause) {
      if (current !== ticket.current) return;
      if (cause instanceof ApiError && cause.field === "cv") setNotice(t("Chưa đọc được CV đã lưu trong ATS. Bạn chọn file CV (PDF) trên máy nhé.", "Couldn't read the CV stored in ATS. Choose the CV PDF from this computer instead."));
      else handle(cause);
    } finally { if (current === ticket.current) setBusy(""); }
  }

  async function evaluate(force = false) {
    if (!pending) return;
    const current = ticket.current;
    setBusy("evaluating"); setError(""); setNotice("");
    try {
      const result = await evaluateAiMatch(applicationId, pending.text, en ? "en" : "vi", force);
      if (current !== ticket.current) return;
      setView(result); setPending(null);
      if (result.match) onScored?.(applicationId, result.match.score);
    } catch (cause) { if (current === ticket.current) handle(cause); } finally { if (current === ticket.current) setBusy(""); }
  }

  async function pickJdPdf(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy("reading"); setError(""); setNotice("");
    try { setJdDraft((await readPdf(file, 8)).slice(0, 20000)); } catch (cause) { handle(cause); } finally { setBusy(""); }
  }

  async function saveJd() {
    const current = ticket.current;
    setBusy("saving-jd"); setError(""); setNotice("");
    try {
      const result = await saveJobJd(applicationId, jdDraft);
      if (current !== ticket.current) return;
      setView(result); setEditingJd(false);
    } catch (cause) { if (current === ticket.current) handle(cause); } finally { if (current === ticket.current) setBusy(""); }
  }

  const lang = en ? "en" : "vi";
  const localized = view?.match ? localizeAiMatch(view.match, lang) : null;
  const match = localized?.match ?? null;
  const needsTranslation = !!localized?.needsTranslation;
  // Peter 2026-12-10: the AI result follows the ATS language. Translated once, then saved.
  async function translate() {
    const current = ticket.current;
    setTranslating(true); setTranslateError("");
    try {
      const result = await translateAiMatch(applicationId, lang);
      if (current === ticket.current) setView(result);
    } catch (cause) {
      if (current !== ticket.current) return;
      if (cause instanceof ApiError && cause.status === 401) onSessionLost();
      setTranslateError(cause instanceof Error ? cause.message : "");
    } finally { if (current === ticket.current) setTranslating(false); }
  }
  const translateKey = needsTranslation && view?.match ? `${applicationId}:${lang}:${view.match.created_at}` : "";
  useEffect(() => {
    if (!translateKey || autoTranslate.current === translateKey) return;
    autoTranslate.current = translateKey;
    void translate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [translateKey]);

  const ctx = view?.context;
  const verdictLabel = (v: string) => ({ STRONG: t("Rất phù hợp", "Strong match"), GOOD: t("Phù hợp", "Good match"), PARTIAL: t("Phù hợp một phần", "Partial match"), WEAK: t("Ít phù hợp", "Weak match") } as Record<string, string>)[v] ?? v;
  const v3 = match?.details?.version === 3 ? match.details as AiMatchDetailsV3 : null;
  const tone = v3 ? levelLook[v3.level].color : match ? verdictTone[match.verdict] : "#5b6b80";
  const jdChanged = !!(match && ctx && match.jd_hash !== ctx.jd_hash);
  const box = { border: "1px solid #d7dee8", borderRadius: 7, padding: 12, margin: "12px 0", background: "#fff" } as const;
  const button = { border: "1px solid #c8102e", background: "#c8102e", color: "#fff", borderRadius: 5, padding: "7px 12px", fontWeight: 700, cursor: "pointer" } as const;
  const linkButton = { border: 0, background: "transparent", color: "#064b99", textDecoration: "underline", fontWeight: 700, cursor: "pointer", padding: 0 } as const;
  const showJdEditor = ctx?.can_run && (editingJd || !ctx.has_jd);

  return <section className={detailsStyles.match} aria-label={t("Phân tích độ phù hợp bằng AI", "AI Match Insights")}>
    <Heading>{t("Phân tích độ phù hợp bằng AI", "AI Match Insights")}</Heading>
    <p>{t(`Độ phù hợp với ${jobTitle}`, `Candidate fit for ${jobTitle}`)}</p>

    {!view && !loadError && <p aria-busy="true">{t("Đang tải…", "Loading…")}</p>}
    {loadError && <p role="alert" style={{ color: "#922139" }}>{loadError}</p>}

    {match && <div style={box} aria-label={t("Kết quả đánh giá AI", "AI assessment result")}>
      {needsTranslation && <p role="status" style={{ margin: "0 0 10px", fontSize: 13, color: translateError ? "#922139" : "#526277" }}>
        {translating ? t("Đang dịch kết quả sang tiếng Việt…", "Translating the result into English…")
          : translateError ? <>{translateError} <button type="button" style={linkButton} onClick={() => void translate()}>{t("Thử dịch lại", "Try again")}</button></>
          : t("Kết quả đang ở ngôn ngữ gốc.", "This result is in its original language.")}
      </p>}
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div aria-label={t(`Độ phù hợp ${match.score}%`, `Match ${match.score}%`)} style={{ width: 64, height: 64, borderRadius: "50%", border: `5px solid ${tone}`, display: "grid", placeItems: "center", fontWeight: 800, fontSize: 18, color: tone, flex: "0 0 auto" }}>{match.score}%</div>
        <div><strong style={{ color: tone }}>{v3 ? (en ? levelLook[v3.level].en : levelLook[v3.level].vi) : verdictLabel(match.verdict)}</strong><p style={{ margin: "4px 0 0" }}>{match.summary}</p></div>
      </div>
      {v3 && <AiMatchDetailsV3View details={v3} en={en} candidateName={candidateName} />}
      {match.details && !v3 && <AiRecommendation details={match.details as AiMatchDetails} en={en} />}
      {match.details && !v3 && <AiMatchDetailsView details={match.details as AiMatchDetails} en={en} />}
      {!v3 && match.strengths.length > 0 && <><h4 style={{ margin: "14px 0 6px", fontSize: 14 }}>{t("Điểm mạnh", "Strengths")}</h4><ul style={{ margin: 0, paddingLeft: 18 }}>{match.strengths.map((item) => <li key={item}>{item}</li>)}</ul></>}
      {!v3 && match.gaps.length > 0 && <><h4 style={{ margin: "14px 0 6px", fontSize: 14 }}>{t("Còn thiếu so với JD", "Gaps against the JD")}</h4><ul style={{ margin: 0, paddingLeft: 18 }}>{match.gaps.map((item) => <li key={item}>{item}</li>)}</ul></>}
      <p style={{ margin: "10px 0 0", fontSize: 12, color: "#5b6b80" }}>{t("Đánh giá bởi", "Assessed by")} {match.provider} · {match.model} · {new Date(match.created_at).toLocaleString(en ? "en-GB" : "vi-VN")} · {match.created_by}. {t("AI chỉ để tham khảo, TA quyết định.", "AI is a guide only; the TA decides.")}</p>
      {!match.details && ctx?.can_run && <p style={{ margin: "8px 0 0", color: "#526277" }}>{t("Bản đánh giá này là dạng ngắn. Đánh giá lại để có phần chấm theo tiêu chí, đối chiếu từng yêu cầu JD và câu hỏi phỏng vấn.", "This is a short assessment. Re-assess to get criterion scores, a JD requirement check and interview questions.")}</p>}
      {jdChanged && <p style={{ margin: "8px 0 0", color: "#a36500", fontWeight: 600 }}>{t("JD đã thay đổi sau lần đánh giá này. Nên đánh giá lại.", "The JD changed after this assessment. Re-run it.")}</p>}
    </div>}

    {view && !match && !ctx?.can_run && <div className={detailsStyles.matchEmpty}><span aria-hidden="true">—</span><p>{t("Hồ sơ này chưa có đánh giá AI.", "No AI assessment is available for this application.")}</p></div>}

    {ctx?.can_run && <div style={box}>
      {ctx.providers_ready === 0 && <p style={{ margin: "0 0 8px", color: "#a36500", fontWeight: 600 }}>{t("Chưa cấu hình API key AI miễn phí trên Supabase. Admin cần thêm GROQ_API_KEY (và tuỳ chọn GEMINI_API_KEY, OPENROUTER_API_KEY).", "No free AI API key is configured on Supabase yet. An Admin needs to add GROQ_API_KEY (optionally GEMINI_API_KEY, OPENROUTER_API_KEY).")}</p>}

      {showJdEditor ? <div>
        <strong>{ctx.has_jd ? t("Sửa JD của Job", "Edit the Job description") : t("Bước 1: Thêm JD cho Job (chỉ làm 1 lần cho mỗi Job)", "Step 1: add the Job description (once per Job)")}</strong>
        <p style={{ margin: "4px 0 8px", color: "#526277" }}>{ctx.has_sr_link ? t("ATS lấy JD từ SR link của Job. Nếu không lấy được, dán nội dung JD hoặc chọn file JD dạng PDF.", "ATS reads the JD from the Job's SR link. If that fails, paste the JD text or choose the JD as a PDF.") : t("Dán nội dung JD hoặc chọn file JD dạng PDF.", "Paste the JD text or choose the JD as a PDF.")}</p>
        {ctx.has_sr_link && <p style={{ margin: "0 0 8px" }}><button type="button" style={button} onClick={() => void importJd()} disabled={!!busy}>{busy === "importing" ? t("Đang lấy JD từ SR link…", "Reading the JD from the SR link…") : t("Lấy JD từ SR link", "Get the JD from the SR link")}</button></p>}
        <input type="file" accept="application/pdf,.pdf" aria-label={t("Chọn file JD (PDF)", "Choose JD PDF")} onChange={(event) => void pickJdPdf(event)} disabled={!!busy} />
        <textarea aria-label={t("Nội dung JD", "JD text")} value={jdDraft} onChange={(event) => setJdDraft(event.target.value)} rows={8} maxLength={20000} style={{ width: "100%", marginTop: 8, borderRadius: 5, border: "1px solid #bfccd9", padding: 8, font: "inherit" }} disabled={!!busy} />
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 8 }}>
          <button type="button" style={button} onClick={() => void saveJd()} disabled={!!busy || jdDraft.trim().length < 80}>{busy === "saving-jd" ? t("Đang lưu…", "Saving…") : t("Lưu JD", "Save JD")}</button>
          {ctx.has_jd && <button type="button" style={linkButton} onClick={() => setEditingJd(false)} disabled={!!busy}>{t("Huỷ", "Cancel")}</button>}
          {jdDraft.trim().length > 0 && jdDraft.trim().length < 80 && <span style={{ color: "#922139" }}>{t("JD cần ít nhất 80 ký tự.", "The JD needs at least 80 characters.")}</span>}
        </div>
      </div> : <div>
        {imported && <p role="status" style={{ margin: "0 0 8px", color: "#206a36", fontWeight: 600 }}>{t("Đã lấy JD từ SR link của Job.", "The JD was read from the Job's SR link.")}</p>}
        <strong>{match ? t("Đánh giá lại", "Re-assess") : t("Đánh giá CV bằng AI", "Assess the CV with AI")}</strong>
        {ctx.has_drive_cv && <p style={{ margin: "4px 0 8px" }}><button type="button" style={button} onClick={() => void useDriveCv()} disabled={!!busy}>{busy === "drive-cv" ? t("Đang đọc CV đã lưu…", "Reading the stored CV…") : t("Dùng CV đã lưu trong ATS", "Use the CV stored in ATS")}</button></p>}
        <p style={{ margin: "4px 0 8px", color: "#526277" }}>{ctx.has_drive_cv ? t("Hoặc chọn file CV (PDF) trên máy. ", "Or choose a CV file (PDF) from this computer. ") : t("Chọn file CV (PDF) của ứng viên. ", "Choose the candidate's CV (PDF). ")}{t("Trước khi gửi, ATS xoá họ tên, email, SĐT, link, địa chỉ, ngày sinh… và cho bạn xem lại nội dung. ATS không lưu nội dung CV, chỉ lưu kết quả.", "Before sending, ATS removes name, email, phone, links, address, date of birth… and lets you review the text. ATS does not store the CV text, only the result.")}</p>
        <input type="file" accept="application/pdf,.pdf" aria-label={t("Chọn CV để đánh giá (PDF)", "Choose CV to assess (PDF)")} onChange={(event) => void pickCv(event)} disabled={!!busy} />
        {pending && <div style={{ marginTop: 10 }}>
          <p style={{ margin: 0 }}>{t(`Đã đọc ${pending.fileName} và xoá thông tin cá nhân.`, `Read ${pending.fileName} and removed personal details.`)} <button type="button" style={linkButton} onClick={() => setShowPreview((v) => !v)}>{showPreview ? t("Ẩn nội dung sẽ gửi", "Hide what will be sent") : t("Xem nội dung sẽ gửi", "See what will be sent")}</button></p>
          {showPreview && <pre aria-label={t("Nội dung sẽ gửi cho AI", "Text that will be sent to AI")} style={{ whiteSpace: "pre-wrap", maxHeight: 220, overflow: "auto", background: "#f6f8fb", border: "1px solid #e1e7ef", borderRadius: 5, padding: 8, fontSize: 12 }}>{pending.text}</pre>}
          <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 8 }}>
            <button type="button" style={button} onClick={() => void evaluate(!!match)} disabled={!!busy || ctx.providers_ready === 0}>{busy === "evaluating" ? t("AI đang đánh giá…", "AI is assessing…") : t("Gửi đánh giá", "Run assessment")}</button>
            <button type="button" style={linkButton} onClick={() => setPending(null)} disabled={!!busy}>{t("Huỷ", "Cancel")}</button>
          </div>
        </div>}
        <p style={{ margin: "10px 0 0" }}><button type="button" style={linkButton} onClick={() => { setJdDraft(ctx.jd_text); setEditingJd(true); }} disabled={!!busy}>{t("Xem / sửa JD của Job", "View / edit the Job description")}</button></p>
      </div>}
      {busy === "reading" && <p role="status" style={{ margin: "8px 0 0" }}>{t("Đang đọc PDF trên máy…", "Reading the PDF on this computer…")}</p>}
      {notice && <p role="status" style={{ margin: "8px 0 0", color: "#526277" }}>{notice}</p>}
      {error && <p role="alert" style={{ margin: "8px 0 0", color: "#922139", fontWeight: 600 }}>{error}</p>}
    </div>}
    {ctx?.can_run && <AiConnectionCheck en={en} />}
  </section>;
}
