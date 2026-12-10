"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, BriefcaseBusiness, Building2, FileText, Mail, MapPin, Phone, Sparkles, TrendingUp, UserRound } from "lucide-react";
import { fillProfileFromCv } from "@/lib/ai-match";
import { candidateProfile, type CandidateProfile } from "@/lib/candidates";
import { driveLink } from "@/lib/policy";
import { ApiError } from "@/lib/supabase";
import styles from "./bosch-v2-pipeline.module.css";
import details from "./application-details.module.css";

function drivePreviewUrl(link: string | null) {
  if (!link) return null;
  const url = new URL(link);
  const fileId = /^\/file\/d\/([\w-]+)(?:\/|$)/.exec(url.pathname)?.[1] ??
    (url.pathname === "/open" ? url.searchParams.get("id") : null);
  if (!fileId || !/^[\w-]+$/.test(fileId)) return null;
  const preview = new URL(`https://drive.google.com/file/d/${fileId}/preview`);
  const resourceKey = url.searchParams.get("resourcekey");
  if (resourceKey) preview.searchParams.set("resourcekey", resourceKey);
  return preview.href;
}

export default function PipelineCandidateProfile({ candidateId, jobId, en, onSessionLost, fullPage = false, applicationId, canFillWithAi = false, onExperience }: {
  /** Reports the loaded years of experience so the pipeline column stays in sync. */
  onExperience?: (years: number | null) => void;
  candidateId: string;
  /** With canFillWithAi (Admin / TA of the Job): button that fills the profile from the stored CV with AI. */
  applicationId?: string;
  canFillWithAi?: boolean;
  jobId: string;
  en: boolean;
  onSessionLost: () => void;
  fullPage?: boolean;
}) {
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [selectedPreview, setSelectedPreview] = useState<string>();
  const [fill, setFill] = useState<{ busy: boolean; text: string; ok: boolean }>({ busy: false, text: "", ok: true });
  async function fillWithAi() {
    if (!applicationId || fill.busy) return;
    if (!window.confirm(en
      ? "AI reads the CV stored in ATS (name, email, phone removed) and overwrites current role, company, experience, seniority and location. Continue?"
      : "AI đọc CV đã lưu trong ATS (đã xoá họ tên, email, SĐT) và ghi đè Vị trí hiện tại, Công ty, Kinh nghiệm, Cấp bậc, Địa điểm. Tiếp tục?")) return;
    setFill({ busy: true, text: en ? "AI is reading the CV…" : "AI đang đọc CV…", ok: true });
    try {
      const { filled } = await fillProfileFromCv(applicationId, undefined, true);
      setFill({ busy: false, ok: true, text: filled.length ? (en ? "Profile filled from the CV." : "Đã điền hồ sơ từ CV.") : (en ? "The CV has no new profile details." : "CV không có thêm thông tin hồ sơ.") });
      setAttempt((value) => value + 1);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onSessionLost();
      setFill({ busy: false, ok: false, text: cause instanceof Error ? cause.message : (en ? "Could not fill the profile." : "Chưa điền được hồ sơ.") });
    }
  }
  useEffect(() => {
    let active = true;
    void candidateProfile(candidateId, jobId).then((result) => {
      if (!active) return;
      if (result.candidate.id !== candidateId) throw new Error(en ? "Could not load the right candidate." : "Chưa tải được hồ sơ ứng viên đã chọn.");
      setProfile(result);
      onExperience?.(result.candidate.total_experience_years ?? null);
    }).catch((cause: unknown) => {
      if (!active) return;
      setProfile(null);
      if (cause instanceof ApiError && cause.status === 401) onSessionLost();
      setError(cause instanceof Error ? cause.message : en ? "Could not load the candidate profile." : "Chưa tải được hồ sơ ứng viên.");
    });
    return () => { active = false; };
  }, [candidateId, jobId, en, onSessionLost, attempt]);

  const candidate = profile?.candidate;
  const info = error ? <div className={`${styles.notice} ${styles.error}`} role="alert">
      {error}<button type="button" className={styles.retry} onClick={() => { setError(""); setAttempt(attempt + 1); }}>{en ? "Try again" : "Thử lại"}</button>
    </div> : !candidate ? <p role="status">{en ? "Loading candidate profile…" : "Đang tải hồ sơ ứng viên…"}</p> : null;

  const facts = [
    { icon: Mail, label: "Email", value: candidate?.email },
    { icon: Phone, label: en ? "Phone" : "Số điện thoại", value: candidate?.phone },
    { icon: MapPin, label: en ? "Location" : "Địa điểm", value: candidate?.location },
    { icon: BriefcaseBusiness, label: en ? "Current role" : "Vị trí hiện tại", value: candidate?.current_title || candidate?.primary_role },
    { icon: Building2, label: en ? "Current company" : "Công ty hiện tại", value: candidate?.current_company },
    { icon: TrendingUp, label: en ? "Seniority" : "Cấp bậc", value: candidate?.seniority },
    { icon: UserRound, label: en ? "Experience" : "Kinh nghiệm", value: candidate?.total_experience_years == null ? null : `${candidate.total_experience_years} ${en ? "yrs" : "năm"}` },
  ];

  if (info) return info;
  const documents = (profile?.documents ?? []).map((document) => {
    const url = driveLink(document.drive_url);
    return { document, url, preview: drivePreviewUrl(url) };
  });
  const activePreview = documents.find(({ preview }) => preview && preview === selectedPreview)
    ?? documents.find(({ preview }) => preview);
  return <div className={fullPage ? details.profileLayout : undefined}>
    <div>
    <section className={styles.profileCard}>
      <h3>{en ? "Candidate information" : "Thông tin ứng viên"}</h3>
      {canFillWithAi && applicationId && <p style={{ margin: "0 0 8px" }}>
        <button type="button" className={styles.actionSecondary} onClick={() => void fillWithAi()} disabled={fill.busy}>
          <Sparkles size={14} aria-hidden="true"/> {fill.busy ? (en ? "Filling…" : "Đang điền…") : (en ? "Fill profile from CV with AI" : "Điền hồ sơ từ CV bằng AI")}
        </button>
        {fill.text && <span role={fill.ok ? "status" : "alert"} style={{ display: "block", marginTop: 4, fontSize: 13, color: fill.ok ? "#206a36" : "#922139" }}>{fill.text}</span>}
      </p>}
      <dl className={styles.professionalFacts} aria-label={en ? "Candidate information" : "Thông tin ứng viên"}>
        {facts.map(({ icon: Icon, label, value }) => <div key={label} className={styles.fact}>
          <dt><Icon aria-hidden="true" size={17}/><span>{label}</span></dt><dd>{value || "—"}</dd>
        </div>)}
      </dl>
    </section>
    <section className={styles.profileCard}>
      <h3>{en ? "CV / Documents" : "CV / Tài liệu"}</h3>
      {documents.length ? <ul className={styles.profileDocuments}>{documents.map(({ document, url, preview }) => {
        const label = en ? (fullPage ? "Open CV" : "View CV") : "Xem CV";
        return <li key={`${document.drive_file_id}-${document.created_at}`}>
          <span><FileText size={17} aria-hidden="true"/>{document.original_name}</span>
          <div className={details.documentActions}>
            {fullPage && preview && documents.filter((entry) => entry.preview).length > 1 && <button type="button"
              className={styles.actionSecondary} aria-pressed={activePreview?.preview === preview} onClick={() => setSelectedPreview(preview)}>
              {en ? "Preview" : "Xem trước"}
            </button>}
            {url && <a className={styles.actionSecondary} href={url} target="_blank" rel="noopener noreferrer"
              aria-label={`${label}: ${document.original_name}`}>
              {label} <ArrowUpRight size={14} aria-hidden="true"/>
            </a>}
          </div>
        </li>;
      })}</ul> : <p>{en ? "No CV documents yet." : "Chưa có CV trong hồ sơ."}</p>}
    </section>
    </div>
    {fullPage && <section className={details.cvPreview}>
      <h2>{en ? "CV preview" : "Xem trước CV"}</h2>
      {activePreview?.preview ? <>
        <iframe key={activePreview.preview} src={activePreview.preview} referrerPolicy="no-referrer"
          title={`${en ? "CV preview" : "Xem trước CV"}: ${activePreview.document.original_name}`}/>
        <p>{en ? "If the preview cannot load, open the original CV in Google Drive." : "Nếu phần xem trước không tải được, mở CV gốc trên Google Drive."}</p>
      </> : <p>{en ? "No CV is available to preview." : "Chưa có CV hỗ trợ xem trước."}</p>}
    </section>}
  </div>;
}
