"use client";
import type { ReactNode } from "react";
import { Award, ClipboardList, Share2 } from "lucide-react";
import { positionTypeLabel } from "@/lib/job-report-fields";
import { talentSupplyLabel } from "@/lib/talent-supply";
import type { Job } from "@/lib/policy";
import styles from "./bosch-v2-job-detail.module.css";
import own from "./job-details-overview.module.css";

type Target = "pipeline" | "offers" | "team";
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
  return <dl className={`${styles.jobFacts} ${own.twoCol}`}>
    {facts.filter(([, v]) => filled(v)).map(([label, value]) => <div className={styles.jobFact} key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

/** Job detail, three tiers: live cards, request facts (filled only), collapsed profile and sources. */
export default function JobDetailsOverview({ job, en, canViewOffers, onEdit, onOpen, approval }: {
  job: Job; en: boolean; canViewOffers: boolean; onEdit?: () => void; onOpen: (tab: Target) => void; approval?: ReactNode;
}) {
  const m = job.metrics;
  const hc = Math.max(1, job.headcount ?? 1);
  const hired = m?.hired_count ?? 0;
  const status = job.status === "OPEN" ? (en ? "Open" : "Đang tuyển") : job.status === "DRAFT" ? (en ? "Draft" : "Bản nháp")
    : job.status === "ON_HOLD" ? (en ? "On hold" : "Tạm dừng") : job.status === "CLOSED" ? (en ? "Closed" : "Đã đóng") : job.status === "CANCELLED" ? (en ? "Cancelled" : "Đã hủy") : job.status;
  const none = <span className={styles.notProvided}>{en ? "Not set" : "Chưa có"}</span>;
  const cards: { label: string; value: ReactNode; sub?: ReactNode; to?: Target }[] = [
    { label: en ? "Status" : "Trạng thái", value: status, sub: job.closed_date ? `${en ? "Closed" : "Đóng"} ${readable(job.closed_date, en)}` : undefined },
    { label: en ? "Headcount filled" : "HC đã tuyển", value: `${Math.min(hired, hc)} / ${hc}`, sub: hc - hired > 0 ? (en ? `${hc - hired} remaining` : `còn ${hc - hired}`) : (en ? "Fully hired" : "Đã đủ"), to: "pipeline" },
    { label: en ? "At offer stage" : "Đang ở vòng Offer", value: m?.offer_count ?? (m ? 0 : "—"), sub: en ? "From Offers" : "Lấy từ Offers", to: canViewOffers ? "offers" : undefined },
    { label: "Hiring Manager", value: job.hiring_manager_name || none, sub: en ? "From Team & Access" : "Lấy từ Nhóm & Quyền", to: "team" },
    { label: "HRL-TA", value: job.hrl_ta_partner || none, sub: en ? "From Team & Access" : "Lấy từ Nhóm & Quyền", to: "team" },
    { label: en ? "Approved date" : "Ngày duyệt", value: readable(job.approved_date, en) || none, sub: en ? "Recorded on approval" : "Tự ghi khi duyệt" },
    { label: en ? "Expected onboarding" : "Onboard dự kiến", value: readable(job.expected_onboard_date, en) || none },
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
    [en ? "SR link" : "Link SR", job.sr_drive_url ? <a href={job.sr_drive_url} target="_blank" rel="noreferrer noopener">{en ? "Open Google Drive" : "Mở Google Drive"}</a> : null],
    [en ? "Remarks" : "Ghi chú", job.remarks],
  ];
  const profileCount = profile.filter(([, v]) => filled(v)).length;
  const sources = m?.source_summary ?? [];
  const missing = missingReportFields(job, en);
  return <section className={`${styles.aux} ${styles.jobDetailsPage}`} aria-label={en ? "Job Details" : "Chi tiết Job"}>
    <div className={styles.sectionHead}><div><h2>{en ? "Job details" : "Chi tiết Job"}</h2>
      <p>{en ? "Figures with a link come from Pipeline, Offers or Team; only the request itself is typed here." : "Số liệu có liên kết được lấy từ Pipeline, Offers hoặc Nhóm & Quyền; Job chỉ nhập nội dung yêu cầu tuyển."}</p></div></div>
    {approval}
    <div className={own.cards}>
      {cards.map((card) => {
        const body = <><span className={own.cardLabel}>{card.label}</span><strong className={own.cardValue}>{card.value}</strong>{card.sub && <small className={own.cardSub}>{card.sub}</small>}</>;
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
      <details className={styles.jobCard}>
        <summary><Award size={19}/><span>{en ? "Profile and documents" : "Chân dung và tài liệu"}</span><small>{en ? `${profileCount} of ${profile.length} filled` : `${profileCount}/${profile.length} trường có dữ liệu`}</small></summary>
        {profileCount ? <FactList facts={profile}/> : <p className={own.empty}>{en ? "Nothing filled yet." : "Chưa có dữ liệu."}</p>}
        <p className={own.hint}>{en ? "Skill classification and scarcity fill in from the skill catalog when left empty." : "Phân loại kỹ năng và độ khan hiếm tự điền theo danh mục skill nếu để trống."}</p>
      </details>
      <details className={styles.jobCard}>
        <summary><Share2 size={19}/><span>{en ? "Candidate sources" : "Nguồn ứng viên"}</span><small>{en ? "from Pipeline" : "lấy từ Pipeline"}</small></summary>
        {sources.length ? <ul className={own.sources}>{sources.map((s) => <li key={`${s.source}|${s.sub_source}`}>
          <button type="button" onClick={() => onOpen("pipeline")}>{s.sub_source ? `${s.source} · ${s.sub_source}` : s.source}</button><strong>{s.count}</strong></li>)}</ul>
          : <p className={own.empty}>{en ? "No candidates yet." : "Chưa có ứng viên."}</p>}
        <dl className={styles.jobFacts}><div className={styles.jobFact}><dt>{en ? "New joiner channel" : "Kênh tuyển người mới"}</dt>
          <dd>{job.new_joiner_channel || <span className={styles.notProvided}>{en ? "Filled when someone is hired" : "Tự điền khi có người được tuyển"}</span>}</dd></div></dl>
      </details>
    </div>
  </section>;
}
