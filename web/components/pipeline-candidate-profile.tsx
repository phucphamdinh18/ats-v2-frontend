"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, BriefcaseBusiness, Building2, FileText, Mail, MapPin, Phone, UserRound } from "lucide-react";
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

export default function PipelineCandidateProfile({ candidateId, en, onSessionLost, fullPage = false }: {
  candidateId?: string;
  en: boolean;
  onSessionLost: () => void;
  fullPage?: boolean;
}) {
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [selectedPreview, setSelectedPreview] = useState<string>();
  useEffect(() => {
    if (!candidateId) {
      setProfile(null);
      setError("");
      return;
    }
    let active = true;
    void candidateProfile(candidateId).then((result) => {
      if (!active) return;
      if (result.candidate.id !== candidateId) throw new Error(en ? "Could not load the right candidate." : "Chưa tải được hồ sơ ứng viên đã chọn.");
      setProfile(result);
    }).catch((cause: unknown) => {
      if (!active) return;
      setProfile(null);
      if (cause instanceof ApiError && cause.status === 401) onSessionLost();
      setError(cause instanceof Error ? cause.message : en ? "Could not load the candidate profile." : "Chưa tải được hồ sơ ứng viên.");
    });
    return () => { active = false; };
  }, [candidateId, en, onSessionLost, attempt]);

  const candidate = candidateId ? profile?.candidate : undefined;
  const info = !candidateId ? <p className={styles.profileMuted}>
    {en ? "Contact details and CV are available to Admins and TAs assigned to this job." : "Chỉ Admin và TA phụ trách Job này có quyền xem thông tin liên hệ và CV."}</p>
    : error ? <div className={`${styles.notice} ${styles.error}`} role="alert">
      {error}<button type="button" className={styles.retry} onClick={() => { setError(""); setAttempt(attempt + 1); }}>{en ? "Try again" : "Thử lại"}</button>
    </div> : !candidate ? <p role="status">{en ? "Loading candidate profile…" : "Đang tải hồ sơ ứng viên…"}</p> : null;

  const work = [
    { icon: UserRound, label: en ? "Experience" : "Kinh nghiệm", value: candidate?.total_experience_years == null ? null : `${candidate.total_experience_years} ${en ? "yrs" : "năm"}` },
    { icon: BriefcaseBusiness, label: en ? "Current role" : "Vị trí hiện tại", value: candidate?.current_title || candidate?.primary_role },
    { icon: Building2, label: en ? "Current company" : "Công ty hiện tại", value: candidate?.current_company },
  ];
  const contact = [
    { icon: Mail, label: "Email", value: candidate?.email },
    { icon: Phone, label: en ? "Phone" : "Số điện thoại", value: candidate?.phone },
    { icon: MapPin, label: en ? "Location" : "Địa điểm", value: candidate?.location },
  ];
  const sections = [
    { label: en ? "Contact" : "Liên hệ", facts: contact },
    { label: en ? "Work" : "Công việc", facts: [work[1], work[2], work[0]] },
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
      <div className={styles.profileColumns}>
        {sections.map(({ label, facts }) => <dl key={label} className={styles.professionalFacts} aria-label={label}>
          {facts.map(({ icon: Icon, label, value }) => <div key={label} className={styles.fact}>
            <dt><Icon aria-hidden="true" size={17}/><span>{label}</span></dt><dd>{value || "—"}</dd>
          </div>)}
        </dl>)}
      </div>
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
