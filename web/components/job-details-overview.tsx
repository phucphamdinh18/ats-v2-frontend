"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Award, CalendarDays, CheckCircle2, CircleDot, ClipboardList, ExternalLink, UserRound, UsersRound } from "lucide-react";
import { listRecruitingTeam, type RecruitingTeamMember } from "@/lib/admin-jobs";
import { positionTypeLabel } from "@/lib/job-report-fields";
import { talentSupplyLabel } from "@/lib/talent-supply";
import type { Job } from "@/lib/policy";
import styles from "./bosch-v2-job-detail.module.css";
import own from "./job-details-overview.module.css";

type Target = "pipeline" | "team";
type Fact = [label: string, value: ReactNode];

function readable(value: string | null | undefined, en: boolean) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { day: "2-digit", month: "short", year: "numeric" }).format(parsed) : null;
}
const filled = (value: unknown) => value !== null && value !== undefined && value !== "";

/** Fields the recruitment report needs that only the Job request can provide. */
export function missingReportFields(job: Job, en: boolean): string[] {
  const list: [string, unknown][] = [
    ["Section", job.section], [en ? "Talent supply model" : "Mô hình nguồn", job.talent_supply_model], ["Target level", job.target_level],
    [en ? "Expected onboarding date" : "Ngày onboard dự kiến", job.expected_onboard_date], ["Domain", job.domain], ["Skill name", job.skill_name],
    [en ? "Years of experience" : "Kinh nghiệm", job.years_of_experience], [en ? "SR link" : "Link SR", job.sr_drive_url],
  ];
  return list.filter(([, v]) => !filled(v)).map(([label]) => label);
}

function FactList({ facts }: { facts: Fact[] }) {
  return <dl className={own.facts}>
    {facts.filter(([, v]) => filled(v)).map(([label, value]) => <div className={own.fact} key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

/** Job detail, three tiers: live cards, request facts (filled only), collapsed profile. */
export default function JobDetailsOverview({ job, en, onEdit, onOpen, approval }: {
  job: Job; en: boolean; canViewOffers?: boolean; onEdit?: () => void; onOpen: (tab: Target) => void; approval?: ReactNode;
}) {
  const m = job.metrics;
  // HM and HRL-TA come from the Job's Team & Access; the stored names are only a fallback.
  const [team, setTeam] = useState<RecruitingTeamMember[] | null>(null);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => listRecruitingTeam(job.id)).then((result) => { if (live) setTeam(result?.members ?? []); }).catch(() => { if (live) setTeam([]); });
    return () => { live = false; };
  }, [job.id]);
  const nameOf = (p: RecruitingTeamMember) => p.display_name?.trim() || p.email?.split("@")[0] || "—";
  const managers = (team ?? []).filter((p) => p.role === "HIRING_MANAGER").map(nameOf);
  const recruiters = (team ?? []).filter((p) => p.role === "TA_RECRUITER")
    .sort((a, b) => (a.ta_assignment === "PRIMARY" ? 0 : 1) - (b.ta_assignment === "PRIMARY" ? 0 : 1)).map(nameOf);
  const hmName = managers.join(", ") || job.hiring_manager_name || null;
  const taName = recruiters[0] || job.hrl_ta_partner || null;
  const assign = <span className={styles.notProvided}>{en ? "Assign in Team & Access" : "Gán ở Nhóm & Quyền"}</span>;
  const hc = Math.max(1, job.headcount ?? 1);
  const hiredOnly = m?.hired_count ?? 0;
  const accepted = m?.accepted_count ?? 0;
  const hired = hiredOnly + accepted;
  const status = job.status === "OPEN" ? (en ? "Open" : "Đang tuyển") : job.status === "DRAFT" ? (en ? "Draft" : "Bản nháp")
    : job.status === "ON_HOLD" ? (en ? "On hold" : "Tạm dừng") : job.status === "CLOSED" ? (en ? "Closed" : "Đã đóng") : job.status === "CANCELLED" ? (en ? "Cancelled" : "Đã hủy") : job.status;
  const none = <span className={styles.notProvided}>{en ? "Not set" : "Chưa có"}</span>;
  const cards: { label: string; value: ReactNode; sub?: ReactNode; to?: Target; icon: ReactNode; positive?: boolean }[] = [
    { label: en ? "Status" : "Trạng thái", value: status, sub: job.closed_date ? `${en ? "Closed" : "Đóng"} ${readable(job.closed_date, en)}` : undefined, icon: job.status === "OPEN" ? <CheckCircle2 aria-hidden="true"/> : <CircleDot aria-hidden="true"/>, positive: job.status === "OPEN" },
    { label: en ? "Headcount filled" : "HC đã tuyển", value: `${Math.min(hired, hc)} / ${hc}`, sub: `${hc - hired > 0 ? (en ? `${hc - hired} remaining` : `còn ${hc - hired}`) : (en ? "Fully hired" : "Đã đủ")}${accepted ? (en ? ` · ${accepted} awaiting onboarding` : ` · ${accepted} chờ onboard`) : ""} · Pipeline →`, to: "pipeline", icon: <UsersRound aria-hidden="true"/> },
    { label: "Hiring Manager", value: team === null ? "…" : hmName || assign, sub: en ? "Team & Access →" : "Nhóm & Quyền →", to: "team", icon: <UsersRound aria-hidden="true"/> },
    { label: "HRL-TA", value: team === null ? "…" : taName || assign, sub: recruiters.length > 1 ? (en ? `+${recruiters.length - 1} support · Team & Access →` : `+${recruiters.length - 1} hỗ trợ · Nhóm & Quyền →`) : (en ? "Team & Access →" : "Nhóm & Quyền →"), to: "team", icon: <UserRound aria-hidden="true"/> },
    { label: en ? "Approved date" : "Ngày duyệt", value: readable(job.approved_date, en) || none, sub: en ? "Recorded on approval" : "Tự ghi khi duyệt", icon: <CalendarDays aria-hidden="true"/> },
    { label: en ? "Expected onboarding" : "Onboard dự kiến", value: readable(job.expected_onboard_date, en) || none, icon: <CalendarDays aria-hidden="true"/> },
  ];
  const code = job.job_code && job.job_code.length > 18 ? <span title={job.job_code}>{job.job_code.slice(0, 14)}…</span> : job.job_code;
  const request: Fact[] = [
    [en ? "Position" : "Vị trí", job.title], [en ? "Job ID" : "Mã Job", code], [en ? "Department" : "Phòng ban", job.business_unit],
    ["Section", job.section], ["Group", job.hiring_group], [en ? "Function" : "Chức năng", job.function_group], [en ? "Location" : "Địa điểm", job.location],
    ["Target level", job.target_level || (job.level == null ? null : `L${job.level}`)], [en ? "Position type" : "Loại yêu cầu", positionTypeLabel(job.request_type)], [en ? "Replacement for" : "Thay thế cho", job.replacement_for],
    [en ? "Talent supply model" : "Mô hình nguồn", talentSupplyLabel(job.talent_supply_model)], [en ? "Priority" : "Ưu tiên", job.priority],
    [en ? "Request date" : "Ngày yêu cầu", readable(job.req_date, en)], [en ? "Experience (years)" : "Kinh nghiệm (năm)", job.years_of_experience],
  ];
  const profile: Fact[] = [
    ["Domain", job.domain], [en ? "Skill" : "Kỹ năng", job.skill_name], [en ? "Skill classification" : "Phân loại kỹ năng", job.skill_classification],
    [en ? "Talent scarcity" : "Độ khan hiếm", job.talent_scarcity],
    [en ? "SR link" : "Link SR", job.sr_drive_url ? <a className={own.driveLink} href={job.sr_drive_url} target="_blank" rel="noreferrer noopener">{en ? "Open Google Drive" : "Mở Google Drive"}<ExternalLink size={15} aria-hidden="true"/></a> : null],
    [en ? "Remarks" : "Ghi chú", job.remarks],
  ];
  const profileCount = profile.filter(([, v]) => filled(v)).length;
  const missing = missingReportFields(job, en);
  return <section className={`${styles.aux} ${styles.jobDetailsPage}`} aria-label={en ? "Job Details" : "Chi tiết Job"}>
    <div className={styles.sectionHead}><div><h2>{en ? "Job details" : "Chi tiết Job"}</h2>
      <p>{en ? "Cards with an arrow open Pipeline or Team & Access; only the request itself is typed here." : "Thẻ có mũi tên mở Pipeline hoặc Nhóm & Quyền; Job chỉ nhập nội dung yêu cầu tuyển."}</p></div></div>
    {approval}
    <div className={own.cards}>
      {cards.map((card) => {
        const body = <><span className={`${own.cardIcon} ${card.positive ? own.positive : ""}`}>{card.icon}</span><span className={own.cardContent}><span className={own.cardLabel}>{card.label}</span><strong className={`${own.cardValue} ${card.positive ? own.positiveText : ""}`}>{card.value}</strong>{card.sub && <small className={own.cardSub}>{card.sub}</small>}</span></>;
        return card.to ? <button type="button" key={card.label} className={`${own.card} ${own.cardLink}`} onClick={() => onOpen(card.to!)}>{body}</button>
          : <div key={card.label} className={own.card}>{body}</div>;
      })}
    </div>
    {missing.length > 0 && <div className={own.nudge} role="note">
      <span>{en ? `${missing.length} fields missing for the report: ${missing.join(", ")}` : `Còn thiếu ${missing.length} trường cho báo cáo: ${missing.join(", ")}`}</span>
      {onEdit && <button type="button" onClick={onEdit}>{en ? "Fill in" : "Bổ sung"}</button>}
    </div>}
    <div className={styles.jobSections}>
      <section className={`${styles.jobCard} ${styles.skillCard} ${own.static}`}>
        <h3 className={own.cardHead}><ClipboardList size={19}/>{en ? "Hiring request" : "Yêu cầu tuyển dụng"}</h3>
        <FactList facts={request}/>
      </section>
      <details className={`${styles.jobCard} ${styles.skillCard}`}>
        <summary><Award size={19}/><span>{en ? "Profile and documents" : "Chân dung và tài liệu"}</span><small>{en ? `${profileCount} of ${profile.length} filled` : `${profileCount}/${profile.length} trường có dữ liệu`}</small></summary>
        {profileCount ? <FactList facts={profile}/> : <p className={own.empty}>{en ? "Nothing filled yet." : "Chưa có dữ liệu."}</p>}
        <p className={own.hint}>{en ? "Skill classification and scarcity fill in from the skill catalog when left empty." : "Phân loại kỹ năng và độ khan hiếm tự điền theo danh mục skill nếu để trống."}</p>
      </details>
    </div>
  </section>;
}
