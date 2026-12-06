"use client";

import { cloneElement, isValidElement, useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { readViewState, writeViewState } from "@/lib/view-state";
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
import { ArrowLeft, Award, CalendarDays, CalendarPlus, ChevronDown, Layers3, MapPin, Pencil, SlidersHorizontal, Target, ClipboardList } from "lucide-react";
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
  { id: "details", en: "Job Details", vi: "Chi tiết Job" },
  { id: "analysis", en: "Recruitment Analysis", vi: "Phân tích tuyển dụng" },
  { id: "interviews", en: "Interviews", vi: "Phỏng vấn" },
  { id: "offers", en: "Offers", vi: "Offers" },
  { id: "team", en: "Team & Access", vi: "Nhóm & Quyền" },
  { id: "activity", en: "Activity", vi: "Hoạt động" },
] as const;
type Tab = (typeof tabs)[number]["id"];
const savedTabs = [...tabs.map(({ id }) => id), "templates"] as const;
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
  const canReadTeam = canManageApplications || roles.some(role => ["TA_RECRUITER", "HIRING_MANAGER", "INTERVIEWER", "OFFER_APPROVER"].includes(role));
  const [requestedTab, setTab] = useState<Tab>(() => {
    const saved = readViewState<Tab | "templates">(`ats-v2:job-detail-tab:${job.id}`, "pipeline", savedTabs);
    if (saved === "interviews" && readViewState<InterviewView | "analysis">(`ats-v2:job-interview-view:${job.id}`, "calendar") === "analysis") return canViewAnalysis ? "analysis" : "pipeline";
    return saved === "templates" ? "interviews" : saved;
  });
  const tab = ((requestedTab === "offers" && !canViewOffers) || (requestedTab === "analysis" && !canViewAnalysis))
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
      {tabs.filter(({ id }) => (id !== "offers" || canViewOffers) && (id !== "analysis" || canViewAnalysis)).map((item) =>
        <button type="button" key={item.id} className={tab === item.id ? styles.active : ""}
          aria-current={tab === item.id ? "page" : undefined} onClick={() => setTab(item.id)}>{item[locale]}</button>
      )}
    </nav>
    {tab === "pipeline" && <div className={styles.content}>{pipelineChildren}</div>}
    {tab === "details" && <section className={`${styles.aux} ${styles.jobDetailsPage}`} aria-label={en ? "Job Details" : "Chi tiết Job"}>
      <div className={styles.sectionHead}><div><h2>{en ? "Job details" : "Chi tiết Job"}</h2><p>{en ? "Requisition information for this position." : "Thông tin requisition của vị trí này."}</p></div></div>
      <div className={styles.summaryStrip}>
        {[
          [en ? "Department" : "Phòng ban", job.business_unit],
          [en ? "Function" : "Chức năng", job.function_group],
          [en ? "Location" : "Địa điểm", job.location],
          [en ? "Target level" : "Cấp bậc mục tiêu", job.target_level || (job.level == null ? null : `L${job.level}`)],
        ].map(([label, value]) => <div className={styles.summaryFact} key={label}><span>{label}</span><strong className={!value ? styles.notProvided : undefined}>{value || (en ? "Not provided" : "Chưa cung cấp")}</strong></div>)}
      </div>
      <div className={styles.jobSections}>
        <details className={styles.jobCard} open>
          <summary><ClipboardList size={19}/><span>{en ? "Requisition" : "Yêu cầu tuyển"}</span></summary>
          <dl className={styles.jobFacts}>
            {[
              [en ? "Position" : "Vị trí", job.title],
              [en ? "Job ID" : "Mã Job", job.job_code],
              [en ? "Request type" : "Loại yêu cầu", positionTypeLabel(job.request_type)],
              [en ? "Priority" : "Ưu tiên", job.priority],
              [en ? "Request date" : "Ngày yêu cầu", job.req_date ? readableDate(job.req_date, locale) : null],
              [en ? "Headcount" : "Số lượng tuyển", job.headcount],
            ].map(([label, value]) => <div className={styles.jobFact} key={label}><dt>{label}</dt><dd>{value === null || value === undefined || value === "" ? <span className={styles.notProvided}>{en ? "Not provided" : "Chưa cung cấp"}</span> : value}</dd></div>)}
          </dl>
          <details className={styles.moreFields}><summary>{en ? "Show more fields" : "Hiện thêm thông tin"}</summary><dl className={styles.jobFacts}>
            {[
              ["Section", job.section], ["Group", job.hiring_group], ["HRL-TA Partner", job.hrl_ta_partner],
              [en ? "Hiring Manager" : "Quản lý tuyển dụng", job.hiring_manager_name],
              [en ? "Experience (years)" : "Kinh nghiệm (năm)", job.years_of_experience],
            ].map(([label, value]) => <div className={styles.jobFact} key={label}><dt>{label}</dt><dd>{value === null || value === undefined || value === "" ? <span className={styles.notProvided}>{en ? "Not provided" : "Chưa cung cấp"}</span> : value}</dd></div>)}
            <div className={styles.jobFact}><dt>{en ? "SR link" : "Link SR"}</dt><dd>{job.sr_drive_url ? <a href={job.sr_drive_url} target="_blank" rel="noreferrer noopener">{en ? "Open Google Drive" : "Mở Google Drive"}</a> : <span className={styles.notProvided}>{en ? "Not provided" : "Chưa cung cấp"}</span>}</dd></div>
          </dl></details>
        </details>
        <details className={styles.jobCard} open>
          <summary><SlidersHorizontal size={19}/><span>{en ? "Hiring settings" : "Thiết lập tuyển dụng"}</span></summary>
          <dl className={styles.jobFacts}>
            {[
              [en ? "Status" : "Trạng thái", job.status],
              [en ? "Replacement for" : "Thay thế cho", job.replacement_for],
              [en ? "Talent supply model" : "Mô hình nguồn tuyển", talentSupplyLabel(job.talent_supply_model)],
              [en ? "Approved date" : "Ngày duyệt", job.approved_date ? readableDate(job.approved_date, locale) : null],
              [en ? "Closed date" : "Ngày đóng", job.closed_date ? readableDate(job.closed_date, locale) : null],
              [en ? "Expected onboarding date" : "Ngày onboard dự kiến", job.expected_onboard_date ? readableDate(job.expected_onboard_date, locale) : null],
            ].map(([label, value]) => <div className={styles.jobFact} key={label}><dt>{label}</dt><dd>{value === null || value === undefined || value === "" ? <span className={styles.notProvided}>{en ? "Not provided" : "Chưa cung cấp"}</span> : value}</dd></div>)}
          </dl>
          <details className={styles.moreFields}><summary>{en ? "Show more fields" : "Hiện thêm thông tin"}</summary><dl className={styles.jobFacts}>
            <div className={styles.jobFact}><dt>{en ? "New joiner channel" : "Kênh tuyển người mới"}</dt><dd>{job.new_joiner_channel || <span className={styles.notProvided}>{en ? "Not provided" : "Chưa cung cấp"}</span>}</dd></div>
          </dl></details>
        </details>
        <details className={`${styles.jobCard} ${styles.skillCard}`}>
          <summary><Award size={19}/><span>{en ? "Skill profile" : "Hồ sơ kỹ năng"}</span><small>{en ? "5 fields" : "5 trường"}</small></summary>
          <dl className={styles.jobFacts}>
            {[
              ["Domain", job.domain], [en ? "Skill" : "Kỹ năng", job.skill_name],
              [en ? "Skill classification" : "Phân loại kỹ năng", job.skill_classification],
              [en ? "Talent scarcity" : "Độ khan hiếm nhân lực", job.talent_scarcity],
              [en ? "Remarks" : "Ghi chú", job.remarks],
            ].map(([label, value]) => <div className={styles.jobFact} key={label}><dt>{label}</dt><dd>{value || <span className={styles.notProvided}>{en ? "Not provided" : "Chưa cung cấp"}</span>}</dd></div>)}
          </dl>
        </details>
      </div>
    </section>}
    {tab === "analysis" && canViewAnalysis && <section className={`${styles.aux} ${styles.analysisPage}`} aria-label={en ? "Recruitment Analysis" : "Phân tích tuyển dụng"}>
      <div className={styles.sectionHead}><div><h2>{en ? "Recruitment Analysis" : "Phân tích tuyển dụng"}</h2><p>{en ? "Recruitment activity for this Job during the selected period. These figures are period activity, not current requisition status or headcount." : "Hoạt động tuyển dụng của Job này trong kỳ đã chọn. Số liệu phản ánh hoạt động trong kỳ, không phải trạng thái requisition hoặc headcount hiện tại."}</p></div></div>
      <BoschJobInterviewReport key={`${job.id}:analysis`} jobId={job.id} view="analysis" onAccessLost={onAccessLost || NOOP_ACCESS}/>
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

