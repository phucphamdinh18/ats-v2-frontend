"use client";

import { cloneElement, isValidElement, useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { readViewState, writeViewState } from "@/lib/view-state";
import { durationDays, excelStatus, jobHeadcount } from "@/lib/recruitment-dashboard";
import { positionTypeLabel } from "@/lib/job-report-fields";
import { useLanguage } from "./language";
import JobTeamAccess, { JobTeamDirectory } from "./job-team-access";
import BoschOffersWorkspace from "./bosch-offers-workspace";
import BoschJobInterviews from "./bosch-job-interviews";
import BoschInterviewTemplates from "./bosch-interview-templates";
import BoschJobInterviewReport from "./bosch-job-interview-report";
import BoschJobActivity from "./bosch-job-activity";
import OfferProposalActivity from "./offer-proposal-activity";
import type { Job } from "@/lib/policy";
import { talentSupplyLabel } from "@/lib/talent-supply";
import { ArrowLeft, CalendarDays, CalendarPlus, ChevronDown, Layers3, MapPin, Pencil, Target } from "lucide-react";
import styles from "./bosch-v2-job-detail.module.css";
import type { Application } from "@/lib/applications";

type InterviewView = "calendar" | "candidate-email" | "feedback";
type Props = {
  job: Job;
  viewerId?: string;
  onBack: () => void;
  onEdit?: (job: Job) => void;
  /** Kept optional for callers compiled against the legacy global interview route. */
  onModule?: (module: "interviews") => void;
  canViewOffers: boolean;
  canAdmin: boolean;
  children: ReactNode;
  onAccessLost?: () => void;
  roles?: string[];
  membershipLoadFailed?: boolean;
  canManageApplications?: boolean;
};
const tabs = [
  { id: "pipeline", en: "Pipeline", vi: "Pipeline" },
  { id: "details", en: "Job Details & Analysis", vi: "Chi tiết Job & Phân tích" },
  { id: "interviews", en: "Interviews", vi: "Phỏng vấn" },
  { id: "offers", en: "Offers", vi: "Offers" },
  { id: "team", en: "Team & Access", vi: "Nhóm & Quyền" },
  { id: "activity", en: "Activity", vi: "Hoạt động" },
] as const;
type Tab = (typeof tabs)[number]["id"];
// `analysis` is accepted only to migrate users' saved tab from the old separate section.
const savedTabs = [...tabs.map(({ id }) => id), "templates", "analysis"] as const;
const NOOP_ACCESS = () => {};
function readableDate(value: string | null | undefined, locale: "vi" | "en") {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { day: "2-digit", month: "short", year: "numeric" }).format(parsed) : "—";
}

/** New composition only; no API/stage/role changes. */
export default function BoschJobDetail({ job, viewerId, onBack, onEdit, canViewOffers, canAdmin, onAccessLost, roles = [], membershipLoadFailed = false, canManageApplications = false, children }: Props) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const canViewAnalysis = canAdmin || canManageApplications;
  const reportHc = jobHeadcount(job), reportDuration = durationDays(job, new Date().toISOString().slice(0, 10));
  const canReadTeam = canManageApplications || roles.some(role => ["TA_RECRUITER", "HIRING_MANAGER", "INTERVIEWER", "OFFER_APPROVER"].includes(role));
  const [requestedTab, setTab] = useState<Tab>(() => {
    const saved = readViewState<Tab | "templates" | "analysis">(`ats-v2:job-detail-tab:${job.id}`, "pipeline", savedTabs);
    if (saved === "interviews" && readViewState<InterviewView | "analysis">(`ats-v2:job-interview-view:${job.id}`, "calendar") === "analysis") return canViewAnalysis ? "details" : "pipeline";
    return saved === "templates" ? "interviews" : saved === "analysis" ? (canViewAnalysis ? "details" : "pipeline") : saved;
  });
  const tab = (requestedTab === "offers" && !canViewOffers)
    ? "pipeline" : requestedTab;
  const [interviewView, setInterviewView] = useState<InterviewView>(() => readViewState<InterviewView>(`ats-v2:job-interview-view:${job.id}`, "calendar", ["calendar", "candidate-email", "feedback"]));
  const [activityView, setActivityView] = useState<"applications" | "offers">("applications");
  const [activityOfferId, setActivityOfferId] = useState<string>();
  const openOfferActivity = (offerId: string) => {
    setActivityOfferId(offerId);
    setActivityView("offers");
    setTab("activity");
  };
  const [actionsOpen, setActionsOpen] = useState(false);
  const [selectedApplication, setSelectedApplication] = useState<Application | null>(null);
  const [initialBookingApplicationId, setInitialBookingApplicationId] = useState<string | undefined>();
  useEffect(() => { writeViewState(`ats-v2:job-detail-tab:${job.id}`, tab); }, [job.id, tab]);
  useEffect(() => { writeViewState(`ats-v2:job-interview-view:${job.id}`, interviewView); }, [job.id, interviewView]);
  const actionsRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);
  const canInviteSelected = canManageApplications && selectedApplication?.status === "ACTIVE" && selectedApplication.stage === "INTERVIEW";
  const onPipelineSelection = useCallback((application: Application | null) => setSelectedApplication(application), []);
  useEffect(() => {
    if (!actionsOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !actionsRef.current?.contains(event.target)) setActionsOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [actionsOpen]);
  const pipelineChildren = isValidElement(children)
    ? cloneElement(children as ReactElement<{ onSelectionChange?: (application: Application | null) => void }>, { onSelectionChange: onPipelineSelection })
    : children;
  function handleJobActionsKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.preventDefault(); setActionsOpen(false); }
  }
  function inviteSelectedCandidate() {
    if (!canInviteSelected || !selectedApplication) return;
    setInitialBookingApplicationId(selectedApplication.application_id);
    setActionsOpen(false);
    setTab("interviews");
  }
  return <section ref={rootRef} className={`${styles.root} ${tab === "pipeline" ? styles.pipelineLayout : ""}`} aria-label={`${en ? "Job detail" : "Chi tiết Job"}: ${job.title}`}>
    <div className={styles.crumb}><button type="button" aria-label={en ? "Back to Jobs Overview" : "Quay lại Bảng Master"} onClick={onBack}>{en ? "Jobs" : "Vị trí tuyển dụng"}</button></div>
    <div className={styles.titleRow}>
      <h1>{job.title}</h1>
      <span className={[styles.status, job.status === "OPEN" ? styles.statusOpen : ""].filter(Boolean).join(" ")}>{job.status === "OPEN" ? (en ? "Open" : "Đang tuyển") : job.status === "DRAFT" ? (en ? "Draft" : "Bản nháp") : job.status}</span>
      {(tab !== "team" || canAdmin) && <div className={styles.actions} ref={actionsRef}>
        <button type="button" className={styles.jobActionsTrigger} aria-haspopup="menu" aria-expanded={actionsOpen} onClick={() => setActionsOpen(x=>!x)} onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); setActionsOpen(true); } }}>{en ? "Job actions" : "Thao tác Job"} <ChevronDown size={15}/></button>
        {actionsOpen && <div className={styles.actionMenu} role="menu" aria-label={en ? "Job actions" : "Thao tác Job"} onKeyDown={handleJobActionsKeyDown}>
          {canAdmin && onEdit && <button type="button" role="menuitem" disabled={! ["DRAFT", "OPEN", "ON_HOLD"].includes(job.status)} onClick={() => { setActionsOpen(false); onEdit(job); }}><Pencil size={17}/><span>{en ? "Edit Job" : "Sửa Job"}<small>{job.title}</small></span></button>}
          <button type="button" role="menuitem" disabled={!canInviteSelected} title={!canInviteSelected ? (en ? "Select an active candidate at the Interview stage first." : "Trước tiên hãy chọn ứng viên đang ở vòng Phỏng vấn.") : undefined} onClick={inviteSelectedCandidate}><CalendarPlus size={17}/><span>{en ? "Invite to interview" : "Mời phỏng vấn"}<small>{canInviteSelected ? selectedApplication?.candidate_name : (en ? "Select an Interview candidate in the Pipeline" : "Chọn ứng viên ở vòng Phỏng vấn trong Pipeline")}</small></span></button>
          <button type="button" role="menuitem" onClick={() => { setActionsOpen(false); onBack(); }}><ArrowLeft size={17}/><span>{en ? "All job openings" : "Tất cả Job"}</span></button>
        </div>}
      </div>}
    </div>
    <div className={styles.metadata}>
      <span><MapPin size={16}/>{job.location || (en ? "Location —" : "Địa điểm —")}</span>
      <span><Layers3 size={16}/>{job.business_unit || job.function_group || (en ? "Department —" : "Đơn vị —")}</span>
      <span><CalendarDays size={16}/>{en ? "Req" : "Ngày Req"}: {readableDate(job.req_date, locale)}</span>
      <span><Target size={16}/>{en ? "Headcount" : "Số HC"}: {job.headcount ?? "—"}</span>
    </div>
    <nav className={styles.tabs} aria-label={en ? "Job sections" : "Các tab của Job"}>
      {tabs.filter(({ id }) => id !== "offers" || canViewOffers).map((item) =>
        <button type="button" key={item.id} className={tab === item.id ? styles.active : ""}
          aria-current={tab === item.id ? "page" : undefined} onClick={() => setTab(item.id)}>{item[locale]}</button>
      )}
    </nav>
    {tab === "pipeline" && <div className={styles.content}>{pipelineChildren}</div>}
    {tab === "details" && <section className={styles.aux} aria-label={en ? "Job Details and Recruitment Analysis" : "Chi tiết Job và Phân tích tuyển dụng"}>
      <div className={styles.sectionHead}><div><h2>{en ? "Job Details & Recruitment Analysis" : "Chi tiết Job & Phân tích tuyển dụng"}</h2><p>{en ? "Job information and current ATS recruitment metrics for this requisition." : "Thông tin Job và chỉ số tuyển dụng hiện có trong ATS cho yêu cầu tuyển này."}</p></div></div>
      <div className={styles.detailsGrid}>
        <section className={styles.detailPane}><h3>{en ? "Requisition Information" : "Thông tin yêu cầu tuyển"}</h3><dl className={styles.facts}>
          <dt>{en ? "Job ID" : "Mã Job"}</dt><dd>{job.job_code || "—"}</dd><dt>{en ? "Position" : "Vị trí"}</dt><dd>{job.title}</dd>
          <dt>{en ? "Status" : "Trạng thái"}</dt><dd>{job.status}</dd><dt>HRL-TA Partner</dt><dd>{job.hrl_ta_partner || "—"}</dd><dt>Hiring Manager</dt><dd>{job.hiring_manager_name || "—"}</dd><dt>Section</dt><dd>{job.section || "—"}</dd><dt>{en ? "Department" : "Phòng ban (Dept)"}</dt><dd>{job.business_unit || "—"}</dd>
          <dt>Group</dt><dd>{job.hiring_group || "—"}</dd>
          <dt>{en ? "Function" : "Nhóm chức năng"}</dt><dd>{job.function_group || "—"}</dd>
          <dt>{en ? "Location" : "Địa điểm"}</dt><dd>{job.location || "—"}</dd>
          <dt>Target level</dt><dd>{job.target_level || (job.level == null ? "—" : `L${job.level}`)}</dd>
          <dt>{en ? "YoE (years)" : "Kinh nghiệm (năm)"}</dt><dd>{job.years_of_experience || "—"}</dd>
          <dt>{en ? "SR link" : "Link SR"}</dt><dd>{job.sr_drive_url ? <a href={job.sr_drive_url} target="_blank" rel="noreferrer noopener">{en ? "Open Google Drive" : "Mở Google Drive"}</a> : "—"}</dd>
        </dl></section>
        <section className={styles.detailPane}><h3>{en ? "Hiring Settings" : "Thông số tuyển dụng"}</h3><dl className={styles.facts}>
          <dt>{en ? "Request date" : "Ngày Req"}</dt><dd>{readableDate(job.req_date, locale)}</dd>
          <dt>Position Type</dt><dd>{positionTypeLabel(job.request_type) || "—"}</dd>
          <dt>{en ? "Replacement for" : "Thay thế cho"}</dt><dd>{job.replacement_for || "—"}</dd>
          <dt>{en ? "Headcount" : "Số HC"}</dt><dd>{job.headcount ?? "—"}</dd>
          <dt>{en ? "Talent supply model" : "Mô hình nguồn"}</dt><dd>{talentSupplyLabel(job.talent_supply_model) || "—"}</dd>
          <dt>{en ? "Approved date" : "Ngày duyệt"}</dt><dd>{readableDate(job.approved_date ?? null, locale)}</dd>
          <dt>{en ? "Closed date" : "Ngày đóng"}</dt><dd>{readableDate(job.closed_date ?? null, locale)}</dd>
          <dt>{en ? "Expected OB date" : "Ngày onboard dự kiến"}</dt><dd>{readableDate(job.expected_onboard_date ?? null, locale)}</dd>
          <dt>{en ? "Priority" : "Ưu tiên"}</dt><dd>{job.priority || "—"}</dd>
        </dl></section>
        <section className={styles.detailPane}><h3>{en ? "Skill profile" : "Hồ sơ kỹ năng"}</h3><dl className={styles.facts}>
          <dt>Domain</dt><dd>{job.domain || "—"}</dd>
          <dt>{en ? "Skill" : "Kỹ năng"}</dt><dd>{job.skill_name || "—"}</dd>
          <dt>{en ? "Skill classification" : "Phân loại kỹ năng"}</dt><dd>{job.skill_classification || "—"}</dd>
          <dt>{en ? "Talent scarcity" : "Độ khan hiếm"}</dt><dd>{job.talent_scarcity || "—"}</dd>
          <dt>{en ? "Remarks" : "Ghi chú"}</dt><dd>{job.remarks || "—"}</dd>
        </dl></section>
        <section className={styles.detailPane}><h3>{en ? "Recruitment report status" : "Trạng thái theo báo cáo"}</h3><dl className={styles.facts}>
          <dt>{en ? "New Joiner channel" : "Kênh tuyển người mới"}</dt><dd>{job.new_joiner_channel || "—"}</dd>
          <dt>STATUS</dt><dd>{excelStatus(job) || "—"}</dd>
          <dt>Duration (CD)</dt><dd>{reportDuration == null ? "—" : `${reportDuration} ${en ? "days" : "ngày"}`}</dd>
          <dt>{en ? "Requested HC" : "HC yêu cầu"}</dt><dd>{reportHc.requested}</dd>
          <dt>{en ? "Recruited HC" : "HC đã tuyển"}</dt><dd>{job.status === "DRAFT" ? "—" : reportHc.recruited}</dd>
          <dt>{en ? "Cancelled HC" : "HC đã hủy"}</dt><dd>{job.status === "DRAFT" ? "—" : reportHc.cancelled}</dd>
          <dt>{en ? "Remaining HC" : "HC còn lại"}</dt><dd>{job.status === "DRAFT" ? "—" : reportHc.remaining}</dd>
          <dt>{en ? "Applications" : "Hồ sơ"}</dt><dd>{job.metrics?.total_candidates ?? "—"}</dd>
          <dt>{en ? "Interview / Offer / Hired" : "Phỏng vấn / Offer / Đã tuyển"}</dt><dd>{job.metrics ? `${job.metrics.interview_count} / ${job.metrics.offer_count ?? "—"} / ${job.metrics.hired_count}` : "—"}</dd>
        </dl></section>
      </div>
      {canViewAnalysis && <section className={styles.analysisSection} aria-label={en ? "Recruitment analysis" : "Phân tích tuyển dụng"}>
        <div className={styles.sectionHead}><div><h2>{en ? "Recruitment Analysis" : "Phân tích tuyển dụng"}</h2><p>{en ? "ATS activity grouped by the selected week or month; refresh the report to fetch the latest data." : "Hoạt động ATS nhóm theo tuần hoặc tháng; tải lại báo cáo để lấy dữ liệu mới nhất."}</p></div></div>
        <BoschJobInterviewReport key={`${job.id}:analysis`} jobId={job.id} view="analysis" onAccessLost={onAccessLost || NOOP_ACCESS}/>
      </section>}
    </section>}
    {tab === "interviews" && <section className={styles.interviewWorkspace} aria-label={en ? "Interview workspace" : "Không gian phỏng vấn"}>
      <div className={styles.interviewViews} role="tablist" aria-label={en ? "Interview views" : "Các chế độ phỏng vấn"}>
        <button type="button" role="tab" aria-selected={interviewView === "calendar"} className={interviewView === "calendar" ? styles.interviewViewActive : ""} onClick={() => setInterviewView("calendar")}>{en ? "Internal calendar" : "Lịch nội bộ"}</button>
        <button type="button" role="tab" aria-selected={interviewView === "candidate-email"} className={interviewView === "candidate-email" ? styles.interviewViewActive : ""} onClick={() => setInterviewView("candidate-email")}>{en ? "Candidate invitation" : "Thư mời ứng viên"}</button>
        <button type="button" role="tab" aria-selected={interviewView === "feedback"} className={interviewView === "feedback" ? styles.interviewViewActive : ""} onClick={() => setInterviewView("feedback")}>Feedback</button>
      </div>
      <div role="tabpanel" aria-label={({ calendar: en ? "Internal calendar" : "Lịch nội bộ", "candidate-email": en ? "Candidate invitation" : "Thư mời ứng viên", feedback: "Feedback" })[interviewView]}>
        {interviewView === "calendar"
          ? <BoschJobInterviews key={job.id} jobId={job.id} initialApplicationId={initialBookingApplicationId} showWorklist onAccessLost={onAccessLost || NOOP_ACCESS} onBooked={(application) => { setSelectedApplication(application); setInterviewView("candidate-email"); }}/>
          : interviewView === "candidate-email"
            ? <BoschInterviewTemplates key={job.id} jobId={job.id} initialApplication={selectedApplication} jobTitle={job.title} onAccessLost={onAccessLost || NOOP_ACCESS}/>
            : <BoschJobInterviewReport key={job.id} jobId={job.id} jobTitle={job.title} viewerId={viewerId} view="feedback" onAccessLost={onAccessLost || NOOP_ACCESS}/>}
      </div>
    </section>}
    {tab === "offers" && canViewOffers && <section className={styles.embedded} aria-label="Job Offers">
      <BoschOffersWorkspace key={job.id} job={job} onAccessLost={onAccessLost || NOOP_ACCESS} onViewActivity={openOfferActivity}/>
    </section>}
    {tab === "team" && (canAdmin ? <JobTeamAccess key={job.id} job={job} onAccessLost={onAccessLost || NOOP_ACCESS}/>
      : canReadTeam ? <JobTeamDirectory key={job.id} jobId={job.id} onAccessLost={onAccessLost || NOOP_ACCESS}/>
      : <section className={styles.aux} aria-label={en ? "Team & Access" : "Nhóm & Phân quyền"}>
      <h2>{en ? "Team & Access" : "Nhóm & Phân quyền"}</h2>
      <p>{membershipLoadFailed ? (en ? "Could not verify Job role assignments." : "Không xác minh được phân công vai trò trên Job.")
        : (en ? "Team details are available to assigned Job members." : "Danh sách đội ngũ dành cho thành viên được phân công vào Job.")}</p>
    </section>)}
    {tab === "activity" && <div className={styles.interviewWorkspace}>
      {canViewOffers && <nav className={styles.interviewViews} aria-label={en ? "Activity views" : "Loại hoạt động"}>
        <button type="button" aria-pressed={activityView === "applications"} className={activityView === "applications" ? styles.interviewViewActive : ""}
          onClick={() => setActivityView("applications")}>{en ? "Applications" : "Hồ sơ ứng viên"}</button>
        <button type="button" aria-pressed={activityView === "offers"} className={activityView === "offers" ? styles.interviewViewActive : ""}
          onClick={() => setActivityView("offers")}>{en ? "Offer proposals" : "Đề xuất Offer"}</button>
      </nav>}
      {canViewOffers && activityView === "offers"
        ? <OfferProposalActivity key={job.id} jobId={job.id} initialOfferId={activityOfferId} onAccessLost={onAccessLost || NOOP_ACCESS}/>
        : <BoschJobActivity key={job.id} jobId={job.id} onAccessLost={onAccessLost || NOOP_ACCESS}/>}
    </div>}
  </section>;
}

