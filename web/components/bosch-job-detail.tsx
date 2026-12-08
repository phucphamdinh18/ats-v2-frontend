"use client";

import { cloneElement, isValidElement, useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { readViewState, writeViewState } from "@/lib/view-state";
import { useLanguage } from "./language";
import JobTeamAccess, { JobTeamDirectory } from "./job-team-access";
import BoschOffersWorkspace from "./bosch-offers-workspace";
import BoschJobInterviews from "./bosch-job-interviews";
import BoschInterviewTemplates from "./bosch-interview-templates";
import BoschJobInterviewReport from "./bosch-job-interview-report";
import PipelineWeekly from "./pipeline-weekly";
import BoschJobActivity from "./bosch-job-activity";
import OfferProposalActivity from "./offer-proposal-activity";
import JobDetailsOverview from "./job-details-overview";
import { JobApprovalPanel } from "./job-approval";
import type { Job } from "@/lib/policy";
import { CalendarDays, Layers3, MapPin, Pencil, Target } from "lucide-react";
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
  /** Called after a Job approval request changes (to reload the approved date). */
  onApprovalChanged?: () => void;
};
const tabs = [
  { id: "pipeline", en: "Pipeline", vi: "Pipeline" },
  { id: "details", en: "Job Details", vi: "Chi tiết Job" },
  { id: "interviews", en: "Interviews", vi: "Phỏng vấn" },
  { id: "offers", en: "Offers", vi: "Offers" },
  { id: "team", en: "Team & Access", vi: "Nhóm & Quyền" },
  { id: "activity", en: "Activity", vi: "Hoạt động" },
] as const;
type Tab = (typeof tabs)[number]["id"];
const savedTabs = [...tabs.map(({ id }) => id), "templates", "analysis"] as const;
const NOOP_ACCESS = () => {};
function readableDate(value: string | null | undefined, locale: "vi" | "en") {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { day: "2-digit", month: "short", year: "numeric" }).format(parsed) : "—";
}

/** New composition only; no API/stage/role changes. */
export default function BoschJobDetail({ job, viewerId, onBack, onEdit, canViewOffers, canAdmin, onAccessLost, roles = [], membershipLoadFailed = false, canManageApplications = false, onApprovalChanged, children }: Props) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const canViewAnalysis = canAdmin || canManageApplications;
  const canReadTeam = canManageApplications || roles.some(role => ["TA_RECRUITER", "HIRING_MANAGER", "INTERVIEWER", "OFFER_APPROVER"].includes(role));
  const [pipelineView, setPipelineView] = useState<"overview" | "weekly">(() => {
    const saved = readViewState<string>(`ats-v2:job-detail-tab:${job.id}`, "pipeline", savedTabs);
    return saved === "analysis" && canViewAnalysis ? "weekly" : readViewState<"overview" | "weekly">(`ats-v2:job-pipeline-view:${job.id}`, "overview", ["overview", "weekly"]);
  });
  const [requestedTab, setTab] = useState<Tab>(() => {
    const saved = readViewState<Tab | "templates" | "analysis">(`ats-v2:job-detail-tab:${job.id}`, "pipeline", savedTabs);
    return saved === "templates" ? "interviews" : saved === "analysis" ? "pipeline" : saved;
  });
  const tab = requestedTab === "offers" && !canViewOffers ? "pipeline" : requestedTab;
  const showWeekly = pipelineView === "weekly" && canViewAnalysis;
  const [interviewView, setInterviewView] = useState<InterviewView>(() => readViewState<InterviewView>(`ats-v2:job-interview-view:${job.id}`, "calendar", ["calendar", "candidate-email", "feedback"]));
  const [activityView, setActivityView] = useState<"applications" | "offers">("applications");
  const [activityOfferId, setActivityOfferId] = useState<string>();
  const openOfferActivity = (offerId: string) => {
    setActivityOfferId(offerId);
    setActivityView("offers");
    setTab("activity");
  };
  const [selectedApplication, setSelectedApplication] = useState<Application | null>(null);
  const [initialBookingApplicationId, setInitialBookingApplicationId] = useState<string | undefined>();
  useEffect(() => { writeViewState(`ats-v2:job-detail-tab:${job.id}`, tab); }, [job.id, tab]);
  useEffect(() => { writeViewState(`ats-v2:job-interview-view:${job.id}`, interviewView); }, [job.id, interviewView]);
  useEffect(() => { writeViewState(`ats-v2:job-pipeline-view:${job.id}`, pipelineView); }, [job.id, pipelineView]);
  const rootRef = useRef<HTMLElement | null>(null);
  const onPipelineSelection = useCallback((application: Application | null) => setSelectedApplication(application), []);
  const pipelineChildren = isValidElement(children)
    ? cloneElement(children as ReactElement<{ onSelectionChange?: (application: Application | null) => void; onInviteInterview?: (application: Application) => void }>,
      { onSelectionChange: onPipelineSelection, onInviteInterview: canManageApplications ? inviteCandidate : undefined })
    : children;
  function inviteCandidate(application: Application) {
    if (!canManageApplications || application.status !== "ACTIVE" || application.stage !== "INTERVIEW") return;
    setInitialBookingApplicationId(application.application_id);
    setTab("interviews");
  }
  return <section ref={rootRef} className={`${styles.root} ${tab === "pipeline" && !showWeekly ? styles.pipelineLayout : ""}`} aria-label={`${en ? "Job detail" : "Chi tiết Job"}: ${job.title}`}>
    <div className={styles.crumb}><button type="button" aria-label={en ? "Back to Jobs Overview" : "Quay lại Bảng Master"} onClick={onBack}>{en ? "Jobs" : "Vị trí tuyển dụng"}</button></div>
    <div className={styles.titleRow}>
      <h1>{job.title}</h1>
      <span className={[styles.status, job.status === "OPEN" ? styles.statusOpen : ""].filter(Boolean).join(" ")}>{job.status === "OPEN" ? (en ? "Open" : "Đang tuyển") : job.status === "DRAFT" ? (en ? "Draft" : "Bản nháp") : job.status}</span>
      {canAdmin && onEdit && <div className={styles.actions}>
        <button type="button" className={styles.jobActionsTrigger} onClick={() => onEdit(job)}><Pencil size={16} aria-hidden="true"/>{en ? "Edit Job" : "Sửa Job"}</button>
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
    {tab === "pipeline" && <div className={styles.content}>
      {canViewAnalysis && <div className={`${styles.interviewViews} ${styles.pipelineViews}`} role="tablist" aria-label={en ? "Pipeline views" : "Chế độ xem Pipeline"}>
        <button type="button" role="tab" aria-selected={!showWeekly} className={!showWeekly ? styles.interviewViewActive : ""} onClick={() => setPipelineView("overview")}>Hiring pipeline</button>
        <button type="button" role="tab" aria-selected={showWeekly} className={showWeekly ? styles.interviewViewActive : ""} onClick={() => setPipelineView("weekly")}>{en ? "Weekly report" : "Báo cáo tuần"}</button>
      </div>}
      {showWeekly ? <PipelineWeekly jobId={job.id} en={en}/> : pipelineChildren}
    </div>}
    {tab === "details" && <JobDetailsOverview job={job} en={en} canViewOffers={canViewOffers}
      onEdit={canAdmin && onEdit ? () => onEdit(job) : undefined}
      onOpen={(target) => setTab(target)}
      approval={<JobApprovalPanel job={job} canRequest={canAdmin || canManageApplications} onChanged={onApprovalChanged}/>}/>}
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

