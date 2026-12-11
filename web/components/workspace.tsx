"use client";
import { useDismiss } from "@/lib/use-dismiss";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, getClient } from "@/lib/supabase";
import { authRedirect, canManageApplicationStages, canReview, RequestGate, type Job, type JobMembership } from "@/lib/policy";
import { useLanguage } from "./language";
import Icon from "./icon";
import LoadingState from "./loading-state";
import ApplicationPipeline from "./application-pipeline";
import BoschJobDetail from "./bosch-job-detail";
import { JobApprovalInbox } from "./job-approval";
import { jobFunnel, type JobFunnel } from "@/lib/job-workflow";
import BoschJobsMaster from "./bosch-jobs-master";
import BoschHomeDashboard from "./bosch-home-dashboard";
import styles from "./bosch-v2-shell.module.css";
import BoschModuleLayout from "./bosch-module-layout";
import { jobOverview } from "@/lib/applications";
import TalentPool from "./talent-pool";
import RecruitmentOperations from "./recruitment-operations";
import HiringDashboard from "./hiring-dashboard";
import AdminConsole from "./admin-console";
import AdminUserAccess from "./admin-user-access";
import AtsNotificationCenter from "./ats-notification-center";
import JobEdit from "./job-edit";
import { format, friendlyError, jobStatusLabel, roleLabel } from "@/lib/i18n";

type WorkspaceTab = "home" | "jobs" | "talent" | "reports" | "users";

function readSavedWorkspaceTab(userId: string, roles: string[]): WorkspaceTab {
  try {
    const saved = window.sessionStorage.getItem(`ats-v2:last-workspace-tab:${userId}`);
    const validTabs: WorkspaceTab[] = ["home", "jobs", "talent", "reports", "users"];
    let restored: WorkspaceTab = validTabs.includes(saved as WorkspaceTab) ? saved as WorkspaceTab : "jobs";
    if (
      (restored === "talent" && !canReview(roles)) ||
      (restored === "users" && !roles.includes("ADMIN"))
    ) restored = "jobs";
    return restored;
  } catch {
    return "jobs";
  }
}


type SavedWorkspaceView = { selectedJobId?: string; jobView?: "master" | "pipeline"; search?: string; status?: string };
function readSavedWorkspaceView(userId: string): SavedWorkspaceView {
  try {
    const value = JSON.parse(window.sessionStorage.getItem("ats-v2:last-workspace-view:" + userId) || "{}") as SavedWorkspaceView;
    return value && typeof value === "object" ? value : {};
  } catch { return {}; }
}

type Access = {
  userId: string;
  email: string;
  roles: string[];
  active: boolean;
  jobs: Job[];
  memberships: JobMembership[];
  membershipLoadFailed: boolean;
};
export default function Workspace() {
  const { t, locale, setLocale } = useLanguage();
  const [guideOpen, setGuideOpen] = useState(false);
  const [access, setAccess] = useState<Access | null>(null);
  const [workspaceReadyUser, setWorkspaceReadyUser] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [localLoginVisible, setLocalLoginVisible] = useState(false);
  const [localLoginOpen, setLocalLoginOpen] = useState(false);
  const [localEmail, setLocalEmail] = useState("");
  const [localPassword, setLocalPassword] = useState("");
  const [error, setError] = useState("");
  const [deletingJob, setDeletingJob] = useState(false);
  const deleteJobLock = useRef(false);
  const [accessRequestStatus, setAccessRequestStatus] = useState<"ACTIVE" | "PENDING" | "REJECTED" | "DISABLED" | null>(null);
  const [accessRequestBusy, setAccessRequestBusy] = useState(false);
  const [calendarConnectionNotice, setCalendarConnectionNotice] = useState("");
  const [tab, setTab] = useState<WorkspaceTab>("jobs");
  const [homeSourceVersion, setHomeSourceVersion] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [jobView, setJobView] = useState<"master" | "pipeline" | "create" | "edit">("master");
  // Tab to open a Job on, when a shortcut needs one (e.g. Home "Open Job to assign" -> Team & Access). Default: Pipeline.
  const [jobDetailTab, setJobDetailTab] = useState<"team" | undefined>();
  // Job whose detail was open when the page was reloaded (F5): only it reopens on its last tab/candidate.
  const [reloadJobId, setReloadJobId] = useState<string | null>(null);
  const gate = useRef(new RequestGate());
  const loginStarted = useRef(false);
  const globalSearchRef = useRef<HTMLInputElement>(null);
  const globalSearchContainerRef = useRef<HTMLDivElement>(null);
  const authUser = useRef<string | null>(null);
  const workspaceHydratedUser = useRef<string | null>(null);
  useEffect(() => {
    const isLoopback = ["localhost", "127.0.0.1", "::1"].includes(
      window.location.hostname,
    );
    setLocalLoginVisible(process.env.NODE_ENV === "development" && isLoopback);
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("calendar_connection");
    if (!result) return;
    const messages: Record<string, { vi: string; en: string }> = {
      denied: { vi: "Bạn chưa cấp quyền Google Calendar.", en: "Google Calendar permission was not granted." },
      scope_missing: { vi: "Google chưa cấp quyền xem lịch rảnh/bận. Hãy thử kết nối lại trong Lịch nội bộ.", en: "Google did not grant availability access. Reconnect from Internal calendar." },
      event_scope_missing: { vi: "Google chưa cấp quyền tạo sự kiện. Hãy mở Lịch nội bộ và chọn Cấp quyền tạo sự kiện.", en: "Google did not grant event creation access. Open Internal calendar and select Grant event creation access." },
      refresh_token_missing: { vi: "Google chưa cấp quyền dùng lại kết nối. Hãy thử kết nối lại trong Lịch nội bộ.", en: "Google did not grant a reusable connection. Reconnect from Internal calendar." },
      email_mismatch: { vi: "Email Google phải trùng email dùng để đăng nhập ATS.", en: "Connect the Google account that matches your ATS login email." },
      state_expired: { vi: "Yêu cầu kết nối đã hết hạn. Hãy thử lại.", en: "The connection request expired. Please try again." },
      not_configured: { vi: "Kết nối Google chưa được cấu hình.", en: "Google Calendar connection is not configured." },
      failed: { vi: "Kết nối Google không thành công. Hãy thử lại.", en: "Google connection failed. Please try again." },
    };
    if (result !== "connected") {
      const message = messages[result];
      if (message) setCalendarConnectionNotice(locale === "en" ? message.en : message.vi);
    }
    url.searchParams.delete("calendar_connection");
    window.history.replaceState({}, document.title, url.toString());
  }, [locale]);
  const invalidate = useCallback(() => {
    gate.current.invalidate();
    setAccess(null);
    setWorkspaceReadyUser(null);
    setSelectedJob(null);
    setTab("jobs");
    setError("scopeChanged");
  }, []);
  const refresh = useCallback(async (quiet = false) => {
    const ticket = gate.current.next();
    if (!quiet) {
      setLoading(true);
      setAccess(null);
      setWorkspaceReadyUser(null);
    }
    setError("");
    try {
      const client = getClient();
      const {
        data: { session },
        error: sessionError,
      } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      if (!gate.current.current(ticket)) return;
      authUser.current = session?.user.id || null;
      if (!session) {
        workspaceHydratedUser.current = null;
        setWorkspaceReadyUser(null);
        setAccess(null);
        setAccessRequestStatus(null);
        return;
      }
      const request = await client.rpc("ats_request_access", { p_resubmit: false });
      if (request.error) throw request.error;
      const requestStatus = request.data?.status as "ACTIVE" | "PENDING" | "REJECTED" | "DISABLED";
      setAccessRequestStatus(requestStatus);
      if (requestStatus !== "ACTIVE") {
        setWorkspaceReadyUser(null);
        setAccess({ userId: session.user.id, email: session.user.email || "", active: false, roles: [], jobs: [], memberships: [], membershipLoadFailed: false });
        return;
      }
      const [profile, roles] = await Promise.all([
        client
          .from("app_users")
          .select("id,is_active")
          .eq("id", session.user.id)
          .maybeSingle(),
        client.from("user_roles").select("role").eq("user_id", session.user.id),
      ]);
      if (profile.error) throw profile.error;
      if (roles.error) throw roles.error;
      const active = profile.data?.is_active === true;
      const roleNames: string[] = active
        ? (roles.data || []).map((item) => item.role)
        : [];
      let jobs: Job[] = [];
      let memberships: JobMembership[] = [];
      let membershipLoadFailed = false;
      if (active && roleNames.length) {
        if (!roleNames.includes("ADMIN")) {
          const membershipResult = await client.from("job_memberships")
            .select("job_id,role")
            .eq("user_id", session.user.id);
          if (membershipResult.error) membershipLoadFailed = true;
          else memberships = (membershipResult.data || []) as JobMembership[];
        }
        const jobRows: Job[] = [];
        for (let offset = 0; ; offset += 100) {
          const result = await client.from("jobs")
            .select("id,job_code,title,status,business_unit,location,level,function_group,hiring_season,req_date,request_type,priority,replacement_for,headcount,section,talent_supply_model,approved_date,closed_date,hiring_group,sr_drive_url,years_of_experience,expected_onboard_date,domain,skill_name,skill_classification,talent_scarcity,remarks,target_level,new_joiner_channel,hrl_ta_partner,hiring_manager_name")
            .order("job_code").order("id").range(offset, offset + 99);
          if (result.error) throw result.error;
          if (!gate.current.current(ticket)) return;
          const page = (result.data || []) as Job[];
          if (offset && page.some(row => jobRows.some(old => old.id === row.id))) throw new Error("Không tải được đầy đủ danh sách Job. Vui lòng thử lại.");
          jobRows.push(...page);
          if (page.length < 100) break;
          if (offset >= 100000) throw new Error("Danh sách Job quá lớn để tải đầy đủ. Liên hệ quản trị viên.");
        }
        // SLA is no longer shown in the UI (Peter, 2026-12-06); the value is still loaded for data compatibility.
        const rules = await client.from("job_sla_rules")
          .select("level,function_group,hiring_season,target_workdays");
        if (rules.error) throw rules.error;
        // Job metrics are optional for limited roles such as Interviewer. A 403
        // from this secondary request must not clear a valid ATS session.
        let overviewJobs: Awaited<ReturnType<typeof jobOverview>>["jobs"] = [];
        try {
          overviewJobs = (await jobOverview()).jobs;
        } catch (cause) {
          if (!(cause instanceof ApiError) || cause.status !== 403) throw cause;
        }
        // Cumulative funnel (ever reached a stage), like the Excel report counts it. Optional: older databases lack it.
        let funnelRows: JobFunnel[] = [];
        try { funnelRows = await jobFunnel(); } catch { funnelRows = []; }
        const funnelByJob = new Map(funnelRows.map((row) => [row.job_id, row]));
        const metricsByJob = new Map(overviewJobs.map((row) => {
          const f = funnelByJob.get(row.job_id);
          return [row.job_id, f ? { ...row, ever_screen_count: Number(f.ever_screen), ever_interview_count: Number(f.ever_interview), ever_offer_count: Number(f.ever_offer), accepted_count: Number(f.accepted ?? 0), active_count: f.active == null ? undefined : Number(f.active) } : row];
        }));
        const byKey = new Map((rules.data || []).map((rule) =>
          [`${rule.level}:${rule.function_group}:${rule.hiring_season}`, rule.target_workdays],
        ));
        jobs = jobRows.map((job) => ({
          ...job,
          sla_target_workdays: job.level != null && job.function_group && job.hiring_season
            ? byKey.get(`${job.level}:${job.function_group}:${job.hiring_season}`) ?? null
            : null,
          metrics: metricsByJob.get(job.id),
        }));
      }
      if (gate.current.current(ticket)) {
        const restoreSavedView = active && workspaceHydratedUser.current !== session.user.id;
        const savedView = restoreSavedView ? readSavedWorkspaceView(session.user.id) : {};
        if (restoreSavedView) setTab(roleNames.length ? readSavedWorkspaceTab(session.user.id, roleNames) : "home");
        if (restoreSavedView) {
          setSearch(savedView.search || "");
          setStatus(savedView.status || "ALL");
          setJobView(savedView.jobView === "pipeline" ? "pipeline" : "master");
          setReloadJobId(savedView.jobView === "pipeline" ? savedView.selectedJobId || null : null);
        }
        setSelectedJob((current) =>
          jobs.find((job) => job.id === (restoreSavedView ? savedView.selectedJobId : current?.id)) ||
          jobs[0] || null,
        );
        if (active) {
          workspaceHydratedUser.current = session.user.id;
          // Do not let the persistence effect overwrite the saved route with
          // initial defaults before the saved nested view has been restored.
          setWorkspaceReadyUser(session.user.id);
        }
        setAccess({
          userId: session.user.id,
          email: session.user.email || "",
          active,
          roles: roleNames,
          jobs,
          memberships,
          membershipLoadFailed,
        });
      }
    } catch (err) {
      if (gate.current.current(ticket)) {
        if (!quiet) setAccess(null);
        setError(err instanceof Error ? err.message : "requestFailed");
      }
    } finally {
      if (gate.current.current(ticket)) setLoading(false);
    }
  }, []);
  const syncHomeSources = useCallback(async () => {
    await refresh(true);
    setHomeSourceVersion((version) => version + 1);
  }, [refresh]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cleanup = () => {};
    try {
      const { data } = getClient().auth.onAuthStateChange((event, session) => {
        // SIGNED_IN also fires when returning to a tab. Recheck permissions without
        // destroying an unchanged user's draft selection or unsaved review form.
        const nextUser = session?.user.id || null;
        if (event === "SIGNED_OUT" || (nextUser !== null && authUser.current !== null && nextUser !== authUser.current)) {
          setCalendarConnectionNotice("");
        }
        const quiet =
          nextUser !== null &&
          nextUser === authUser.current &&
          event !== "SIGNED_OUT";
        authUser.current = nextUser;
        gate.current.invalidate();
        if (!quiet) {
          setAccess(null);
          setLoading(true);
        }
        // Never await Supabase requests inside its auth storage lock.
        clearTimeout(timer);
        timer = setTimeout(() => void refresh(quiet), 0);
      });
      cleanup = () => data.subscription.unsubscribe();
      void refresh();
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
    return () => {
      gate.current.invalidate();
      clearTimeout(timer);
      cleanup();
    };
  }, [refresh]);
  async function login() {
    if (loginStarted.current) return;
    loginStarted.current = true;
    setAuthBusy(true);
    setError("");
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error("loginSlow")), 15000);
    });
    try {
      const redirectTo = authRedirect(
        window.location.origin,
        process.env.NEXT_PUBLIC_BASE_PATH || "",
        process.env.NEXT_PUBLIC_AUTH_REDIRECT_URL,
      );
      const { error } = await Promise.race([
        getClient().auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo, queryParams: { prompt: "select_account" } },
        }),
        expired,
      ]);
      if (error) throw error;
    } catch (err) {
      setError((err as Error).message);
      setAuthBusy(false);
    } finally {
      clearTimeout(timeout);
    }
  }
  async function logout() {
    setAuthBusy(true);
    gate.current.invalidate();
    setAccess(null);
    try {
      const { error } = await getClient().auth.signOut();
      if (error) throw error;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }
  async function localLogin() {
    const isLoopback = ["localhost", "127.0.0.1", "::1"].includes(
      window.location.hostname,
    );
    if (process.env.NODE_ENV !== "development" || !isLoopback) return;
    setAuthBusy(true);
    setError("");
    try {
      const { error } = await getClient().auth.signInWithPassword({
        email: localEmail.trim(),
        password: localPassword,
      });
      if (error) throw error;
    } catch (err) {
      setError(err instanceof Error ? err.message : "requestFailed");
    } finally {
      setAuthBusy(false);
    }
  }
  const allowed = access?.active;
  useEffect(() => {
    if (!access?.active || !access.userId || workspaceReadyUser !== access.userId) return;
    try {
      window.sessionStorage.setItem(`ats-v2:last-workspace-tab:${access.userId}`, tab);
      window.sessionStorage.setItem(`ats-v2:last-workspace-view:${access.userId}`, JSON.stringify({
        selectedJobId: selectedJob?.id || undefined,
        jobView: jobView === "pipeline" ? "pipeline" : "master",
        search,
        status,
      }));
    } catch {
      // Navigation still works when browser storage is unavailable.
    }
  }, [access?.active, access?.userId, workspaceReadyUser, tab, selectedJob?.id, jobView, search, status]);
  const jobs = useMemo(() => (access?.jobs || []).filter(
    (job) =>
      (status === "ALL" || job.status === status || (status === "ON_HOLD" && job.status === "PAUSED")) &&
      `${job.title} ${job.job_code || ""}`
        .toLocaleLowerCase(locale)
        .includes(search.toLocaleLowerCase(locale)),
  ), [access?.jobs, status, search, locale]);
  useEffect(() => {
    setSelectedJob((current) =>
      jobs.find((job) => job.id === current?.id) || jobs[0] || null,
    );
  }, [jobs]);
  const reviewAllowed = !!allowed && canReview(access.roles);
  const adminAllowed = !!allowed && access.roles.includes("ADMIN");
  const canDeleteJob = (job: Job) => adminAllowed || (!!allowed && !access?.membershipLoadFailed &&
    !!access?.memberships.some(m => m.job_id === job.id && m.role === "TA_RECRUITER"));
  async function deleteEmptyJob(job: Job) {
    if (!canDeleteJob(job) || deleteJobLock.current) return;
    const en = locale === "en";
    if (!window.confirm(en ? `Permanently delete "${job.title}"? Only Jobs without applications or protected history can be deleted.` : `Xóa vĩnh viễn "${job.title}"? Chỉ xóa được Job chưa có hồ sơ hoặc lịch sử nghiệp vụ cần bảo lưu.`)) return;
    deleteJobLock.current = true;
    setDeletingJob(true);
    try {
      const { error: failure } = await getClient().rpc("ats_delete_empty_job", { p_job_id: job.id });
      if (failure) throw failure;
      setAccess(current => current ? {...current, jobs: current.jobs.filter(j => j.id !== job.id), memberships: current.memberships.filter(m => m.job_id !== job.id)} : current);
      setSelectedJob(current => current?.id === job.id ? null : current);
      await syncHomeSources();
    } catch (cause) {
      const message = (cause as {message?:string})?.message || "";
      window.alert(message.includes("JOB_HAS_APPLICATIONS") || message.includes("JOB_HAS_HISTORY")
        ? (en ? "This Job has applications or protected history. Close or cancel it instead." : "Job đã có hồ sơ hoặc lịch sử nghiệp vụ. Hãy đóng hoặc hủy Job thay vì xóa.")
        : (en ? "Unable to delete Job. Refresh and check your access." : "Không thể xóa Job. Hãy tải lại và kiểm tra quyền."));
    } finally {
      deleteJobLock.current = false;
      setDeletingJob(false);
    }
  }
  const selectedJobMemberships = selectedJob
    ? access?.memberships.filter((membership) => membership.job_id === selectedJob.id) || []
    : [];
  const selectedJobRoles = selectedJobMemberships.map((membership) => membership.role);
  const canViewSelectedJobOffers = adminAllowed || selectedJobMemberships.some(
    (membership) => membership.role === "TA_RECRUITER" || membership.role === "OFFER_APPROVER",
  );
  useDismiss(guideOpen, [], () => setGuideOpen(false), { outside: false });
  useEffect(() => { if (tab !== "jobs" || jobView !== "pipeline") { setJobDetailTab(undefined); setReloadJobId(null); } }, [tab, jobView]);
  // A new screen starts at the top, not at the scroll position of the previous one.
  useEffect(() => { window.scrollTo({ top: 0, left: 0, behavior: "instant" }); }, [tab, jobView, selectedJob?.id]);
  // The guide lives on the Jobs tab: leaving the tab closes it.
  useEffect(() => { if (tab !== "jobs") setGuideOpen(false); }, [tab]);
  useEffect(() => {
    if (!globalSearchOpen) return;
    const frame = window.requestAnimationFrame(() => globalSearchRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [globalSearchOpen]);
  useEffect(() => {
    if (!globalSearchOpen) return;
    const handleOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !globalSearchContainerRef.current?.contains(event.target)) {
        setGlobalSearchOpen(false);
        setGlobalSearchQuery("");
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointer);
    return () => document.removeEventListener("pointerdown", handleOutsidePointer);
  }, [globalSearchOpen]);
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k") {
        event.preventDefault();
        setGlobalSearchOpen(true);
      }
      if (event.key === "Escape") {
        setGlobalSearchOpen(false);
        setGlobalSearchQuery("");
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);
  useEffect(() => {
    if (["create","edit"].includes(jobView) && !adminAllowed) setJobView("master");
    if (tab === "users" && !adminAllowed) setTab("jobs");
  }, [tab, jobView, adminAllowed, reviewAllowed]);
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const normalizedGlobalQuery = globalSearchQuery.trim().toLocaleLowerCase(locale);
  const globalNavMatches = [
    { label: "Home", description: locale === "en" ? "Recruitment overview" : "Tổng quan tuyển dụng", destination: "home" as const },
    { label: t.jobs, description: "Job Master & Hiring Pipeline", destination: "jobs" as const },
    { label: locale === "en" ? "Hiring dashboard" : "Dashboard tuyển dụng", description: locale === "en" ? "Hiring overview for CEO, Section Head, HRM" : "Tổng quan tuyển dụng cho CEO, Section Head, HRM", destination: "reports" as const },
    ...(reviewAllowed ? [
      { label: "Talent Pool", description: "Kho ứng viên đã duyệt", destination: "talent" as const },
    ] : []),
    ...(adminAllowed ? [
      { label: locale === "en" ? "ATS accounts" : "Tài khoản ATS", description: locale === "en" ? "Manage workspace access" : "Quản lý quyền truy cập toàn ATS", destination: "users" as const },
    ] : []),
  ].filter((item) => !normalizedGlobalQuery || `${item.label} ${item.description}`.toLocaleLowerCase(locale).includes(normalizedGlobalQuery));
  const globalJobMatches = (access?.jobs || []).filter((job) =>
    normalizedGlobalQuery && `${job.title} ${job.job_code || ""}`.toLocaleLowerCase(locale).includes(normalizedGlobalQuery),
  ).slice(0, 5);
  if (loading && !access) {
    return (
      <div className="auth-loading">
        <LoadingState label={t.loading} />
      </div>
    );
  }
  if (!access) {
    return (
      <main className="auth-screen">
        <header className="auth-header">
          <a className="auth-identity" href={`${basePath}/`} aria-label="Bosch ATS V2">
            <img src={`${basePath}/bosch-inspired-wordmark.svg`} alt="Bosch — Invented for life" width="180" height="60" />
            <span className="auth-identity-divider" aria-hidden="true" />
            <span><strong>ATS V2</strong><small>{locale === "en" ? "Daily recruitment overview" : "Tổng quan tuyển dụng hằng ngày"}</small></span>
          </a>
          <div className="auth-language">
            <Icon name="globe" size={17} />
            <select aria-label={t.language} value={locale} onChange={(event) => setLocale(event.target.value === "en" ? "en" : "vi")}>
              <option value="vi">Tiếng Việt</option><option value="en">English</option>
            </select>
          </div>
        </header>
        <section className="auth-brand-panel" aria-label={t.workspace}>
          <div className="auth-brand-content">
            <div className="auth-brand"><Icon name="jobs" size={21} /><span>{locale === "en" ? "RECRUITMENT WORKSPACE" : "KHÔNG GIAN TUYỂN DỤNG"}</span></div>
            <div className="auth-brand-copy">
              <span className="auth-kicker">{t.workspace}</span>
              <h1>{t.loginTitle}</h1>
              <p>{t.loginIntro}</p>
              <ul className="auth-capabilities">
                <li><Icon name="jobs" size={20} /><span>{locale === "en" ? "Jobs & candidates" : "Vị trí & ứng viên"}</span></li>
                <li><Icon name="clock" size={20} /><span>{locale === "en" ? "Interviews & feedback" : "Phỏng vấn & đánh giá"}</span></li>
                <li><Icon name="team" size={20} /><span>{locale === "en" ? "Tasks & approvals" : "Công việc & phê duyệt"}</span></li>
              </ul>
            </div>
            <div className="auth-brand-footer">
              <Icon name="shield" size={17} />
              <span>{t.securityNote}</span>
            </div>
          </div>
        </section>
        <section className="auth-main-panel">
          <div className="auth-login-content">
            <span className="auth-welcome-icon"><Icon name="team" size={25} /></span>
            <span className="auth-kicker">{t.loginEyebrow}</span>
            <h2>{locale === "vi" ? "Đăng nhập vào ATS V2" : "Sign in to ATS V2"}</h2>
            <p className="auth-login-subtitle">{locale === "en" ? "Your next step in hiring starts here." : "Bắt đầu ngày tuyển dụng của bạn tại đây."}</p>
            {error && (
              <div className="notice error auth-error" role="alert">
                <Icon name="help" />
                <span>{friendlyError(error, t)}</span>
                <button className="quiet" onClick={() => loginStarted.current ? window.location.reload() : void refresh()}>
                  {loginStarted.current ? t.reload : t.refreshAccess}
                </button>
              </div>
            )}
            <p className="auth-login-note">
              <Icon name="help" size={18} />
              <span>{t.loginNote}</span>
            </p>
            {localLoginVisible && localLoginOpen ? (
              <div className="local-login auth-local-login">
                <label>
                  {locale === "en" ? "Test email" : "Email thử nghiệm"}
                  <input type="email" autoComplete="username" value={localEmail} onChange={(event) => setLocalEmail(event.target.value)} placeholder="admin.test@example.invalid" />
                </label>
                <label>
                  {locale === "en" ? "Test password" : "Mật khẩu thử nghiệm"}
                  <input type="password" autoComplete="current-password" value={localPassword} onChange={(event) => setLocalPassword(event.target.value)} />
                </label>
                <button className="primary google-button" disabled={authBusy || !localEmail || !localPassword} onClick={() => void localLogin()}>
                  {authBusy ? (locale === "en" ? "Signing in…" : "Đang đăng nhập…") : (locale === "en" ? "Test sign in" : "Đăng nhập thử")}<Icon name="arrow" size={17} />
                </button>
                <button className="quiet auth-local-toggle" onClick={() => setLocalLoginOpen(false)}>Ẩn đăng nhập thử nghiệm</button>
              </div>
            ) : (
              <>
                <button className="primary auth-google-button" disabled={authBusy || !!error} onClick={login}>
                  <span className="google-mark" aria-hidden="true">G</span>
                  {authBusy ? t.signingIn : t.signIn}
                </button>
                {localLoginVisible && <button className="quiet auth-local-toggle" onClick={() => setLocalLoginOpen(true)}>Mở đăng nhập thử nghiệm cục bộ</button>}
              </>
            )}
            <div className="auth-scope-note">
              <span className="auth-scope-icon"><Icon name="jobs" size={20} /></span>
              <span>{t.scoped}</span>
            </div>
          </div>
          <div className="auth-main-footer">ATS · {t.footer}</div>
        </section>
      </main>
    );
  }
  return (
    <div className={`${styles.shell} ${sidebarCollapsed ? styles.collapsed : ""}`}>
      <a className={styles.skip} href="#main-content">{t.navigation}</a>
        <header className={styles.topbar}>
          <div className={styles.topbarBrand}>
            <a className={styles.identity} href={`${basePath}/`} aria-label="Bosch ATS V2">
              <img src={`${basePath}/bosch-inspired-wordmark.svg`} alt="Bosch" width="188" height="52"/>
              <span className={styles.divider} aria-hidden="true"/>
            </a>
            <div className={styles.productContext}><strong>ATS V2</strong><span>{locale === "en" ? "Daily recruitment overview" : "Tổng quan tuyển dụng hằng ngày"}</span></div>
          </div>
          <div className={styles.headerActions}>
            <div className={styles.searchContainer} ref={globalSearchContainerRef}>
              {globalSearchOpen ? (
                <>
                  <label className={styles.searchInput}>
                    <Icon name="search" size={17} />
                    <input ref={globalSearchRef} value={globalSearchQuery} onChange={(event) => setGlobalSearchQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setGlobalSearchOpen(false); setGlobalSearchQuery(""); } }} placeholder={locale === "en" ? "Search jobs and pages…" : "Tìm Job hoặc màn hình…"} aria-label={locale === "en" ? "Search ATS" : "Tìm trong ATS"} />
                    <kbd>ESC</kbd>
                  </label>
                  <div className={styles.results} role="listbox" aria-label={locale === "en" ? "Search results" : "Kết quả tìm kiếm"}>
                    {globalJobMatches.map((job) => <button key={job.id} type="button" role="option" aria-selected="false" onClick={() => { setSelectedJob(job); setTab("jobs"); setJobView("pipeline"); setGlobalSearchOpen(false); setGlobalSearchQuery(""); }}><span className={styles.searchResultIcon}><Icon name="jobs" size={16} /></span><span><strong>{job.title}</strong><small>{job.job_code || t.noCode} · {jobStatusLabel(job.status, t)}</small></span><Icon name="arrow" size={15} /></button>)}
                    {globalNavMatches.map((item) => <button key={item.destination} type="button" role="option" aria-selected="false" onClick={() => { setTab(item.destination); setGlobalSearchOpen(false); setGlobalSearchQuery(""); }}><span className={styles.searchResultIcon}><Icon name={item.destination === "jobs" ? "jobs" : item.destination === "talent" ? "team" : item.destination === "users" ? "shield" : item.destination === "reports" ? "review" : "dashboard"} size={16} /></span><span><strong>{item.label}</strong><small>{item.description}</small></span><Icon name="arrow" size={15} /></button>)}
                    {!globalJobMatches.length && !globalNavMatches.length && <p className={styles.noResults}>{locale === "en" ? "No matching Jobs or pages." : "Không tìm thấy Job hoặc màn hình phù hợp."}</p>}
                  </div>
                </>
              ) : <button className={styles.searchTrigger} type="button" onClick={() => setGlobalSearchOpen(true)}><Icon name="search" size={17} /><span>{locale === "en" ? "Search" : "Tìm nhanh"}</span><kbd>⌘ K</kbd></button>}
            </div>
            {access?.active && <AtsNotificationCenter locale={locale} />}
            <label className={styles.language}>
              <select
                aria-label={t.language}
                value={locale}
                onChange={(e) =>
                  setLocale(e.target.value === "en" ? "en" : "vi")
                }
              >
                <option value="vi">Tiếng Việt</option>
                <option value="en">English</option>
              </select>
            </label>
            {access && (
              <div className={styles.account}>
                <span className={styles.avatar} aria-hidden="true">
                  {access.email[0]?.toUpperCase() || "A"}
                </span>
                <span className={styles.email}>{access.email}</span>
                <button
                  className={styles.signOut}
                  aria-label={t.signOut}
                  title={t.signOut}
                  onClick={logout}
                  disabled={authBusy}
                >
                  <Icon name="logout" size={18} />
                </button>
              </div>
            )}
          </div>
        </header>
      <aside className={styles.sidebar}>
        <div className={styles.sidebarTitle}>{locale === "en" ? "Recruitment" : "Tuyển dụng"}</div>
        <nav className={styles.nav} aria-label={t.navigation}>
          <button type="button" className={`${styles.navButton} ${tab === "home" ? styles.active : ""}`} aria-current={tab === "home" ? "page" : undefined} onClick={() => setTab("home")}><Icon name="dashboard"/><span className={styles.navLabel}>Home</span></button>
          <button type="button" className={`${styles.navButton} ${tab === "jobs" ? styles.active : ""}`} aria-current={tab === "jobs" ? "page" : undefined} onClick={() => { setTab("jobs"); setJobView("master"); }}><Icon name="jobs"/><span className={styles.navLabel}>{t.jobs}</span></button>
          <button type="button" className={`${styles.navButton} ${tab === "reports" ? styles.active : ""}`} aria-current={tab === "reports" ? "page" : undefined} onClick={() => setTab("reports")}><Icon name="review"/><span className={styles.navLabel}>{locale === "en" ? "Hiring dashboard" : "Dashboard tuyển dụng"}</span></button>
          {reviewAllowed && <button type="button" className={`${styles.navButton} ${tab === "talent" ? styles.active : ""}`} aria-current={tab === "talent" ? "page" : undefined} onClick={() => setTab("talent")}><Icon name="team"/><span className={styles.navLabel}>{locale === "en" ? "Candidates / Talent Pool" : "Ứng viên / Talent Pool"}</span></button>}
          {adminAllowed && <button type="button" className={`${styles.navButton} ${tab === "users" ? styles.active : ""}`} aria-current={tab === "users" ? "page" : undefined} onClick={() => setTab("users")}><Icon name="shield"/><span className={styles.navLabel}>{locale === "en" ? "ATS accounts" : "Tài khoản ATS"}</span></button>}
        </nav>
        <div className={styles.sidebarSpacer}/>
        <div className={styles.scope}><Icon name="shield" size={16}/><span className={styles.scopeCopy}>{t.scoped}</span></div>
        {allowed && <button className={styles.collapse} type="button" aria-label={guideOpen ? t.hideGuide : (locale === "en" ? "Show guide" : "Hiện hướng dẫn")} onClick={() => { setTab("jobs"); setGuideOpen(open => !open); }}><Icon name="help" size={16}/><span className={styles.navLabel}>{t.help}</span></button>}
        <button className={styles.collapse} type="button" aria-label={sidebarCollapsed ? (locale === "en" ? "Expand navigation" : "Mở rộng thanh điều hướng") : (locale === "en" ? "Collapse navigation" : "Thu gọn thanh điều hướng")} aria-expanded={!sidebarCollapsed} onClick={() => setSidebarCollapsed(value => !value)}><Icon name={sidebarCollapsed ? "expand" : "collapse"} size={16}/><span className={styles.navLabel}>{sidebarCollapsed ? (locale === "en" ? "Expand" : "Mở rộng") : (locale === "en" ? "Collapse menu" : "Thu gọn menu")}</span></button>
      </aside>
      <div className={styles.main}>
        <main id="main-content" className={styles.content}>
          {calendarConnectionNotice && (
            <div className="notice error" role="alert">
              {calendarConnectionNotice}
              <button type="button" className="quiet" onClick={() => setCalendarConnectionNotice("")}>
                {locale === "en" ? "Dismiss" : "Đóng"}
              </button>
            </div>
          )}
          {error && (
            <div className="notice error" role="alert">
              <Icon name="help" />
              {friendlyError(error, t)}
              <button
                className="quiet"
                onClick={() =>
                  loginStarted.current
                    ? window.location.reload()
                    : void refresh()
                }
              >
                {loginStarted.current ? t.reload : t.refreshAccess}
              </button>
            </div>
          )}
          {loading ? (
            <LoadingState label={t.loading} />
          ) : !access ? (
            <section className="login-layout">
              <div className="login-story">
                <span className="eyebrow">{t.workspace}</span>
                <h1>{t.loginTitle}</h1>
                <p>{t.loginIntro}</p>
                <ul className="login-benefits">
                  {[t.loginFeature1, t.loginFeature2, t.loginFeature3].map(
                    (text) => (
                      <li key={text}>
                        <span>
                          <Icon name="check" size={16} />
                        </span>
                        {text}
                      </li>
                    ),
                  )}
                </ul>
                <div className="login-trust">
                  <Icon name="shield" size={18} />
                  {t.securityNote}
                </div>
              </div>
              <div className="login-card">
                <span className="welcome-icon">
                  <Icon name="team" size={26} />
                </span>
                <div className="eyebrow">{t.loginEyebrow}</div>
                <h2>{t.signIn}</h2>
                <p>{t.loginNote}</p>
                {localLoginVisible ? (
                  <div className="local-login">
                    <label>
                      Email thử nghiệm
                      <input
                        type="email"
                        autoComplete="username"
                        value={localEmail}
                        onChange={(event) => setLocalEmail(event.target.value)}
                        placeholder="admin.test@example.invalid"
                      />
                    </label>
                    <label>
                      Mật khẩu thử nghiệm
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={localPassword}
                        onChange={(event) => setLocalPassword(event.target.value)}
                      />
                    </label>
                    <button
                      className="primary google-button"
                      disabled={authBusy || !localEmail || !localPassword}
                      onClick={() => void localLogin()}
                    >
                      {authBusy ? "Đang đăng nhập…" : "Đăng nhập thử"}
                      <Icon name="arrow" size={17} />
                    </button>
                    <div className="local-login-note">
                      {locale === "en" ? "Local test mode. Admin/TA access is still checked against test data." : "Chế độ thử trên máy này. Quyền Admin/TA vẫn được kiểm tra bằng dữ liệu thử."}
                    </div>
                  </div>
                ) : (
                  <button
                    className="primary google-button"
                    disabled={authBusy || !!error}
                    onClick={login}
                  >
                    <span className="google-mark" aria-hidden="true">
                      G
                    </span>
                    {authBusy ? t.signingIn : t.signIn}
                    <Icon name="arrow" size={17} />
                  </button>
                )}
                <div className="login-footnote">
                  <Icon name="shield" size={15} />
                  {t.scoped}
                </div>
              </div>
            </section>
          ) : !allowed ? (
            <section className="waiting-card">
              <span className="welcome-icon">
                <Icon name="clock" size={28} />
              </span>
              <h1>{accessRequestStatus === "REJECTED" ? (locale === "en" ? "Access request declined" : "Yêu cầu truy cập chưa được duyệt") : accessRequestStatus === "DISABLED" ? (locale === "en" ? "Account access is disabled" : "Tài khoản đang bị vô hiệu hóa") : t.waiting}</h1>
              <p>{accessRequestStatus === "REJECTED" ? (locale === "en" ? "You can submit a new request if you still need ATS access." : "Bạn có thể gửi lại yêu cầu nếu vẫn cần dùng ATS.") : accessRequestStatus === "DISABLED" ? (locale === "en" ? "Contact an ATS administrator to restore your account." : "Liên hệ Admin ATS để được mở lại tài khoản.") : accessRequestStatus === "PENDING" ? (locale === "en" ? "Your request was sent to the ATS administrator. This page will check again when you refresh." : "Yêu cầu đã được gửi đến Admin ATS. Tải lại trang để kiểm tra sau khi được duyệt.") : t.waitingBody}</p>
              {accessRequestStatus === "REJECTED" ? <button className="primary" disabled={accessRequestBusy} onClick={async () => { setAccessRequestBusy(true); setError(""); try { const { data, error: rpcError } = await getClient().rpc("ats_request_access", { p_resubmit: true }); if (rpcError) throw rpcError; setAccessRequestStatus(data?.status || "PENDING"); } catch (cause) { setError(cause instanceof Error ? cause.message : "Không gửi lại được yêu cầu."); } finally { setAccessRequestBusy(false); } }}>{accessRequestBusy ? (locale === "en" ? "Sending…" : "Đang gửi…") : (locale === "en" ? "Send a new request" : "Gửi yêu cầu lại")}</button> : accessRequestStatus !== "DISABLED" ? <button className="primary" onClick={() => void refresh()}><Icon name="refresh" size={17} />{t.checkAccess}</button> : null}
            </section>
          ) : (
            <>
              {tab === "home" ? (
                <>
                <JobApprovalInbox jobs={access.jobs} onOpenJob={(job) => { setSelectedJob(job); setTab("jobs"); setJobView("pipeline"); }}/>
                <BoschHomeDashboard key={access.userId} userId={access.userId} jobs={access.jobs} sourceVersion={homeSourceVersion} onSyncSources={syncHomeSources} roles={access.roles} userName={access.email.split("@")[0].split(/[._-]/)[0]}
                  onAccessLost={invalidate}
                  onOpenJob={(job, openTab) => { setSelectedJob(job); setJobDetailTab(openTab); setTab("jobs"); setJobView("pipeline"); }}
                  onOpenJobs={() => { setTab("jobs"); setJobView("master"); }}
                  onOpenInterviews={() => { setTab("jobs"); setJobView("master"); }}
                  onOpenReport={() => setTab("reports")}
                  onOpenUsers={adminAllowed ? () => setTab("users") : undefined}/>
                </>
              ) : tab === "reports" ? (
                <HiringDashboard key={access.userId} jobs={access.jobs} onRefresh={() => refresh(true)} admin={adminAllowed} onOpenJob={(job) => { setSelectedJob(job); setTab("jobs"); setJobView("pipeline"); }} />
              ) : tab === "talent" && reviewAllowed ? (
                <BoschModuleLayout module="candidates"><TalentPool key={access.userId} jobs={access.jobs} onAccessLost={invalidate} onOpenJob={(job) => { setSelectedJob(job); setTab("jobs"); setJobView("pipeline"); }} /></BoschModuleLayout>
              ) : tab === "users" && adminAllowed ? (
                <AdminUserAccess userId={access.userId} onAccessLost={invalidate} />
              ) : (
                <>
                  {guideOpen && (
                    <section className="guide" aria-label={t.help}>
                      <div className="guide-heading">
                        <div>
                          <h2>{t.guideTitle}</h2>
                          <p>{t.guideIntro}</p>
                        </div>
                        <button
                          className="quiet"
                          onClick={() => setGuideOpen(false)}
                        >
                          <Icon name="close" size={15} />
                          {t.hideGuide}
                        </button>
                      </div>
                      <div className="guide-grid">
                        <article>
                          <span className="step-number">01</span>
                          <h3>{t.guideJobs}</h3>
                          <p>{t.guideJobsBody}</p>
                          <button
                            className="text-link"
                            onClick={() => {
                              setSearch("");
                              setStatus("OPEN");
                              setGuideOpen(false);
                            }}
                          >
                            {t.guideJobsAction}
                            <Icon name="arrow" size={16} />
                          </button>
                        </article>

                        <article>
                          <span className="step-number">
                            02
                          </span>
                          <h3>{adminAllowed ? (locale === "en" ? "Add a Job Opening" : "Thêm vị trí tuyển dụng") : t.guideAccess}</h3>
                          <p>
                            {adminAllowed
                              ? (locale === "en" ? "Use Add Job on Job Openings to create a draft or open recruitment." : "Dùng nút Thêm Job trên trang Vị trí tuyển dụng để lưu nháp hoặc mở tuyển.")
                              : t.guideAccessBody}
                          </p>
                          {adminAllowed && (
                            <button className="text-link" onClick={() => { setGuideOpen(false); setJobView("create"); }}>
                              {locale === "en" ? "Add Job" : "Thêm Job"}
                              <Icon name="external" size={15} />
                            </button>
                          )}
                        </article>
                      </div>
                    </section>
                  )}
                  {jobView === "edit" && adminAllowed && selectedJob ? <JobEdit key={selectedJob.id} jobId={selectedJob.id}
                    onCancel={()=>setJobView("master")} onAccessLost={invalidate}
                    onSaved={async()=>{await refresh(true);setSearch("");setStatus("ALL");setJobView("master");}}/>
                  : jobView === "create" && adminAllowed ? <>
                    <button type="button" className="secondary" onClick={() => setJobView("master")}>{locale === "en" ? "← Back to Job Openings" : "← Về danh sách Job"}</button>
                    <AdminConsole jobs={access.jobs} onRefresh={async () => { await refresh(true); setSearch(""); setStatus("ALL"); setJobView("master"); }} onAccessLost={invalidate} />
                  </> : jobView === "master" ? <BoschJobsMaster
                    onDelete={job=>void deleteEmptyJob(job)}
                    canDelete={canDeleteJob}
                    deleting={deletingJob}
                    onEdit={adminAllowed ? job=>{setSelectedJob(job);setGuideOpen(false);setJobView("edit");} : undefined}
                    onCreate={adminAllowed ? () => { setGuideOpen(false); setJobView("create"); } : undefined}
                    jobs={jobs}
                    allJobs={access.jobs}
                    selectedJobId={selectedJob?.id}
                    query={search}
                    onQuery={setSearch}
                    status={status}
                    onStatus={setStatus}
                    onSelect={setSelectedJob}
                    onOpen={(job) => { setSelectedJob(job); setJobView("pipeline"); }}
                  /> : selectedJob ? <BoschJobDetail
                    key={selectedJob.id}
                    job={selectedJob}
                    initialTab={jobDetailTab}
                    restoreLastTab={reloadJobId === selectedJob.id}
                    viewerId={access.userId}
                    onBack={() => setJobView("master")}
                    onEdit={adminAllowed ? job=>{setSelectedJob(job);setJobView("edit");} : undefined}
                    canAdmin={adminAllowed}
                    canViewOffers={canViewSelectedJobOffers}
                    canManageApplications={canManageApplicationStages(access.roles, access.memberships, selectedJob.id)}
                    roles={selectedJobRoles}
                    membershipLoadFailed={access.membershipLoadFailed}
                    onAccessLost={invalidate}
                    onApprovalChanged={() => { void refresh(true); }}
                  >
                    <ApplicationPipeline key={selectedJob.id} job={selectedJob} restoreLastView={reloadJobId === selectedJob.id} viewerId={access.userId} onSessionLost={invalidate} canViewOffers={canViewSelectedJobOffers} canManageApplications={canManageApplicationStages(access.roles, access.memberships, selectedJob.id)} />
                  </BoschJobDetail> : <div className="empty"><h3>Chưa có Job được cấp quyền</h3><p>Job sẽ xuất hiện tại đây khi được chia sẻ cho tài khoản của bạn.</p></div>}
                </>
              )}
            </>
          )}
        </main>
        <footer className={styles.footer}>
          <strong>ATS Workspace</strong>
          <span>{t.footer}</span>
        </footer>
      </div>
    </div>
  );
}
