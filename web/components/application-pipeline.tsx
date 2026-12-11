"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Maximize2 } from "lucide-react";
import { readViewState, writeViewState } from "@/lib/view-state";
import { useDismiss } from "@/lib/use-dismiss";
import type { Job } from "@/lib/policy";
import {
  applicationDetail,
  currentInterviewRounds,
  interviewApplication,
  jobOverview,
  moveApplicationBack,
  listApplications,
  screenApplication,
  searchApplications,
  type Application,
  type ApplicationDetail,
  type ApplicationInterviewRound,
  type ApplicationStage,
} from "@/lib/applications";
import { ApiError } from "@/lib/supabase";
import { listOfferBoard, moveApplicationToOffer, type OfferBoardItem } from "@/lib/offers";
import ManualCandidateForm from "./manual-candidate-form";
import AiMatchPanel from "./ai-match-panel";
import { listJobAiScores } from "@/lib/ai-match";
import { listJobExperience } from "@/lib/job-experience";
import CandidateActionsMenu from "./candidate-actions-menu";
import RejectionMailDialog from "./rejection-mail-dialog";
import CandidateNoticeBar from "./candidate-notice-bar";
import { listOfferHistory, offerHistoryText, type OfferHistory } from "@/lib/offer-history";
import { filledCount, listApplicationStates, outcomeError, statusView, stopCounts, stopGroupLabel, STOP_GROUPS, type ApplicationState } from "@/lib/application-outcomes";
import { CandidateFeedbackRound, useCandidateInterviewRounds } from "./candidate-interview-progress";
import HomeWorkDialog, { type DialogInterview } from "./home-work-dialog";
import CandidateEditForm from "./candidate-edit-form";
import PipelineCandidateProfile from "./pipeline-candidate-profile";
import PipelineCandidateNotes from "./pipeline-candidate-notes";
import ApplicationDetailsHeader from "./application-details-header";
import ApplicationDetailsFeedback from "./application-details-feedback";
import { useLanguage } from "./language";
import styles from "./bosch-v2-pipeline.module.css";
import detailsStyles from "./application-details.module.css";

const PAGE_SIZE = 25;
const PIPELINE_STAGES = ["NEW", "SCREEN", "INTERVIEW", "HIRED", "REJECTED"] as const;
const NEXT_STAGE: Record<string, "SCREEN" | "INTERVIEW" | "OFFER" | undefined> = { NEW: "SCREEN", SCREEN: "INTERVIEW", INTERVIEW: "OFFER" };
const PREVIOUS_STAGE: Record<string, "NEW" | "SCREEN" | undefined> = { SCREEN: "NEW", INTERVIEW: "SCREEN" };
const candidateTabs = ["overview", "profile", "feedback", "notes"] as const;
const stageBadges: Record<string, string> = {
  NEW: styles.badgeNew, SCREEN: styles.badgeScreen, INTERVIEW: styles.badgeInterview,
  OFFER: styles.badgeOffer, HIRED: styles.badgeHired, REJECTED: styles.badgeRejected,
};
type TransitionStage = "NEW" | "SCREEN" | "INTERVIEW" | "OFFER";
type State = "loading" | "ready" | "empty" | "forbidden" | "error";
type CandidateTab = (typeof candidateTabs)[number];
type PipelineFilter = ApplicationStage | "OFFER";

function message(error: unknown, en = false) {
  return error instanceof Error ? error.message : en ? "Could not load the data. Please try again." : "Chưa tải được dữ liệu. Bạn thử lại nhé.";
}


export default function ApplicationPipeline({ job, viewerId, onSessionLost, canViewOffers = false, canManageApplications = false, onSelectionChange, onInviteInterview, restoreLastView = false }: { job: Job; restoreLastView?: boolean; viewerId?: string; onSessionLost: () => void; canViewOffers?: boolean; canManageApplications?: boolean; onSelectionChange?: (application: Application | null) => void; onInviteInterview?: (application: Application) => void }) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const copy = en ? {
    pipeline: "Hiring Pipeline", counts: "Candidate counts by stage", jobPipeline: "Pipeline for this job", candidates: "Candidates", addCandidate: "Add candidate to job", searchCandidates: "Search candidates in this job…", candidatesLabel: "Search candidates in this job", pageCount: (count: number) => `${count} applications on this page`, offerCount: (count: number) => `${count} offers`, filterStage: (stage: string) => `Filter candidates by ${stage}`, clearFilter: "Show all stages", filteredBy: (stage: string) => `Showing ${stage} candidates`, noStageResults: "No candidates in this stage.",
    readOnly: "Only an Admin or a TA assigned to this job can move candidates between stages.", loading: "Loading candidates…", loadingStages: "Loading stage totals…", forbidden: "No access. This job’s data has been removed from the screen.", retry: "Try again", loadOffer: "Could not load offer data:", noCandidates: "No candidates yet", noCandidatesBody: "There are no results for this job.", retryMove: "Try moving again", selectAll: "Select all visible candidates", candidate: "Candidate", stage: "Stage", round: "Interview round", matching: "Match", experience: "Experience", source: "Source", emptyPage: "No candidates on this page.", overview: "Candidate overview", selectCandidate: "Select a candidate to see their profile, interview feedback and notes.", tabs: "Candidate details", overviewTab: "Overview", profile: "Profile", interviewProgressTab: "Interview progress", notes: "Notes", close: "Close candidate details", disabledReadonly: "You can view this pipeline, but only an Admin or an assigned TA can move candidates between stages.", disabledSelect: "Select a candidate to continue.", disabledStage: "Only active candidates in New, Screening or Interview can move between stages.", moveActions: "Candidate stage actions", stageLabel: (value: string) => value === "NEW" ? "New" : value === "SCREEN" ? "Screening" : value === "INTERVIEW" ? "Interview" : value === "HIRED" ? "Hired" : value === "OFFER" ? "Offer" : value === "REJECTED" ? "Rejected" : value,
    previous: (value: string) => `Move back to ${value}`, next: (value: string) => `Move to ${value}`, retryRequest: (value: string) => `Retry request: ${value}`, firstPage: "You’re on the first page", prevPage: "Previous page", nextPage: "Next page", lastPage: "There are no more pages", page: (n: number) => `Page ${n}`, processing: "Saving…", confirm: (name: string, direction: string, value: string) => `Move ${name} ${direction} ${value}?`,
  } : {
    pipeline: "Tiến độ tuyển dụng", counts: "Số hồ sơ theo giai đoạn", jobPipeline: "Pipeline của vị trí này", candidates: "Ứng viên", addCandidate: "Thêm ứng viên vào vị trí", searchCandidates: "Tìm ứng viên trong vị trí này…", candidatesLabel: "Tìm ứng viên trong vị trí này", pageCount: (count: number) => `${count} hồ sơ ở trang này`, offerCount: (count: number) => `${count} hồ sơ Offer`, filterStage: (stage: string) => `Lọc ứng viên theo vòng ${stage}`, clearFilter: "Hiện tất cả vòng", filteredBy: (stage: string) => `Đang hiển thị ứng viên ở vòng ${stage}`, noStageResults: "Không có ứng viên trong vòng này.",
    readOnly: "Chỉ Admin hoặc TA được phân công vào vị trí này mới có thể chuyển ứng viên giữa các vòng.", loading: "Đang tải ứng viên…", loadingStages: "Đang tải số liệu vòng…", forbidden: "Không có quyền truy cập. Dữ liệu của vị trí này đã được ẩn.", retry: "Thử lại", loadOffer: "Chưa tải được dữ liệu Offer:", noCandidates: "Chưa có ứng viên", noCandidatesBody: "Chưa có kết quả trong phạm vi vị trí này.", retryMove: "Thử chuyển lại", selectAll: "Chọn tất cả ứng viên đang hiển thị", candidate: "Ứng viên", stage: "Vòng tuyển dụng", round: "Vòng phỏng vấn", matching: "Độ phù hợp", experience: "Kinh nghiệm", source: "Nguồn", emptyPage: "Không có ứng viên ở trang này.", overview: "Tổng quan ứng viên", selectCandidate: "Chọn một ứng viên để xem hồ sơ, feedback phỏng vấn và ghi chú.", tabs: "Thông tin ứng viên", overviewTab: "Tổng quan", profile: "Hồ sơ", interviewProgressTab: "Tiến độ phỏng vấn", notes: "Ghi chú", close: "Đóng chi tiết ứng viên", disabledReadonly: "Bạn có thể xem Pipeline; chỉ Admin hoặc TA được phân công mới có thể chuyển ứng viên giữa các vòng.", disabledSelect: "Chọn một ứng viên để tiếp tục.", disabledStage: "Chỉ có thể chuyển hồ sơ đang xử lý ở vòng Mới ứng tuyển, Sơ loại hoặc Phỏng vấn.", moveActions: "Thao tác chuyển vòng ứng viên", stageLabel: (value: string) => value === "NEW" ? "Mới ứng tuyển" : value === "SCREEN" ? "Sơ loại" : value === "INTERVIEW" ? "Phỏng vấn" : value === "HIRED" ? "Đã tuyển" : value === "OFFER" ? "Offer" : value === "REJECTED" ? "Từ chối" : value,
    previous: (value: string) => `Chuyển về ${value}`, next: (value: string) => `Chuyển sang ${value}`, retryRequest: (value: string) => `Gửi lại yêu cầu: ${value}`, firstPage: "Đang ở trang đầu", prevPage: "Trang trước", nextPage: "Trang sau", lastPage: "Không còn trang sau", page: (n: number) => `Trang ${n}`, processing: "Đang lưu…", confirm: (name: string, direction: string, value: string) => `Chuyển ${name} ${direction} ${value}?`,
  };
  const [items, setItems] = useState<Application[]>([]);
  const [offerItems, setOfferItems] = useState<OfferBoardItem[]>([]);
  const [pipelineMetrics, setPipelineMetrics] = useState(job.metrics);
  const [offerError, setOfferError] = useState("");
  const [rounds, setRounds] = useState<Map<string, ApplicationInterviewRound> | null>(null);
  const [roundsError, setRoundsError] = useState(false);
  const [states, setStates] = useState<ApplicationState[] | null>(null);
  const [outcomeNotice, setOutcomeNotice] = useState("");
  const stateById = useMemo(() => new Map((states ?? []).map((row) => [row.application_id, row])), [states]);
  const headcount = Math.max(1, Number((job as { headcount?: number | null }).headcount ?? 1));
  const filled = states ? filledCount(states) : 0;
  const stillActive = states ? states.filter((s) => s.status === "ACTIVE" && ["NEW", "SCREEN", "INTERVIEW"].includes(s.stage) && s.offer_status !== "ACCEPTED").length : 0;
  const jobLocked = job.status && job.status !== "OPEN" ? (en ? "This Job is not open: stage moves, interviews and offers are locked. You can still reject or mark withdrawn." : "Job không ở trạng thái Đang tuyển: khóa chuyển vòng, phỏng vấn và offer. Vẫn loại hoặc ghi nhận rút được.") : undefined;
  const [closingRest, setClosingRest] = useState(false);
  const [noticeVersion, setNoticeVersion] = useState(0);
  // Peter 11/12: candidates whose approved offer ended without a hire are flagged "Từng được offer" (no salary/level).
  const [offerHistory, setOfferHistory] = useState<Map<string, OfferHistory[]>>(new Map());
  useEffect(() => { let live = true; void listOfferHistory(job.id).then((m) => { if (live) setOfferHistory(m); }); return () => { live = false; }; }, [job.id, states]);
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState<PipelineFilter | null>(null);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Application | null>(null);
  const [detail, setDetail] = useState<ApplicationDetail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [candidateTab, setCandidateTab] = useState<CandidateTab>("overview");
  const [applicationDetailsOpen, setApplicationDetailsOpen] = useState(false);
  const [addCandidateOpen, setAddCandidateOpen] = useState(false);
  // AI CV↔JD scores for the "Độ phù hợp" column; missing until the AI SQL/Edge function exist.
  const [aiScores, setAiScores] = useState<Map<string, number>>(() => new Map());
  useEffect(() => {
    let current = true;
    setAiScores(new Map());
    listJobAiScores(job.id).then(({ scores }) => { if (current) setAiScores(new Map(scores.map((row) => [row.application_id, row.score]))); })
      .catch(() => { /* Column stays "—"; the snapshot shows the real error. */ });
    return () => { current = false; };
  }, [job.id]);
  const [experience, setExperience] = useState<Map<string, number>>(() => new Map());
  useEffect(() => {
    let current = true;
    listJobExperience(job.id).then((map) => { if (current) setExperience(map); }).catch(() => { /* Column stays "—". */ });
    return () => { current = false; };
  }, [job.id, items]);
  const syncExperience = useCallback((applicationId: string, years: number | null) => setExperience((current) => {
    if ((current.get(applicationId) ?? null) === years) return current;
    const next = new Map(current);
    if (years == null) next.delete(applicationId); else next.set(applicationId, years);
    return next;
  }), []);
  const addCandidateRef = useRef<HTMLDetailsElement>(null);
  // Peter 2026-12-09: "Add candidate" closes on Esc, and on an outside click while the form is still empty.
  useDismiss(addCandidateOpen, [addCandidateRef], () => {
    const form = addCandidateRef.current;
    const typed = Array.from(form?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea") || [])
      .some((field) => field.value.trim() !== "");
    if (form && !typed) form.open = false;
  }, { escape: false });
  useDismiss(addCandidateOpen, [addCandidateRef], () => { if (addCandidateRef.current) addCandidateRef.current.open = false; }, { outside: false });
  const applicationDetails = applicationDetailsOpen && !!selected;
  const expandButton = useRef<HTMLButtonElement>(null);
  const applicationHeading = useRef<HTMLHeadingElement>(null);
  const pipelinePosition = useRef<{ left: number; top: number; snapshotTop: number } | null>(null);
  const snapshotBodyId = useId();
  // Only a page reload brings back the last open candidate; opening the Job again from the app starts on the clean pipeline (Peter 2026-12-09).
  const [restoreFromReload] = useState(() => !restoreLastView
    ? { applicationId: null as string | null, tab: "overview" as CandidateTab | "interview" }
    : readViewState<{ applicationId: string | null; tab: CandidateTab | "interview" }>(`ats-v2:pipeline-view:${job.id}`, { applicationId: null, tab: "overview" }));
  const restoreCandidateView = useRef(restoreFromReload);
  const candidateViewRestored = useRef(false);
  const [editingCandidate, setEditingCandidate] = useState(false);
  const [savedCandidate, setSavedCandidate] = useState(false);
  const [transitionRequestId, setTransitionRequestId] = useState<string | null>(null);
  const [transitionRequestTarget, setTransitionRequestTarget] = useState<TransitionStage | null>(null);
  const [failedTransition, setFailedTransition] = useState<{ application: Application; targetStage: TransitionStage; message: string } | null>(null);
  const [transitionBusy, setTransitionBusy] = useState(false);
  const transitionRequestIds = useRef(new Map<string, string>());
  const listTicket = useRef(0);
  const detailTicket = useRef(0);
  const selectedId = useRef<string | null>(null);
  const detailScroll = useRef<HTMLDivElement>(null);
  const [feedbackDialog, setFeedbackDialog] = useState<{ round: DialogInterview & { application_id: string }; readOnly: boolean }>();
  const [feedbackRevision, setFeedbackRevision] = useState(0);
  const candidateInterviews = useCandidateInterviewRounds({
    applicationId: detail?.application.application_id ?? "",
    jobId: job.id,
    includeHistory: candidateTab === "feedback",
    revision: feedbackRevision,
    onSessionLost,
  });
  const openRoundFeedback = (round: DialogInterview & { application_id: string }, readOnly: boolean) =>
    setFeedbackDialog({ round, readOnly });

  const load = useCallback(async (nextOffset = offset, nextQuery = query, nextStage = stageFilter) => {
    const ticket = ++listTicket.current;
    setState("loading");
    setError("");
    setOfferError("");
    setRounds(null);
    setRoundsError(false);
    try {
      const [result, offerResult] = await Promise.all([
        nextQuery.trim()
          ? searchApplications(job.id, nextQuery.trim(), PAGE_SIZE, nextOffset, nextStage === "OFFER" ? null : nextStage)
          : listApplications(job.id, PAGE_SIZE, nextOffset, nextStage === "OFFER" ? null : nextStage),
        canViewOffers
          ? listOfferBoard(job.id).catch((cause): Error => cause instanceof Error ? cause : new Error("Không tải được dữ liệu Offer."))
          : Promise.resolve({ applications: [] as OfferBoardItem[] }),
      ]);
      if (ticket !== listTicket.current) return;
      setItems(result.applications);
      if (offerResult instanceof Error) {
        setOfferItems([]);
        setOfferError(message(offerResult, en) || message(null, en));
        if (offerResult instanceof ApiError && offerResult.status === 401) onSessionLost();
      } else {
        setOfferItems(offerResult.applications);
        setOfferError("");
      }
      const offerCount = offerResult instanceof Error ? 0 : offerResult.applications.length;
      setState(result.applications.length || offerCount ? "ready" : "empty");
      const applicationIds = [...result.applications, ...(offerResult instanceof Error ? [] : offerResult.applications.map(({ application }) => application))]
        .map(({ application_id }) => application_id);
      void listApplicationStates(job.id).then((rows) => {
        if (ticket === listTicket.current) setStates(rows);
      }).catch(() => { if (ticket === listTicket.current) setStates(null); });
      void currentInterviewRounds(job.id, applicationIds).then((current) => {
        if (ticket === listTicket.current) setRounds(current);
      }).catch((cause: unknown) => {
        if (ticket !== listTicket.current) return;
        if (cause instanceof ApiError && cause.status === 401) onSessionLost();
        setRoundsError(true);
      });
    } catch (cause) {
      if (ticket !== listTicket.current) return;
      const apiError = cause instanceof ApiError ? cause : undefined;
      setItems([]);
      setOfferItems([]);
      setOfferError("");
      if (apiError?.status === 401) onSessionLost();
      if (apiError?.status === 403) {
        detailTicket.current += 1;
        selectedId.current = null;
        setSelected(null);
        onSelectionChange?.(null);
        setDetail(null);
        setFeedbackDialog(undefined);
        setApplicationDetailsOpen(false);
        setState("forbidden");
      } else setState("error");
      setError(message(cause, en));
    }
  }, [job.id, offset, query, stageFilter, onSessionLost, canViewOffers, en, onSelectionChange]);

  useEffect(() => {
    // The search effect below performs the first load too, avoiding two initial requests.
    return () => { listTicket.current += 1; detailTicket.current += 1; };
    // A job switch must immediately discard the prior scope, before a new request resolves.
  }, [job.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setStageFilter(null);
    setQuery("");
    setOffset(0);
    setPipelineMetrics(job.metrics);
  }, [job.id, job.metrics]);

  useEffect(() => {
    // Changing the search scope invalidates the selected record and any in-flight detail read.
    // This prevents a previous Application from looking like a match for the new query.
    detailTicket.current += 1;
    selectedId.current = null;
    setApplicationDetailsOpen(false);
    setSelected(null);
    onSelectionChange?.(null);
    setDetail(null);
    setFeedbackDialog(undefined);
    setEditingCandidate(false);
    setSavedCandidate(false);
    setDetailError("");
    setDetailLoading(false);
    setTransitionRequestId(null);
    setTransitionRequestTarget(null);
    const timer = window.setTimeout(() => {
      setOffset(0);
      void load(0, query, stageFilter);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query, stageFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  const listLoaded = state === "ready" || state === "empty";
  const offerStageUnavailable = canViewOffers && (!listLoaded || !!offerError);
  const filteredStageUnavailable = offerStageUnavailable && (stageFilter === "INTERVIEW" || stageFilter === "OFFER");

  const stages = useMemo(() => {
    const grouped = items.reduce<Record<string, Application[]>>((all, application) => {
      (all[application.stage] ??= []).push(application);
      return all;
    }, {});
    // These are the persisted Application stages in the backend; unknown future stages remain visible.
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const scopedOffers = offerStageUnavailable || !canViewOffers ? [] : offerItems;
    const offeredApplicationIds = new Set(scopedOffers.map((offer) => offer.application_id));
    const matchedApplicationIds = new Set(items.map((item) => item.application_id));
    const visibleOffers = scopedOffers.filter(({ application_id, application }) =>
      !normalizedQuery || matchedApplicationIds.has(application_id) ||
      application.candidate_name.toLocaleLowerCase().includes(normalizedQuery)
    );
    const stages = ["NEW", "SCREEN", "INTERVIEW", ...(canViewOffers ? ["OFFER"] : []), "HIRED", "REJECTED", ...Object.keys(grouped).filter((stage) => !PIPELINE_STAGES.includes(stage as typeof PIPELINE_STAGES[number]))];
    return stages.map((stage): [string, Application[]] => {
      if (stage === "OFFER") return [stage, visibleOffers.map((offer) => offer.application)];
      if (stage === "INTERVIEW" && offerStageUnavailable) return [stage, []];
      return [stage, (grouped[stage] ?? []).filter((application) => !offeredApplicationIds.has(application.application_id))];
    });
  }, [items, offerItems, canViewOffers, offerStageUnavailable, query]);
  const visibleStages = stageFilter ? stages.filter(([stage]) => stage === stageFilter) : stages;

  const openDetail = useCallback(async (application: Application, restoredTab?: CandidateTab | "interview") => {
    const ticket = ++detailTicket.current;
    if (selectedId.current !== application.application_id) setApplicationDetailsOpen(false);
    setSelected(application);
    onSelectionChange?.(application);
    selectedId.current = application.application_id;
    setDetail(null);
    setFeedbackDialog(undefined);
    setCandidateTab(restoredTab === "interview" ? "feedback" : restoredTab && candidateTabs.includes(restoredTab) ? restoredTab : "overview");
    if (detailScroll.current) detailScroll.current.scrollTop = 0;
    setEditingCandidate(false);
    setSavedCandidate(false);
    setDetailError("");
    setTransitionRequestId(null);
    setTransitionRequestTarget(null);
    setDetailLoading(true);
    try {
      const result = await applicationDetail(job.id, application.application_id);
      if (ticket !== detailTicket.current) return;
      if (result.application.application_id !== application.application_id) {
        throw new Error(en ? "Could not load the selected application." : "Chưa tải được hồ sơ đã chọn.");
      }
      const updated = application.stage === "OFFER" && result.application.stage === "INTERVIEW" && result.application.status === "ACTIVE"
        ? { ...result.application, stage: "OFFER" }
        : result.application;
      setDetail({ ...result, application: updated });
      setSelected(updated);
      onSelectionChange?.(updated);
    } catch (cause) {
      if (ticket !== detailTicket.current) return;
      const apiError = cause instanceof ApiError ? cause : undefined;
      if (apiError?.status === 401) onSessionLost();
      if (apiError?.status === 403) {
        transitionRequestIds.current.clear();
        setTransitionRequestId(null);
        setTransitionRequestTarget(null);
        setFailedTransition(null);
        setItems([]);
        setDetail(null);
        setSelected(null);
        selectedId.current = null;
        setState("forbidden");
      }
      setDetailError(message(cause, en));
    } finally {
      if (ticket === detailTicket.current) setDetailLoading(false);
    }
  }, [job.id, onSessionLost, onSelectionChange, en]);

  useEffect(() => {
    if (candidateViewRestored.current || !listLoaded || offerStageUnavailable) return;
    candidateViewRestored.current = true;
    const saved = restoreCandidateView.current;
    const application = saved.applicationId ? stages.flatMap(([, applications]) => applications).find((item) => item.application_id === saved.applicationId) : undefined;
    if (application) void openDetail(application, saved.tab);
  }, [listLoaded, offerStageUnavailable, stages, openDetail]);

  useEffect(() => {
    if (!candidateViewRestored.current) return;
    writeViewState(`ats-v2:pipeline-view:${job.id}`, { applicationId: selected?.application_id || null, tab: candidateTab });
  }, [job.id, selected?.application_id, candidateTab]);

  async function refreshPipelineMetrics() {
    try {
      const result = await jobOverview();
      const metrics = result.jobs.find((row) => row.job_id === job.id);
      if (metrics) setPipelineMetrics(metrics);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onSessionLost();
    }
  }

  async function moveApplication(application: Application, targetStage: TransitionStage) {
    if (!canManageApplications) return;
    const isForward = NEXT_STAGE[application.stage] === targetStage;
    const isBackward = PREVIOUS_STAGE[application.stage] === targetStage;
    if (transitionBusy || (!isForward && !isBackward) || application.status !== "ACTIVE") return;
    const requestKey = `${application.application_id}:${targetStage}`;
    const existingRequestId = transitionRequestIds.current.get(requestKey);
    const requestId = existingRequestId ?? crypto.randomUUID();
    if (!existingRequestId && !window.confirm(copy.confirm(application.candidate_name, isBackward ? (en ? "back to" : "về") : (en ? "to" : "sang"), copy.stageLabel(targetStage)))) return;
    transitionRequestIds.current.set(requestKey, requestId);
    if (selectedId.current === application.application_id) {
      setTransitionRequestId(requestId);
      setTransitionRequestTarget(targetStage);
    }
    setTransitionBusy(true);
    setFailedTransition(null);
    try {
      if (isBackward) await moveApplicationBack(application.application_id, targetStage as "NEW" | "SCREEN", requestId);
      else if (targetStage === "SCREEN") await screenApplication(application.application_id, requestId);
      else if (targetStage === "OFFER") await moveApplicationToOffer(application.application_id, requestId);
      else await interviewApplication(application.application_id, requestId);
      transitionRequestIds.current.delete(requestKey);
      setPipelineMetrics((current) => {
        if (!current) return current;
        const next = { ...current };
        if (targetStage === "OFFER") {
          if (typeof next.offer_count === "number") next.offer_count += 1;
        } else {
          const sourceKey = application.stage === "NEW" ? "new_count" : application.stage === "SCREEN" ? "screening_count" : application.stage === "INTERVIEW" ? "interview_count" : null;
          const targetKey = targetStage === "NEW" ? "new_count" : targetStage === "SCREEN" ? "screening_count" : targetStage === "INTERVIEW" ? "interview_count" : null;
          if (sourceKey && sourceKey !== targetKey) next[sourceKey] = Math.max(0, next[sourceKey] - 1);
          if (targetKey && sourceKey !== targetKey) next[targetKey] += 1;
        }
        return next;
      });
      await refreshPipelineMetrics();
      if (selectedId.current === application.application_id) {
        setTransitionRequestId(null);
        setTransitionRequestTarget(null);
        await openDetail(targetStage === "OFFER" ? { ...application, stage: "OFFER" } : application, applicationDetails ? candidateTab : undefined);
      }
      if (targetStage === "OFFER" && !applicationDetails) {
        if (stageFilter === "OFFER") await load(0, query, "OFFER");
        else setStageFilter("OFFER");
      } else {
        await load(offset, query);
      }
    } catch (cause) {
      const apiError = cause instanceof ApiError ? cause : undefined;
      if (apiError?.status === 401 || apiError?.status === 403) {
        transitionRequestIds.current.clear();
        setTransitionRequestId(null);
        setTransitionRequestTarget(null);
        setFailedTransition(null);
        setItems([]);
        setDetail(null);
        setDetailError("");
        setSelected(null);
        selectedId.current = null;
        if (apiError.status === 401) {
          setState("error");
          setError(message(cause, en));
          onSessionLost();
        } else {
          setState("forbidden");
        }
        return;
      }
      setFailedTransition({ application, targetStage, message: message(cause, en) });
      if (selectedId.current === application.application_id) {
        setTransitionRequestId(requestId);
        setTransitionRequestTarget(targetStage);
      }
    } finally {
      setTransitionBusy(false);
    }
  }

  const nextStage = selected ? NEXT_STAGE[selected.stage] : undefined;
  function offerBlock(s: ApplicationState | undefined): string | undefined {
    if (!s) return undefined;
    if (filled >= headcount) return en ? "Headcount filled (incl. accepted offers)" : "Job đã đủ HC (tính cả người đã nhận offer)";
    if (!s.interview_round || s.next_interview_at) return en ? "Finish at least one interview round first" : "Cần phỏng vấn xong ít nhất 1 vòng";
    return undefined;
  }
  const previousStage = selected ? PREVIOUS_STAGE[selected.stage] : undefined;

  const refreshAfterCandidateCreated = useCallback(async () => {
    setQuery("");
    setStageFilter(null);
    setOffset(0);
    await refreshPipelineMetrics();
    await load(0, "", null);
  }, [load]);

  function candidateSaved(application: Application, name: string) {
    if (selectedId.current !== application.application_id) return;
    const updated = { ...application, candidate_name: name };
    setSelected(updated);
    setDetail((current) => current && { ...current, application: updated });
    setEditingCandidate(false);
    setSavedCandidate(true);
    onSelectionChange?.(updated);
    void load();
  }

  function openCandidateTab(tab: CandidateTab) {
    if (tab === candidateTab) return;
    setCandidateTab(tab);
    setEditingCandidate(false);
    if (detailScroll.current) detailScroll.current.scrollTop = 0;
  }

  function openApplicationDetails() {
    pipelinePosition.current = { left: window.scrollX, top: window.scrollY, snapshotTop: detailScroll.current?.scrollTop ?? 0 };
    setApplicationDetailsOpen(true);
  }

  useLayoutEffect(() => {
    const position = pipelinePosition.current;
    if (!position) return;
    const page = document.scrollingElement;
    if (applicationDetails) {
      page?.scrollTo({ left: 0, top: 0, behavior: "instant" });
      applicationHeading.current?.focus({ preventScroll: true });
    } else {
      pipelinePosition.current = null;
      if (detailScroll.current) detailScroll.current.scrollTop = position.snapshotTop;
      page?.scrollTo({ left: position.left, top: position.top, behavior: "instant" });
      expandButton.current?.focus({ preventScroll: true });
    }
  }, [applicationDetails]);

  const visibleCandidateCount = visibleStages.reduce((total, [, applications]) => total + applications.length, 0);
  const rawInterviewTotal = pipelineMetrics?.interview_count;
  const offerTotal = pipelineMetrics?.offer_count;
  const interviewTotal = rawInterviewTotal == null || (canViewOffers && offerTotal == null) ? undefined
    : Math.max(0, rawInterviewTotal - (canViewOffers ? offerTotal! : 0));
  const filteredTotal = stageFilter === "OFFER" ? offerTotal
    : stageFilter === "NEW" ? pipelineMetrics?.new_count
    : stageFilter === "SCREEN" ? pipelineMetrics?.screening_count
    : stageFilter === "INTERVIEW" ? interviewTotal
    : stageFilter === "HIRED" ? pipelineMetrics?.hired_count
    : stageFilter === "REJECTED" ? pipelineMetrics?.rejected_count
    : pipelineMetrics?.total_candidates;
  const MatchHeading = applicationDetails ? "h2" : "h3";

  // Esc closes the candidate snapshot (and steps back from full Application Details), unless typing.
  useEffect(() => {
    if (!selected || editingCandidate) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], dialog, [role='dialog'], [role='menu']")) return;
      if (document.querySelector("dialog[open], [role='dialog'][aria-modal='true']")) return;
      if (applicationDetailsOpen) { setApplicationDetailsOpen(false); return; }
      detailTicket.current += 1; selectedId.current = null; setSelected(null); onSelectionChange?.(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selected, editingCandidate, applicationDetailsOpen, onSelectionChange]);
  const moveStage = selected && canManageApplications && !editingCandidate && <CandidateActionsMenu
      key={selected.application_id + selected.stage + selected.status}
      application={{ ...selected, offer_status: stateById.get(selected.application_id)?.offer_status ?? null }} en={en} busy={transitionBusy} jobLocked={jobLocked}
      next={nextStage ? { blocked: nextStage === "OFFER" ? offerBlock(stateById.get(selected.application_id)) : undefined, stage: nextStage, label: transitionRequestTarget === nextStage ? `${copy.retryMove} ${copy.stageLabel(nextStage)}` : copy.next(copy.stageLabel(nextStage)), hint: nextStage === "OFFER" ? (en ? "Start an offer proposal" : "Tạo đề xuất offer") : (en ? "Move one stage forward" : "Chuyển tiếp một vòng") } : undefined}
      previous={previousStage ? { stage: previousStage, label: copy.previous(copy.stageLabel(previousStage)), hint: en ? "Move one stage back" : "Đưa hồ sơ lùi một vòng" } : undefined}
      onMove={(stage) => void moveApplication(selected, stage as TransitionStage)}
      onInvite={onInviteInterview ? () => onInviteInterview(selected) : undefined}
      onEdit={detail ? () => { openCandidateTab("profile"); setEditingCandidate(true); setSavedCandidate(false); } : undefined}
      onChanged={(text) => {
        setOutcomeNotice(text);
        detailTicket.current += 1; selectedId.current = null; setSelected(null); onSelectionChange?.(null);
        void refreshPipelineMetrics(); void load(); setNoticeVersion((v) => v + 1);
      }}/>;

  return <section className={applicationDetails ? undefined : styles.root} data-application-details={applicationDetails || undefined}
    aria-label={applicationDetails ? undefined : `${copy.pipeline} ${job.title}`}>
    <div className={styles.mainColumn} hidden={applicationDetails}>
    <div className={styles.summary}>
      <div className={styles.summaryHeader}>
        <h2>{copy.pipeline} <span aria-hidden="true" title={en ? "Stage totals come from the preloaded Job overview." : "Tổng số từng vòng lấy từ thống kê Job đã tải sẵn."}>ⓘ</span></h2>
        <span className={styles.summaryScope}>{copy.jobPipeline}</span>
      </div>
      <div className={styles.stageSummary} data-offers={canViewOffers} style={{ ["--stage-cols" as string]: canViewOffers ? 6 : 5 }} role="group" aria-label={copy.counts}>
        {(["NEW", "SCREEN", "INTERVIEW", "OFFER", "HIRED"] as const).filter((stage) => stage !== "OFFER" || canViewOffers).map((stage) => {
          const total = stage === "NEW" ? pipelineMetrics?.new_count : stage === "SCREEN" ? pipelineMetrics?.screening_count : stage === "INTERVIEW" ? interviewTotal : stage === "OFFER" ? offerTotal : stage === "HIRED" ? pipelineMetrics?.hired_count : undefined;
          const active = stageFilter === stage;
          const countUnavailable = total == null;
          const countLabel = countUnavailable ? (en ? "Unavailable" : "Chưa có số liệu") : (en ? "Overall" : "Tổng số");
          return <button type="button" aria-pressed={active} aria-label={copy.filterStage(copy.stageLabel(stage))} title={copy.filterStage(copy.stageLabel(stage))} className={`${styles.stageCell} ${stage === "INTERVIEW" && !stageFilter ? styles.stageHighlight : ""} ${active ? styles.stageSelected : ""}`} key={stage} onClick={() => setStageFilter((current) => current === stage ? null : stage)}>
            <span>{copy.stageLabel(stage)}</span>
            <strong>{total ?? "—"}</strong>
            <small>{countLabel}</small>
          </button>;
        })}
        {(() => {
          const counts = states ? stopCounts(states) : null;
          const total = counts ? STOP_GROUPS.reduce((n, g) => n + (g === "OFFER_DECLINED" ? 0 : counts[g]), 0) : pipelineMetrics?.rejected_count;
          const withdrew = counts?.WITHDRAWN ?? 0, rejected = total == null ? null : total - withdrew;
          const breakdown = counts ? STOP_GROUPS.filter((g) => g !== "OFFER_DECLINED" && counts[g] > 0).map((g) => `${stopGroupLabel(g, en)}: ${counts[g]}`).join("\n") : "";
          const active = stageFilter === "REJECTED";
          return <button type="button" aria-pressed={active} className={`${styles.stageCell} ${styles.stageStopped} ${active ? styles.stageSelected : ""}`}
            title={breakdown || (en ? "Rejected or withdrew" : "Bị loại hoặc ứng viên rút")} aria-label={copy.filterStage(en ? "Stopped" : "Đã dừng")}
            onClick={() => setStageFilter((current) => current === "REJECTED" ? null : "REJECTED")}>
            <span>{en ? "Stopped" : "Đã dừng"}</span>
            <strong>{total ?? "—"}</strong>
            <small>{rejected == null ? (en ? "Overall" : "Tổng số") : <>{en ? "Rejected" : "Loại"} <b>{rejected}</b> · {en ? "Withdrew" : "Rút"} <b>{withdrew}</b></>}</small>
          </button>;
        })()}
      </div>
    </div>
    <div className={styles.listSection}>
    <div className={styles.toolbar}>
      <h2 className={styles.tableHeading}>{copy.candidates} ({filteredStageUnavailable || (stageFilter && filteredTotal == null) ? "—" : filteredTotal ?? visibleCandidateCount})</h2>
      {stageFilter && <><span className={styles.filterStatus} role="status">{copy.filteredBy(copy.stageLabel(stageFilter))}</span><button type="button" className={styles.actionSecondary} onClick={() => setStageFilter(null)}>{copy.clearFilter}</button></>}
      {canManageApplications && (state === "loading" || state === "ready" || state === "empty" || state === "error") && <details ref={addCandidateRef} className={styles.disclosure} onToggle={(event) => setAddCandidateOpen(event.currentTarget.open)}><summary><span aria-hidden="true">＋</span> {copy.addCandidate}</summary><ManualCandidateForm job={job} onCreated={refreshAfterCandidateCreated} onSessionLost={onSessionLost} /></details>}
      <label className={styles.search}><span aria-hidden="true">⌕</span><input aria-label={copy.candidatesLabel} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={en ? "Search candidates…" : "Tìm ứng viên…"} /></label>
      {state === "ready" && !filteredStageUnavailable && <span className={styles.muted}>{stageFilter === "OFFER" ? copy.offerCount(visibleCandidateCount) : copy.pageCount(visibleCandidateCount)}</span>}
    </div>
    {!canManageApplications && <div className={styles.notice} role="status">{copy.readOnly}</div>}
    {canManageApplications && <CandidateNoticeBar jobId={job.id} en={en} version={noticeVersion}
      filledLine={states && stillActive > 0 && (job.status === "CLOSED" || filled >= headcount) ? <>
        <span>{en ? `This Job is filled (${filled}/${headcount}) but ${stillActive} candidates are still in progress.` : `Job đã đủ người (${filled}/${headcount}) nhưng còn ${stillActive} ứng viên đang xử lý.`}</span>
        <button type="button" className={styles.retry} disabled={closingRest} onClick={() => setClosingRest(true)}>{closingRest ? (en ? "Closing…" : "Đang đóng…") : (en ? "Close all as Position filled" : "Đóng tất cả: Đã tuyển đủ")}</button>
      </> : null}/>}
    {closingRest&&<RejectionMailDialog en={en} job={{id:job.id,title:job.title}} onCancel={()=>setClosingRest(false)} onDone={message=>{setClosingRest(false);setOutcomeNotice(message);void refreshPipelineMetrics();void load();setNoticeVersion(v=>v+1);}}/>}
    {outcomeNotice && <div className={styles.notice} role="status">{outcomeNotice}<button type="button" className={styles.retry} onClick={() => setOutcomeNotice("")}>{en ? "Dismiss" : "Đóng"}</button></div>}
    {state === "loading" && <p className={styles.loadingStatus} role="status" aria-live="polite"><span className={styles.loadingSpinner} aria-hidden="true" />{copy.loading}</p>}
    {state === "forbidden" && <div className={`${styles.notice} ${styles.error}`} role="alert">{copy.forbidden}</div>}
    {state === "error" && <div className={`${styles.notice} ${styles.error}`} role="alert">{error}<button className={styles.retry} onClick={() => void load()}>{copy.retry}</button></div>}
    {offerError && canViewOffers && <div className={`${styles.notice} ${styles.error}`} role="alert">{copy.loadOffer} {offerError}<button className={styles.retry} onClick={() => void load()}>{copy.retry}</button></div>}
    {state === "empty" && !offerError && !stageFilter && <div className={styles.empty}><h3>{copy.noCandidates}</h3><p>{copy.noCandidatesBody}</p></div>}
    {failedTransition && <div className={`${styles.notice} ${styles.error}`} role="alert"><strong>{failedTransition.application.candidate_name}</strong>: <span>{failedTransition.message}</span><button className={styles.retry} aria-label={copy.retryRequest(copy.stageLabel(failedTransition.targetStage))} onClick={() => void moveApplication(failedTransition.application, failedTransition.targetStage)}>{copy.retryMove} {copy.stageLabel(failedTransition.targetStage)}</button></div>}
    {(state === "loading" || state === "ready" || state === "empty") && <div className={styles.scroll}>
      <table className={styles.table}>
        <colgroup><col className={styles.checkCol}/><col className={styles.candidateCol}/><col className={styles.stageCol}/><col className={styles.roundCol}/><col className={styles.matchCol}/><col className={styles.experienceCol}/><col className={styles.sourceCol}/></colgroup>
        <thead><tr><th><input type="checkbox" aria-label={copy.selectAll} checked={false} onChange={() => { /* Bulk mutations intentionally unavailable. */ }} disabled /></th><th>{copy.candidate}</th><th>{copy.stage}</th><th title={states ? (en ? "Status" : "Trạng thái") : copy.round}>{states ? (en ? "Status" : "Trạng thái") : copy.round}</th><th>{copy.matching}</th><th>{copy.experience}</th><th>{copy.source}</th></tr></thead>
        <tbody>
          {state === "loading" ? Array.from({ length: 5 }, (_, index) => <tr key={`loading:${index}`} className={styles.loadingRow} aria-hidden="true">
            <td><span className={`${styles.loadingBar} ${styles.loadingCheck}`} /></td>
            <td><span className={`${styles.loadingBar} ${styles.loadingCandidate}`} /></td>
            <td><span className={`${styles.loadingBar} ${styles.loadingBadge}`} /></td>
            <td><span className={`${styles.loadingBar} ${styles.loadingRound}`} /></td>
            <td><span className={`${styles.loadingBar} ${styles.loadingShort}`} /></td>
            <td><span className={`${styles.loadingBar} ${styles.loadingShort}`} /></td>
            <td><span className={`${styles.loadingBar} ${styles.loadingSource}`} /></td>
          </tr>) : visibleStages.flatMap(([stage, applications]) => applications.map((application) => {
            const round = rounds?.get(application.application_id);
            const appState = stateById.get(application.application_id);
            const view = appState ? statusView(appState, en) : null;
            return (
            <tr key={`${stage}:${application.application_id}`} className={selected?.application_id === application.application_id ? styles.selected : ""}>
              <td><input type="checkbox" aria-label={`Select ${application.candidate_name}`} checked={selected?.application_id === application.application_id} onChange={() => void openDetail(application)}/></td>
              <td><button className={styles.candidateLink} type="button" title={application.candidate_name} onClick={() => void openDetail(application)}>{application.candidate_name}</button>
                {offerHistory.has(application.application_id) && <span className={styles.offeredTag}
                  title={(en ? "Previously offered: " : "Từng được offer: ") + offerHistory.get(application.application_id)!.map((h) => offerHistoryText(h, en)).join("; ")}>{en ? "Offered before" : "Từng offer"}</span>}</td>
              <td><span className={`${styles.stageBadge} ${stageBadges[stage] ?? ""}`}>{copy.stageLabel(stage)}</span></td>
              {view ? <td><span className={`${styles.statusPill} ${styles[`tone_${view.tone}`] ?? ""}`} title={view.sub}>{view.label}</span></td> :
              <td className={round ? undefined : styles.emptyValue} title={roundsError ? (en ? "Could not load interview rounds" : "Chưa tải được vòng phỏng vấn") : undefined}>
                {round ? <>
                  <span>{en ? "Round" : "Vòng"} {round.round_number}</span>
                  <small className={styles.roundStatus}>{round.interview_status === "COMPLETED"
                    ? (en ? "Completed" : "Đã hoàn tất") : (en ? "Scheduled" : "Đã lên lịch")}</small>
                </> : roundsError ? (en ? "Unavailable" : "Chưa tải được") : rounds ? "—" : "…"}
              </td>}
              {aiScores.has(application.application_id)
                ? <td title={en ? "AI match score (CV vs JD)" : "Điểm phù hợp AI (CV so với JD)"}><strong className={styles.matchScore}>{aiScores.get(application.application_id)}%</strong></td>
                : <td className={styles.emptyValue} title={en ? "Not assessed by AI yet" : "Chưa đánh giá bằng AI"}>—</td>}
              {experience.has(application.application_id)
                ? <td>{experience.get(application.application_id)} {en ? "yrs" : "năm"}</td>
                : <td className={styles.emptyValue} title={en ? "No experience in the profile yet" : "Hồ sơ chưa có kinh nghiệm"}>—</td>}
              <td><span className={styles.sourceText} title={application.source || "—"}>{application.source || "—"}</span></td>
            </tr>
          ); }))}
        </tbody>
      </table>
      {!filteredStageUnavailable && (stageFilter ? !visibleStages.some(([, applications]) => applications.length > 0) : !items.length && !offerItems.length) && <p className={styles.empty}>{stageFilter ? copy.noStageResults : copy.emptyPage}</p>}
    </div>}
    {state === "ready" && stageFilter !== "OFFER" && <div className={styles.pagination}><button className={styles.actionSecondary} disabled={offset === 0} title={offset === 0 ? copy.firstPage : copy.prevPage} onClick={() => { const next = Math.max(0, offset - PAGE_SIZE); setOffset(next); void load(next, query); }}>{copy.prevPage}</button><span>{copy.page(offset / PAGE_SIZE + 1)}</span><button className={styles.actionSecondary} disabled={items.length < PAGE_SIZE} title={items.length < PAGE_SIZE ? copy.lastPage : copy.nextPage} onClick={() => { const next = offset + PAGE_SIZE; setOffset(next); void load(next, query); }}>{copy.nextPage}</button></div>}
    </div>
    </div>
    {!selected && <aside className={`${styles.side} ${styles.placeholder}`} aria-label={copy.overview}><div className={styles.sideInner}><h2>{copy.overview}</h2><p>{copy.selectCandidate}</p></div></aside>}
    {selected && <aside className={applicationDetails ? `${styles.applicationPage} ${detailsStyles.page}` : `${styles.side} ${styles.snapshot}`}
      role={applicationDetails ? "region" : undefined}
      aria-label={applicationDetails ? (en ? "Application Details" : "Chi tiết hồ sơ") : (en ? "Candidate snapshot" : "Chi tiết ứng viên")}>
      {applicationDetails ? <ApplicationDetailsHeader name={selected.candidate_name} job={job}
        stage={copy.stageLabel(selected.stage)} stageStyle={`${styles.stageBadge} ${stageBadges[selected.stage] ?? ""}`}
        headingRef={applicationHeading} en={en} onBack={() => setApplicationDetailsOpen(false)} actions={moveStage}/>
      : <div className={styles.snapshotHeader}>
      <div className={styles.profileHead}>
        <div><h2>{selected.candidate_name}</h2></div>
        <div className={styles.profileActions}>
          <button ref={expandButton} type="button" className={styles.close}
            aria-label={en ? "Expand snapshot" : "Mở rộng Snapshot"}
            title={en ? "Open Application Details" : "Mở chi tiết hồ sơ"} onClick={openApplicationDetails}>
            <Maximize2 size={15} aria-hidden="true"/>
          </button>
          <button type="button" className={styles.close} aria-label={copy.close} onClick={() => { detailTicket.current += 1; selectedId.current = null; setSelected(null); onSelectionChange?.(null); }}>×</button>
        </div>
      </div>
      <div className={styles.snapshotMeta}>
        <span>{job.title} · {copy.stageLabel(selected.stage)}</span>
        {moveStage}
      </div>
      </div>}
      <div className={applicationDetails ? detailsStyles.body : styles.snapshotBody} id={snapshotBodyId} ref={detailScroll}>
      {!applicationDetails && detail && candidateInterviews.latest && <CandidateFeedbackRound featured round={candidateInterviews.latest}
        reviews={candidateInterviews.feedback[candidateInterviews.latest.id]} viewerId={viewerId} en={en} onOpen={openRoundFeedback}/>}
      {!applicationDetails && detail && candidateInterviews.failed && candidateTab !== "feedback" && <p className={styles.profileMuted}>
        {en ? "Could not load interview feedback." : "Chưa tải được feedback phỏng vấn."}
        <button type="button" className={styles.feedbackLink} onClick={() => setFeedbackRevision((value) => value + 1)}>{copy.retry}</button>
      </p>}
      <nav className={applicationDetails ? detailsStyles.tabs : styles.profileTabs} aria-label={copy.tabs}>
        {([ ["overview", copy.overviewTab], ["profile", copy.profile], ["feedback", "Feedback"], ["notes", copy.notes] ] as const).map(([tab, label]) =>
          <button key={tab} type="button" className={candidateTab === tab ? styles.active : undefined}
            aria-current={candidateTab === tab ? "page" : undefined} onClick={() => openCandidateTab(tab)}>{label}</button>)}
      </nav>
      {detailLoading && <p role="status">{en ? "Loading details…" : "Đang tải chi tiết…"}</p>}
      {detailError && <div className={`${styles.notice} ${styles.error}`} role="alert">{detailError}<button className={styles.retry} onClick={() => void openDetail(selected, candidateTab)}>{copy.retry}</button></div>}
      {savedCandidate && <p role="status">{en ? "Candidate profile saved." : "Đã lưu hồ sơ ứng viên."}</p>}
      {detail && candidateTab === "feedback" && (applicationDetails
        ? <ApplicationDetailsFeedback key={detail.application.application_id} data={candidateInterviews}
          viewerId={viewerId} en={en} onWrite={(round) => openRoundFeedback(round, false)}
          onManage={(round) => openRoundFeedback(round, true)}
          onRetry={() => setFeedbackRevision((value) => value + 1)}/>
        : <section className={`${styles.profileCard} ${styles.feedbackHistory}`} aria-label={en ? "Interview rounds" : "Các vòng phỏng vấn"}>
        <h3>{en ? "Interview rounds" : "Các vòng phỏng vấn"}</h3>
        {candidateInterviews.failed ? <p>{en ? "Could not load interview rounds." : "Chưa tải được các vòng phỏng vấn."}
          <button type="button" className={styles.feedbackLink} onClick={() => setFeedbackRevision((value) => value + 1)}>{copy.retry}</button>
        </p> : !candidateInterviews.rounds ? <p role="status">{en ? "Loading interview rounds…" : "Đang tải các vòng phỏng vấn…"}</p>
          : !candidateInterviews.rounds.length ? <p>{en ? "No interviews scheduled or completed yet." : "Chưa có buổi phỏng vấn được lên lịch hoặc hoàn tất."}</p>
            : candidateInterviews.rounds.map((round) => <CandidateFeedbackRound key={round.id} round={round} en={en} viewerId={viewerId}
              reviews={candidateInterviews.feedback[round.id]} onOpen={openRoundFeedback}/>)}
      </section>)}
      {detail && candidateTab === "profile" && (
        canManageApplications && editingCandidate ? <CandidateEditForm
          key={detail.application.application_id} candidateId={detail.application.candidate_id} applicationId={detail.application.application_id}
          jobId={job.id} en={en} onSessionLost={onSessionLost} onClose={() => setEditingCandidate(false)}
          onSave={(name) => candidateSaved(detail.application, name)} />
          : <PipelineCandidateProfile key={detail.application.application_id}
            candidateId={detail.application.candidate_id} jobId={job.id}
            applicationId={detail.application.application_id} canFillWithAi={canManageApplications}
            fullPage={applicationDetails} en={en} onSessionLost={onSessionLost}
            onExperience={(years) => syncExperience(detail.application.application_id, years)} />
      )}
      {detail && candidateTab === "overview" && <AiMatchPanel key={detail.application.application_id}
        applicationId={detail.application.application_id} candidateName={detail.application.candidate_name} jobTitle={job.title}
        en={en} heading={MatchHeading} onSessionLost={onSessionLost}
        onScored={(id, score) => setAiScores((current) => new Map(current).set(id, score))} />}
      {detail && candidateTab === "notes" && <PipelineCandidateNotes key={detail.application.application_id} jobId={job.id}
        applicationId={detail.application.application_id} outcome={canManageApplications ? stateById.get(detail.application.application_id) : undefined} offerHistory={offerHistory.get(detail.application.application_id)} fullPage={applicationDetails} en={en} onSessionLost={onSessionLost} />}
      </div>
    </aside>}
    {feedbackDialog && feedbackDialog.round.application_id === detail?.application.application_id && viewerId &&
      <HomeWorkDialog key={feedbackDialog.round.id} interview={feedbackDialog.round}
        readOnly={feedbackDialog.readOnly} userId={viewerId} en={en} onAccessLost={onSessionLost}
        onClose={() => setFeedbackDialog(undefined)} onChanged={() => setFeedbackRevision((value) => value + 1)}/>}
  </section>;
}
