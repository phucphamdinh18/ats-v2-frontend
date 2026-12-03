"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ShieldCheck,
  Send,
  Plus,
  RefreshCw,
  Search,
  X,
  SlidersHorizontal,
  ChevronRight,
  ArrowLeft,
  CircleAlert,
} from "lucide-react";
import { useLanguage } from "./language";
import { ApiError, getClient } from "@/lib/supabase";
import { applicationDetail, type Application } from "@/lib/applications";
import {
  offerWorkflow,
  offerError,
  offerUuid,
  OFFER_RETURN_KEY,
  type ProposalFields,
  type TeamDecision,
  type WorkflowOffer,
  type OfferSetup,
} from "@/lib/offer-approval";
import { listOfferBoard } from "@/lib/offers";
import type { Job } from "@/lib/policy";
import {
  OfferAssessment,
  ProposalProgress,
  teamDecisionLabel,
  useOfferAssessment,
} from "./offer-proposal-assessment";
import styles from "./offer-approval-workspace.module.css";
const emptyFields = {
  level: "",
  department: "",
  function: "",
  salary: "",
  currency: "VND",
  salary_period: "MONTH",
  start_date: "",
};
type DraftForm = typeof emptyFields;
const candidatePageSize = 25;

function readyApplications(board: Awaited<ReturnType<typeof listOfferBoard>>) {
  return board.applications
    .filter(
      (item) =>
        item.offer_status === "READY" &&
        item.application.stage === "OFFER" &&
        item.application.status === "ACTIVE",
    )
    .map((item) => item.application);
}
type Identity = { id: string; email: string; roles: string[]; active: boolean };
export default function OfferApprovalWorkspace({
  embedded = false,
  scopedJob,
  onAccessLost,
}: { embedded?: boolean; scopedJob?: Job; onAccessLost?: () => void } = {}) {
  const { locale, setLocale } = useLanguage();
  const en = locale === "en";
  const tr = (vi: string, english: string) => (en ? english : vi);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [teamDecision, setTeamDecision] = useState<TeamDecision | "">("");
  const [stage, setStage] = useState<{
    applicationId: string;
    jobId: string;
    value: string | null;
    inOffer: boolean | null;
  } | null>(null);
  const [stageCheck, setStageCheck] = useState(0);
  const [showComposer, setShowComposer] = useState(false);
  const [filter, setFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const composerRef = useRef<HTMLDivElement>(null);
  const reviewHeadingRef = useRef<HTMLHeadingElement>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobId, setJobId] = useState("");
  const [setup, setSetup] = useState<OfferSetup>({
    approvers: [],
    templates: [],
  });
  const [rows, setRows] = useState<WorkflowOffer[]>([]);
  const [selected, setSelected] = useState<WorkflowOffer | null>(null);
  const [offset, setOffset] = useState(0);
  const [candidates, setCandidates] = useState<Application[]>([]);
  const [candidateQuery, setCandidateQuery] = useState("");
  const [candidateOffset, setCandidateOffset] = useState(0);
  const [appliedCandidateQuery, setAppliedCandidateQuery] = useState("");
  const candidateMatches = candidates.filter((candidate) =>
    candidate.candidate_name
      .toLocaleLowerCase(locale)
      .includes(appliedCandidateQuery),
  );
  const visibleCandidates = candidateMatches.slice(
    candidateOffset,
    candidateOffset + candidatePageSize,
  );
  const [applicationId, setApplicationId] = useState("");
  const [form, setForm] = useState<DraftForm>(emptyFields);
  const [editing, setEditing] = useState<WorkflowOffer | null>(null);
  const [approverId, setApproverId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [decisionNote, setDecisionNote] = useState("");
  const [withdrawNote, setWithdrawNote] = useState("");
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const [saving, setSaving] = useState(false);
  const [grantEmail, setGrantEmail] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [templateDrive, setTemplateDrive] = useState("");
  const [templateVersion, setTemplateVersion] = useState("1");
  const epoch = useRef(0);
  const candidateTicket = useRef(0);
  const detailTicket = useRef(0);
  const initialOffer = useRef<string | null>(null);
  const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const manager =
    !!identity?.active &&
    identity.roles.some((r) => r === "ADMIN" || r === "TA_RECRUITER");
  const admin = !!identity?.active && identity.roles.includes("ADMIN");
  const reviewing = !!reviewId && selected?.id === reviewId;
  const creating = embedded && manager && showComposer && !reviewing;
  const browsing = !creating && !reviewing;
  const assessment = useOfferAssessment(selected, embedded || reviewing);
  const reviewApplicationId = reviewing ? selected?.application_id : undefined;
  const reviewJobId = reviewApplicationId ? selected?.job_id : undefined;
  useEffect(() => {
    setStage(null);
    if (!reviewApplicationId || !reviewJobId) return;
    let current = true;
    void Promise.allSettled([
      applicationDetail(reviewJobId, reviewApplicationId),
      manager ? listOfferBoard(reviewJobId) : undefined,
    ]).then(([detail, board]) => {
      if (!current) return;
      const application =
        detail.status === "fulfilled" ? detail.value.application : null;
      const inOffer =
        board.status === "fulfilled" && board.value
          ? board.value.applications.some(
              ({ application: row }) =>
                row.application_id === reviewApplicationId &&
                row.stage === "OFFER" &&
                row.status === "ACTIVE",
            )
          : null;
      setStage({
        applicationId: reviewApplicationId,
        jobId: reviewJobId,
        value: inOffer
          ? "OFFER"
          : application?.application_id === reviewApplicationId &&
              (application.stage !== "INTERVIEW" || inOffer === false)
            ? application.stage
            : null,
        inOffer,
      });
    });
    return () => {
      current = false;
    };
  }, [reviewApplicationId, reviewJobId, manager, stageCheck]);
  const clearProtectedOfferData = useCallback(() => {
    epoch.current++;
    candidateTicket.current++;
    detailTicket.current++;
    setRows([]);
    setSelected(null);
    setReviewId(null);
    setShowComposer(false);
    setJobs([]);
    setCandidates([]);
    setSetup({ approvers: [], templates: [] });
    setPending(null);
    setSaving(false);
  }, []);
  const loseAccess = useCallback(() => {
    epoch.current++;
    candidateTicket.current++;
    detailTicket.current++;
    setRows([]);
    setSelected(null);
    setReviewId(null);
    setShowComposer(false);
    setJobs([]);
    setCandidates([]);
    setSetup({ approvers: [], templates: [] });
    setIdentity(null);
    setPending(null);
    setSaving(false);
    setEditing(null);
    setForm(emptyFields);
    setApplicationId("");
    onAccessLost?.();
  }, [onAccessLost]);
  const refreshRows = useCallback(
    async (page = 0, focus?: string) => {
      const ticket = epoch.current;
      const detail = ++detailTicket.current;
      const list = await offerWorkflow<WorkflowOffer[]>({
        action: "list",
        ...(scopedJob ? { job_id: scopedJob.id } : {}),
        limit: 25,
        offset: page,
      });
      if (ticket !== epoch.current) return;
      if (scopedJob && list.some((o) => o.job_id !== scopedJob.id))
        throw new ApiError("OFFER_JOB_MISMATCH");
      setRows(list);
      const target = focus || (embedded ? list[0]?.id : undefined);
      if (target) {
        const result = await offerWorkflow<WorkflowOffer[]>({
          action: "detail",
          offer_id: target,
        });
        if (ticket === epoch.current && detail === detailTicket.current) {
          if (scopedJob && result.some((o) => o.job_id !== scopedJob.id))
            throw new ApiError("OFFER_JOB_MISMATCH");
          const offer = result[0] || null;
          setSelected(offer);
          return offer;
        }
      }
    },
    [embedded, scopedJob?.id],
  );
  useEffect(() => {
    const id = new URL(window.location.href).searchParams.get("offer");
    initialOffer.current = id && offerUuid.test(id) ? id : null;
    let mounted = true;
    async function init() {
      const ticket = ++epoch.current;
      setLoading(true);
      setIdentity(null);
      setRows([]);
      setSelected(null);
      setJobs([]);
      setCandidates([]);
      setPending(null);
      setEditing(null);
      setForm(emptyFields);
      setError("");
      try {
        const client = getClient();
        const {
          data: { session },
          error: authError,
        } = await client.auth.getSession();
        if (authError) throw authError;
        if (!mounted || ticket !== epoch.current) return;
        if (!session) {
          loseAccess();
          return;
        }
        const [profile, roles] = await Promise.all([
          client
            .from("app_users")
            .select("is_active")
            .eq("id", session.user.id)
            .maybeSingle(),
          client
            .from("user_roles")
            .select("role")
            .eq("user_id", session.user.id),
        ]);
        if (profile.error) throw profile.error;
        if (roles.error) throw roles.error;
        if (!mounted || ticket !== epoch.current) return;
        const roleNames = (roles.data || []).map((x) => x.role as string);
        const active = profile.data?.is_active === true;
        setIdentity({
          id: session.user.id,
          email: session.user.email || "",
          roles: roleNames,
          active,
        });
        if (!active) {
          setRows([]);
          setSelected(null);
          return;
        }
        if (roleNames.some((r) => r === "ADMIN" || r === "TA_RECRUITER")) {
          if (scopedJob) {
            setJobs([scopedJob]);
            setJobId(scopedJob.id);
          } else {
            const result = await client
              .from("jobs")
              .select("id,job_code,title,status,business_unit")
              .order("job_code")
              .limit(100);
            if (result.error) throw result.error;
            if (!mounted || ticket !== epoch.current) return;
            setJobs(result.data as Job[]);
            setJobId(result.data[0]?.id || "");
          }
        }
        await refreshRows(0, initialOffer.current || undefined);
      } catch (e) {
        if (mounted) {
          if (e instanceof ApiError && e.status === 401) loseAccess();
          else if (e instanceof ApiError && e.status === 403)
            clearProtectedOfferData();
          setError(offerError(e, en));
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void init();
    let unsubscribe = () => {};
    try {
      const {
        data: { subscription },
      } = getClient().auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") {
          loseAccess();
          setLoading(false);
        } else if (event === "SIGNED_IN" || event === "USER_UPDATED") {
          setTimeout(() => {
            if (mounted) void init();
          }, 0);
        }
      });
      unsubscribe = () => subscription.unsubscribe();
    } catch (e) {
      setError(offerError(e, en));
      setLoading(false);
    }
    return () => {
      mounted = false;
      epoch.current++;
      candidateTicket.current++;
      detailTicket.current++;
      unsubscribe();
    };
  }, [loseAccess, refreshRows]);
  useEffect(() => {
    const ticket = ++candidateTicket.current;
    const accessEpoch = epoch.current;
    let active = true;
    setSetup({ approvers: [], templates: [] });
    setCandidates([]);
    setApplicationId("");
    setApproverId("");
    setTemplateId("");
    setCandidateOffset(0);
    setCandidateQuery("");
    setAppliedCandidateQuery("");
    setEditing(null);
    setForm(emptyFields);
    if (!manager || !jobId) return;
    void Promise.all([
      offerWorkflow<OfferSetup>({ action: "setup", job_id: jobId }),
      listOfferBoard(jobId),
    ])
      .then(([config, result]) => {
        if (!active || accessEpoch !== epoch.current) return;
        setSetup(config);
        setApproverId(
          embedded
            ? ""
            : config.approvers.find((a) => a.id !== identity?.id)?.id || "",
        );
        setTemplateId(config.templates[0]?.id || "");
        if (ticket === candidateTicket.current) {
          setCandidates(readyApplications(result));
        }
      })
      .catch((e) => {
        if (active && accessEpoch === epoch.current) {
          if (e instanceof ApiError && e.status === 401) loseAccess();
          else if (e instanceof ApiError && e.status === 403)
            clearProtectedOfferData();
          setError(e instanceof Error ? e.message : "Không tải được Job.");
        }
      });
    return () => {
      active = false;
    };
  }, [
    jobId,
    manager,
    loseAccess,
    clearProtectedOfferData,
    identity?.id,
    embedded,
  ]);
  useEffect(() => {
    if (manager && selected?.can_edit && selected.job_id)
      setJobId(selected.job_id);
  }, [manager, selected?.can_edit, selected?.job_id]);
  async function choose(id: string) {
    const ticket = epoch.current;
    const seq = ++detailTicket.current;
    setSelected(null);
    setReviewId(null);
    setDecisionNote("");
    setWithdrawNote("");
    try {
      const result = await offerWorkflow<WorkflowOffer[]>({
        action: "detail",
        offer_id: id,
      });
      if (ticket === epoch.current && seq === detailTicket.current) {
        if (scopedJob && result.some((o) => o.job_id !== scopedJob.id))
          throw new ApiError("OFFER_JOB_MISMATCH");
        setSelected(result[0] || null);
      }
    } catch (e) {
      if (ticket !== epoch.current) return;
      if (e instanceof ApiError && e.status === 401) loseAccess();
      else if (e instanceof ApiError && e.status === 403)
        clearProtectedOfferData();
      setError(offerError(e, en));
    }
  }
  async function mutate(command: Record<string, unknown>) {
    if (saving) return;
    const ticket = epoch.current;
    setPending(command);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await offerWorkflow<{ offer_id?: string }>(command);
      if (ticket !== epoch.current) return;
      setPending(null);
      if (!embedded) setSelected(null);
      if (command.action === "draft") {
        if (!command.offer_id) {
          candidateTicket.current++;
          setCandidates((current) =>
            current.filter(
              (candidate) =>
                candidate.application_id !== command.application_id,
            ),
          );
        }
        setShowComposer(false);
        setEditing(null);
        setForm(emptyFields);
        setApplicationId("");
      }
      setNotice(tr("Đã lưu kết quả.", "Result saved."));
      try {
        const refreshed = await refreshRows(
          offset,
          result?.offer_id || selected?.id,
        );
        if (ticket !== epoch.current) return;
        if (
          creating &&
          command.action === "draft" &&
          !command.offer_id &&
          refreshed?.id === result?.offer_id &&
          refreshed
        ) {
          openReview(refreshed);
        }
        if (
          command.action === "grant_approver_email" ||
          command.action === "register_template"
        ) {
          const config = await offerWorkflow<OfferSetup>({
            action: "setup",
            job_id: jobId,
          });
          if (ticket === epoch.current) setSetup(config);
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          loseAccess();
          return;
        }
        if (e instanceof ApiError && e.status === 403)
          clearProtectedOfferData();
        if (ticket === epoch.current)
          setError(
            tr(
              "Đã lưu, nhưng chưa tải lại được dữ liệu. Hãy tải lại danh sách; không gửi lại thao tác.",
              "Saved, but refresh failed. Reload the list without resubmitting.",
            ),
          );
      }
    } catch (e) {
      if (ticket !== epoch.current) return;
      if (e instanceof ApiError && e.status && e.status < 500) {
        setPending(null);
        if (e.status === 401) loseAccess();
        else if (e.status === 403) clearProtectedOfferData();
      }
      if (
        command.action === "submit" &&
        e instanceof ApiError &&
        e.message === "APPLICATION_NOT_READY"
      ) {
        setStage(null);
        setStageCheck((check) => check + 1);
        setError(
          tr(
            "ATS chưa xác nhận hồ sơ còn ở cột Offer hoặc quyết định Tiếp tục làm offer đã lưu. Hãy kiểm tra trạng thái bên dưới và tải lại đề xuất nếu vừa có người chỉnh sửa.",
            "ATS could not confirm the application is still in Offer or that the saved decision is Proceed to offer. Check the status below and reload the proposal if it was just edited.",
          ),
        );
      } else {
        setError(offerError(e, en));
      }
    } finally {
      if (ticket === epoch.current) setSaving(false);
    }
  }
  async function reload() {
    setError("");
    try {
      await Promise.all([
        refreshRows(offset, selected?.id),
        embedded && manager && jobId ? refreshCandidates() : undefined,
      ]);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) loseAccess();
      else if (e instanceof ApiError && e.status === 403)
        clearProtectedOfferData();
      setError(offerError(e, en));
    }
  }
  async function refreshCandidates() {
    const ticket = ++candidateTicket.current;
    const result = await listOfferBoard(jobId);
    if (ticket !== candidateTicket.current) return false;
    setCandidates(readyApplications(result));
    return true;
  }
  async function findCandidates() {
    try {
      if (!(await refreshCandidates())) return;
      setAppliedCandidateQuery(candidateQuery.trim().toLocaleLowerCase(locale));
      changeCandidatePage(0);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) loseAccess();
      else if (e instanceof ApiError && e.status === 403)
        clearProtectedOfferData();
      setError(offerError(e, en));
    }
  }
  function changeCandidatePage(offset: number) {
    setCandidateOffset(offset);
    setApplicationId("");
  }
  function edit(o: WorkflowOffer) {
    setShowComposer(true);
    setEditing(o);
    setApplicationId(o.application_id);
    setForm({ ...emptyFields, ...o.fields, salary: String(o.fields.salary) });
    setNotice("");
  }
  async function login() {
    try {
      sessionStorage.setItem(OFFER_RETURN_KEY, initialOffer.current || "inbox");
      const { error } = await getClient().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin + base + "/" },
      });
      if (error) throw error;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không đăng nhập được.");
    }
  }
  function status(value: string) {
    const labels: Record<string, [string, string]> = {
      DRAFT: ["Nháp", "Draft"],
      PENDING: ["Chờ duyệt", "Pending Approval"],
      APPROVED: ["Đã duyệt nội bộ", "Approved"],
      REJECTED: ["Bị từ chối duyệt", "Rejected"],
      SENT: ["Đã gửi ứng viên", "Sent"],
      ACCEPTED: ["Ứng viên đồng ý", "Accepted"],
      DECLINED: ["Ứng viên từ chối", "Declined"],
      EXPIRED: ["Hết hạn", "Expired"],
      WITHDRAWN: ["Đã rút đề xuất", "Withdrawn"],
    };
    return labels[value]?.[en ? 1 : 0] || value;
  }
  const frozen = !!pending || saving;
  const Container = embedded ? "section" : "main";
  const filteredRows = rows.filter(
    (o) =>
      (filter === "ALL" || o.status === filter) &&
      `${o.snapshot?.candidate_name || o.candidate_name} ${o.snapshot?.job_title || o.job_title} ${o.fields.department}`
        .toLocaleLowerCase(locale)
        .includes(search.trim().toLocaleLowerCase(locale)),
  );
  function formatSalary(o: WorkflowOffer) {
    const f = o.snapshot || o.fields;
    return `${new Intl.NumberFormat(en ? "en-GB" : "vi-VN").format(f.salary)} ${f.currency} / ${f.salary_period === "YEAR" ? tr("năm", "year") : tr("tháng", "month")}`;
  }
  const readyCandidates = embedded && manager ? candidates : [];
  const matchingReadyCandidates = readyCandidates.filter((candidate) =>
    candidate.candidate_name
      .toLocaleLowerCase(locale)
      .includes(search.trim().toLocaleLowerCase(locale)),
  );
  const readyCandidateHint = tr(
    "Chọn ứng viên ở cột Offer để tạo đề xuất.",
    "Select a candidate in Offer to create a proposal.",
  );

  function openComposer(candidateId?: string) {
    if (candidateId) {
      const index = candidates.findIndex(
        (candidate) => candidate.application_id === candidateId,
      );
      if (index === -1) return;
      if (applicationId !== candidateId) setForm(emptyFields);
      setEditing(null);
      setCandidateQuery("");
      setAppliedCandidateQuery("");
      setCandidateOffset(
        Math.floor(index / candidatePageSize) * candidatePageSize,
      );
      setApplicationId(candidateId);
    }
    setReviewId(null);
    setShowComposer(true);
  }
  function openReview(offer: WorkflowOffer) {
    setEditing(null);
    setShowComposer(false);
    setApproverId(offer.approver_id || "");
    setTeamDecision(offer.fields.team_decision || "");
    setReviewId(offer.id);
  }
  function saveDraft(
    fields: ProposalFields,
    id: string,
    draft: WorkflowOffer | null,
  ) {
    if (
      !draft &&
      !candidates.some((candidate) => candidate.application_id === id)
    )
      return;
    void mutate({
      action: "draft",
      request_id: crypto.randomUUID(),
      application_id: id,
      fields: {
        level: fields.level,
        department: fields.department,
        function: fields.function,
        salary: fields.salary,
        currency: fields.currency,
        salary_period: fields.salary_period,
        start_date: fields.start_date,
        ...(draft?.fields.benefits !== undefined
          ? { benefits: draft.fields.benefits }
          : {}),
        ...(draft?.fields.notes !== undefined
          ? { notes: draft.fields.notes }
          : {}),
        ...(draft && teamDecision ? { team_decision: teamDecision } : {}),
      },
      ...(draft
        ? { offer_id: draft.id, expected_revision: draft.revision }
        : {}),
    });
  }
  useEffect(() => {
    if (creating) composerRef.current?.focus();
    else if (showComposer)
      composerRef.current?.scrollIntoView?.({
        behavior: "smooth",
        block: "start",
      });
  }, [creating, showComposer]);
  useEffect(() => {
    if (reviewing) reviewHeadingRef.current?.focus();
  }, [reviewing]);
  const selectedFields = selected?.snapshot || selected?.fields;
  const hasValidCompensation =
    selectedFields &&
    [
      selectedFields.level,
      selectedFields.department,
      selectedFields.function,
      selectedFields.start_date,
    ].every((value) => value?.trim()) &&
    Number.isFinite(selectedFields.salary) &&
    selectedFields.salary > 0 &&
    /^[A-Z]{3}$/.test(selectedFields.currency) &&
    ["MONTH", "YEAR"].includes(selectedFields.salary_period);
  const currentStage =
    stage &&
    stage.applicationId === selected?.application_id &&
    stage.jobId === selected.job_id
      ? stage
      : null;
  const stageBlocker = !currentStage
    ? tr("Đang kiểm tra cột Offer…", "Checking Offer stage…")
    : currentStage.inOffer === false
      ? tr(
          "Hồ sơ hiện không có trong cột Offer. Kiểm tra lại ở Pipeline trước khi gửi duyệt.",
          "This application is currently outside the Offer column. Check Pipeline before submitting.",
        )
      : currentStage.inOffer === null
        ? tr("Chưa xác minh được cột Offer.", "Could not verify Offer stage.")
        : "";
  const submissionBlocker =
    (reviewing ? stageBlocker : "") ||
    (!setup.approvers.some(
      (approver) => approver.id === approverId && approver.id !== identity?.id,
    )
      ? tr(
          "Chọn DH/CEO được cấp quyền duyệt cho Job này.",
          "Select an eligible DH/CEO approver assigned to this Job.",
        )
      : !setup.templates.some((template) => template.id === templateId)
        ? tr(
            "Chọn mẫu Offer Letter đã đăng ký.",
            "Select a registered Offer Letter template.",
          )
        : showComposer || !hasValidCompensation
          ? tr(
              "Hoàn tất và lưu thông tin đãi ngộ trước khi gửi.",
              "Complete and save the compensation details before submitting.",
            )
          : teamDecision !== "PROCEED" ||
              selected?.fields.team_decision !== "PROCEED"
            ? tr(
                "Lưu quyết định Tiếp tục làm offer trong bản nháp trước khi gửi.",
                "Save a Proceed to offer decision in the draft before submitting.",
              )
            : "");
  const approverName =
    setup.approvers.find((a) => a.id === selected?.approver_id)?.display_name ||
    (selected?.can_approve
      ? tr("Bạn được chỉ định duyệt", "Assigned to you")
      : selected?.approver_id
        ? tr("Đã chỉ định", "Assigned approver")
        : tr("Chưa chỉ định", "Not assigned"));
  const letterSent =
    selected &&
    !["DRAFT", "PENDING"].includes(selected.status) &&
    (!!selected.sent_at ||
      ["SENT", "ACCEPTED", "DECLINED"].includes(selected.status) ||
      selected.deliveries.some(
        (d) => d.kind === "OFFER_LETTER" && d.state === "SENT",
      ));
  const stageNote = !letterSent &&
    selected &&
    ["DRAFT", "PENDING", "APPROVED"].includes(selected.status) && (
      <p className={styles.stageNote}>
        <CircleAlert size={16} aria-hidden="true" />
        <span>
          {reviewing &&
            currentStage?.inOffer &&
            selected.status === "DRAFT" && (
              <>
                {tr(
                  "Hồ sơ đã ở cột Offer.",
                  "The application is in the Offer column.",
                )}{" "}
              </>
            )}
          {tr(
            "Offer Letter được gửi sau khi DH/CEO duyệt.",
            "The Offer Letter is sent after DH/CEO approval.",
          )}
        </span>
      </p>
    );
  const composer =
    manager && showComposer ? (
      <div
        ref={composerRef}
        tabIndex={creating ? -1 : undefined}
        className={styles.composer}
      >
        <div className={styles.panelHeading}>
          <h2>
            {editing
              ? tr("Chỉnh bản nháp", "Edit draft")
              : tr("Tạo Offer Proposal", "Create Offer Proposal")}
          </h2>
          {!creating && (
            <button
              type="button"
              aria-label={tr("Đóng form đề xuất", "Close proposal form")}
              disabled={frozen}
              onClick={() => setShowComposer(false)}
            >
              <X size={17} />
            </button>
          )}
        </div>
        <p className={styles.small}>
          {tr(
            "Chuyển ứng viên sang Offer từ Pipeline trước. Sau đó tạo bản nháp, rà soát và chọn người duyệt.",
            "Move the candidate to Offer in Pipeline first. Then create a draft, review it, and select an approver.",
          )}
        </p>
        {scopedJob ? (
          <div className={styles.packageSummary}>
            <small>Job</small>
            <strong>{scopedJob.title}</strong>
            <span>{scopedJob.job_code || "—"}</span>
          </div>
        ) : (
          <label>
            Job
            <select
              value={jobId}
              disabled={frozen || !!editing}
              onChange={(e) => setJobId(e.target.value)}
            >
              <option value="">{tr("Chọn Job", "Select Job")}</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.job_code} · {j.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {!editing && (
          <>
            <div className={styles.bar}>
              <label>
                {tr("Tìm ứng viên trong Job", "Find candidate in Job")}
                <input
                  value={candidateQuery}
                  disabled={frozen}
                  onChange={(e) => setCandidateQuery(e.target.value)}
                />
              </label>
              <button
                disabled={frozen || !jobId}
                onClick={() => void findCandidates()}
              >
                {tr("Tìm", "Search")}
              </button>
            </div>
            <label>
              {tr("Ứng viên đang ở cột Offer", "Candidate in Offer")}
              <select
                disabled={frozen}
                required
                value={applicationId}
                onChange={(e) => setApplicationId(e.target.value)}
              >
                <option value="">
                  {tr("Chọn ứng viên", "Select candidate")}
                </option>
                {visibleCandidates.map((a) => (
                  <option key={a.application_id} value={a.application_id}>
                    {a.candidate_name}
                  </option>
                ))}
              </select>
            </label>
            <div className={styles.bar}>
              <button
                disabled={frozen || candidateOffset === 0}
                onClick={() =>
                  changeCandidatePage(
                    Math.max(0, candidateOffset - candidatePageSize),
                  )
                }
              >
                {tr("Trang ứng viên trước", "Previous candidates")}
              </button>
              <button
                disabled={
                  frozen ||
                  candidateOffset + candidatePageSize >= candidateMatches.length
                }
                onClick={() =>
                  changeCandidatePage(candidateOffset + candidatePageSize)
                }
              >
                {tr("Trang ứng viên tiếp", "Next candidates")}
              </button>
            </div>
          </>
        )}
        <form
          id={
            reviewing
              ? "review-offer-draft-form"
              : creating
                ? "create-offer-draft-form"
                : undefined
          }
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            const fields: ProposalFields = {
              ...form,
              salary: Number(form.salary),
              salary_period: form.salary_period as "MONTH" | "YEAR",
            };
            saveDraft(fields, applicationId, editing);
          }}
        >
          {creating && (
            <h3 className={styles.wide}>
              {tr("Vị trí và đãi ngộ", "Role & compensation")}
            </h3>
          )}
          {(
            [
              "level",
              "department",
              "function",
              "salary",
              "currency",
              "start_date",
            ] as const
          ).map((key) => (
            <label key={key}>
              {
                {
                  level: "Level",
                  department: tr("Bộ phận", "Department"),
                  function: "Function",
                  salary: tr("Mức lương", "Salary"),
                  currency: tr("Tiền tệ", "Currency"),
                  start_date: tr(
                    "Ngày dự kiến onboard",
                    "Expected onboarding date",
                  ),
                }[key]
              }
              <input
                required
                disabled={frozen}
                type={
                  key === "salary"
                    ? "number"
                    : key === "start_date"
                      ? "date"
                      : "text"
                }
                min={key === "salary" ? "0.01" : undefined}
                step={key === "salary" ? "0.01" : undefined}
                maxLength={key === "currency" ? 3 : 160}
                value={form[key]}
                onChange={(e) =>
                  setForm((v) => ({
                    ...v,
                    [key]:
                      key === "currency"
                        ? e.target.value.toUpperCase()
                        : e.target.value,
                  }))
                }
              />
            </label>
          ))}
          <label>
            {tr("Kỳ lương", "Salary period")}
            <select
              disabled={frozen}
              value={form.salary_period}
              onChange={(e) =>
                setForm((v) => ({
                  ...v,
                  salary_period: e.target.value,
                }))
              }
            >
              <option value="MONTH">{tr("Tháng", "Month")}</option>
              <option value="YEAR">{tr("Năm", "Year")}</option>
            </select>
          </label>
          {!reviewing && !creating && (
            <button
              className={styles.primary}
              disabled={frozen || !applicationId}
              type="submit"
            >
              {tr("Lưu nháp", "Save draft")}
            </button>
          )}
          {editing && (
            <button
              disabled={frozen}
              type="button"
              onClick={() => {
                setEditing(null);
                if (reviewing) setShowComposer(false);
                setForm(emptyFields);
                setApplicationId("");
              }}
            >
              {tr("Đóng chỉnh sửa", "Close editor")}
            </button>
          )}
        </form>
      </div>
    ) : null;
  return (
    <Container className={`${styles.root} ${embedded ? styles.embedded : ""}`}>
      {browsing && (
        <header className={styles.header}>
          <div>
            {!embedded && (
              <a className={styles.back} href={`${base}/`}>
                {tr("Offers", "Offers")} /{" "}
                {tr("Đề xuất Offer", "Offer proposals")}
              </a>
            )}
            {!embedded && (
              <span className={styles.eyebrow}>
                {tr("PHÊ DUYỆT NỘI BỘ", "INTERNAL APPROVAL")}
              </span>
            )}
            <h2>{tr("Đề xuất Offer", "Offer proposals")}</h2>
            <p>
              {tr(
                "Chuẩn bị level và lương để DH / CEO duyệt trước khi gửi Offer Letter cho ứng viên.",
                "Prepare the level and compensation for DH / CEO approval before sending the candidate’s Offer Letter.",
              )}
            </p>
          </div>
          <div className={styles.headerActions}>
            {!embedded && (
              <button type="button" onClick={() => setLocale(en ? "vi" : "en")}>
                {en ? "Tiếng Việt" : "English"}
              </button>
            )}
            {manager && !loading && (
              <button
                className={styles.primary}
                disabled={frozen}
                onClick={() => openComposer()}
              >
                <Plus size={17} />
                {tr("Tạo đề xuất", "New proposal")}
              </button>
            )}
          </div>
        </header>
      )}
      {!embedded && (
        <div className={styles.flowNote} role="note">
          <strong>{tr("Cách hoạt động", "How it works")}</strong>
          <p>
            {tr(
              "TA gửi Offer Proposal nội bộ để DH / CEO phê duyệt. Sau khi được duyệt, hệ thống gửi Offer Letter cho ứng viên. ATS chỉ ghi Accepted khi ứng viên đồng ý.",
              "TA submits an internal Offer Proposal for DH / CEO approval. After approval, the system sends the Offer Letter. ATS shows Accepted only when the candidate agrees.",
            )}
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className={`${styles.notice} ${styles.error}`}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className={styles.notice}>
          {notice}
        </p>
      )}
      {loading ? (
        <p role="status">
          {tr("Đang kiểm tra phiên đăng nhập…", "Checking session…")}
        </p>
      ) : !identity ? (
        <section className={`${styles.panel} ${styles.login}`}>
          <h2>{tr("Đăng nhập để xem đề xuất", "Sign in to view proposals")}</h2>
          <p>
            {tr(
              "Dùng đúng tài khoản được cấp quyền duyệt.",
              "Use your assigned approval account.",
            )}
          </p>
          <button className={styles.primary} onClick={() => void login()}>
            {tr("Đăng nhập bằng Google", "Sign in with Google")}
          </button>
        </section>
      ) : !identity.active ? (
        <p className={styles.notice}>
          {tr(
            "Tài khoản chưa được cấp quyền hoặc đã ngừng hoạt động. Liên hệ Admin.",
            "Account inactive or not provisioned. Contact Admin.",
          )}
        </p>
      ) : (
        <>
          {browsing && !embedded && (
            <div className={styles.toolbar}>
              <button disabled={frozen} onClick={() => void reload()}>
                <RefreshCw size={15} />
                {tr("Tải lại danh sách", "Refresh list")}
              </button>
              {!embedded && (
                <button
                  disabled={frozen}
                  onClick={() => void getClient().auth.signOut()}
                >
                  {tr("Đăng xuất", "Sign out")}
                </button>
              )}
            </div>
          )}
          {pending && (
            <div role="status" className={styles.notice}>
              {tr(
                "Chưa xác định được kết quả ghi. Nội dung đang được giữ nguyên.",
                "Write outcome is unknown. The payload is frozen.",
              )}{" "}
              <button disabled={saving} onClick={() => void mutate(pending)}>
                {tr("Thử lại đúng yêu cầu", "Retry same request")}
              </button>
            </div>
          )}
          {creating ? (
            <div className={styles.createPage}>
              <button
                type="button"
                className={styles.link}
                disabled={frozen}
                onClick={() => setShowComposer(false)}
              >
                <ArrowLeft size={15} />
                {tr("Quay lại danh sách", "Back to proposals")}
              </button>
              <div className={styles.reviewGrid}>
                <section className={styles.panel}>{composer}</section>
                <aside className={`${styles.panel} ${styles.approvalPanel}`}>
                  <ProposalProgress />
                  <h3>{tr("Phê duyệt", "Approval")}</h3>
                  <p>
                    {tr(
                      "Lưu bản nháp để xem feedback phỏng vấn, xác nhận quyết định và chọn người duyệt.",
                      "Save draft to review interview feedback, confirm the team decision and select an approver.",
                    )}
                  </p>
                  <div className={styles.approvalActions}>
                    <button
                      type="submit"
                      form="create-offer-draft-form"
                      className={styles.primary}
                      disabled={frozen || !applicationId}
                    >
                      {tr("Lưu nháp", "Save draft")}
                    </button>
                  </div>
                </aside>
              </div>
            </div>
          ) : reviewing && selected ? (
            <div className={styles.reviewGrid}>
              <div className={styles.reviewContent}>
                <button
                  type="button"
                  className={styles.link}
                  disabled={frozen}
                  onClick={() => {
                    setReviewId(null);
                    setShowComposer(false);
                    setEditing(null);
                    if (editing) {
                      setForm(emptyFields);
                      setApplicationId("");
                    }
                  }}
                >
                  <ArrowLeft size={15} />
                  {tr("Quay lại danh sách", "Back to proposals")}
                </button>
                <header className={styles.reviewHeading}>
                  <p className={styles.small}>
                    Offers / {selected.candidate_name} /{" "}
                    {tr("Đề xuất", "Proposal")} v{selected.version}
                  </p>
                  <div className={styles.sectionTitle}>
                    <h2 ref={reviewHeadingRef} tabIndex={-1}>
                      {tr("Rà soát đề xuất Offer", "Review offer proposal")}
                    </h2>
                    <span
                      className={styles.badge}
                      data-status={selected.status}
                    >
                      {status(selected.status)}
                    </span>
                  </div>
                  <p>
                    {tr(
                      "Kiểm tra thông tin đãi ngộ và chọn người duyệt trước khi gửi.",
                      "Check compensation details and select an approver before submitting.",
                    )}
                  </p>
                </header>
                {stageNote}
                <section className={styles.panel}>
                  <h3>{tr("Ứng viên", "Candidate")}</h3>
                  <dl className={styles.factRows}>
                    <div>
                      <dt>{tr("Ứng viên", "Candidate")}</dt>
                      <dd>
                        {selected.snapshot?.candidate_name ||
                          selected.candidate_name}
                      </dd>
                    </div>
                    <div>
                      <dt>{tr("Giai đoạn hiện tại", "Current stage")}</dt>
                      <dd>
                        {currentStage
                          ? currentStage.value === "OFFER"
                            ? "Offer"
                            : currentStage.value === "INTERVIEW"
                              ? tr("Phỏng vấn", "Interview")
                              : (currentStage.value ??
                                tr("Không có dữ liệu", "Unavailable"))
                          : tr("Đang tải…", "Loading…")}
                      </dd>
                    </div>
                    <div>
                      <dt>Job</dt>
                      <dd>
                        {selected.snapshot?.job_title || selected.job_title}
                      </dd>
                    </div>
                  </dl>
                </section>
                <section className={styles.panel}>
                  <div className={styles.sectionTitle}>
                    <h3>{tr("Vị trí và đãi ngộ", "Role & compensation")}</h3>
                    {selected.can_edit && !showComposer && (
                      <button
                        type="button"
                        className={styles.link}
                        disabled={frozen}
                        onClick={() => edit(selected)}
                      >
                        {tr("Chỉnh sửa", "Edit")}
                      </button>
                    )}
                  </div>
                  {composer ?? (
                    <dl className={styles.factRows}>
                      {[
                        ["Level", selectedFields?.level],
                        [
                          tr("Bộ phận", "Department"),
                          selectedFields?.department,
                        ],
                        ["Function", selectedFields?.function],
                        [tr("Mức lương", "Salary"), formatSalary(selected)],
                        [
                          tr("Ngày dự kiến onboard", "Expected onboarding"),
                          selectedFields?.start_date,
                        ],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value || "—"}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </section>
                <section className={styles.panel}>
                  <OfferAssessment assessment={assessment} />
                  {manager && selected.can_edit ? (
                    <fieldset
                      className={styles.finalDecision}
                      disabled={frozen}
                    >
                      <legend>
                        {tr(
                          "Quyết định cuối của hiring team",
                          "Final team decision",
                        )}{" "}
                        <span
                          className={styles.requiredMark}
                          aria-hidden="true"
                        >
                          *
                        </span>
                      </legend>
                      <div>
                        {[
                          [
                            "PROCEED",
                            tr("Tiếp tục làm offer", "Proceed to offer"),
                          ],
                          ["HOLD", tr("Tạm giữ", "Hold")],
                          ["DECLINE", tr("Không tiếp tục", "Do not proceed")],
                        ].map(([value, label]) => (
                          <label key={value}>
                            <input
                              type="radio"
                              name="final-team-decision"
                              value={value}
                              checked={teamDecision === value}
                              onChange={() => {
                                setTeamDecision(value as TeamDecision);
                              }}
                            />
                            {label}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  ) : (
                    <h4 className={styles.finalLabel}>
                      {tr(
                        "Quyết định cuối của hiring team",
                        "Final team decision",
                      )}
                    </h4>
                  )}
                  {selected.can_edit ? (
                    <p className={styles.small}>
                      {tr(
                        "Lưu nháp để xác nhận quyết định. Chỉ quyết định Tiếp tục làm offer mới đủ điều kiện gửi duyệt.",
                        "Save the draft to confirm the decision. Submission requires a saved Proceed to offer decision.",
                      )}
                    </p>
                  ) : (
                    <p className={styles.small}>
                      {teamDecisionLabel(selectedFields?.team_decision, en)}
                    </p>
                  )}
                </section>
              </div>
              <aside className={`${styles.panel} ${styles.approvalPanel}`}>
                <ProposalProgress offer={selected} />
                <h3>{tr("Phê duyệt", "Approval")}</h3>
                {manager && selected.can_edit ? (
                  <>
                    <label>
                      {tr("Người duyệt DH / CEO", "DH / CEO approver")}
                      <select
                        value={approverId}
                        disabled={frozen}
                        onChange={(e) => {
                          setApproverId(e.target.value);
                        }}
                      >
                        <option value="">
                          {tr("Chọn người duyệt", "Select approver")}
                        </option>
                        {setup.approvers
                          .filter((a) => a.id !== identity.id)
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.display_name ||
                                tr(
                                  "Người duyệt chưa có tên",
                                  "Unnamed approver",
                                )}
                            </option>
                          ))}
                      </select>
                    </label>
                    <p className={styles.small}>
                      {tr(
                        "Chỉ người được phân công duyệt offer của Job này mới có thể duyệt đề xuất.",
                        "Only assigned offer approvers can review this proposal.",
                      )}
                    </p>
                    {!setup.approvers.some((a) => a.id !== identity.id) && (
                      <p className={styles.small}>
                        {tr(
                          "Job chưa có người duyệt DH/CEO đủ điều kiện.",
                          "This Job has no eligible DH/CEO approver.",
                        )}
                      </p>
                    )}
                    <label>
                      {tr("Mẫu Offer Letter", "Offer Letter template")}
                      <select
                        value={templateId}
                        disabled={frozen}
                        onChange={(e) => {
                          setTemplateId(e.target.value);
                        }}
                      >
                        <option value="">
                          {tr("Chọn mẫu", "Select template")}
                        </option>
                        {setup.templates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} · v{t.version}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className={styles.approvalActions}>
                      {submissionBlocker && (
                        <p className={styles.small} role="status">
                          {submissionBlocker}
                        </p>
                      )}
                      {currentStage && currentStage.inOffer !== true && (
                        <button
                          type="button"
                          className={styles.link}
                          disabled={frozen}
                          onClick={() => {
                            setStage(null);
                            setStageCheck((check) => check + 1);
                          }}
                        >
                          {tr("Kiểm tra lại cột Offer", "Recheck Offer stage")}
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.primary}
                        disabled={frozen || !!submissionBlocker}
                        onClick={() =>
                          void mutate({
                            action: "submit",
                            request_id: crypto.randomUUID(),
                            offer_id: selected.id,
                            expected_revision: selected.revision,
                            approver_id: approverId,
                            template_id: templateId,
                          })
                        }
                      >
                        {tr("Gửi duyệt", "Submit for approval")}
                      </button>
                      {showComposer ? (
                        <button
                          type="submit"
                          form="review-offer-draft-form"
                          disabled={frozen}
                        >
                          {tr("Lưu nháp", "Save draft")}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={frozen}
                          onClick={() =>
                            saveDraft(
                              selected.fields,
                              selected.application_id,
                              selected,
                            )
                          }
                        >
                          {tr("Lưu nháp", "Save draft")}
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <dl className={styles.factRows}>
                    <div>
                      <dt>{tr("Trạng thái", "Status")}</dt>
                      <dd>{status(selected.status)}</dd>
                    </div>
                    <div>
                      <dt>{tr("Người duyệt", "Approver")}</dt>
                      <dd>{approverName}</dd>
                    </div>
                  </dl>
                )}
              </aside>
            </div>
          ) : (
            <div className={styles.grid}>
              <section className={styles.panel}>
                <div className={styles.panelHeading}>
                  <div>
                    <h3>{tr("Danh sách đề xuất", "Proposals")}</h3>
                    {!embedded && (
                      <p className={styles.small}>
                        {rows.length}{" "}
                        {tr("đề xuất trên trang này", "proposals on this page")}
                      </p>
                    )}
                  </div>
                  {embedded ? (
                    <button
                      type="button"
                      disabled={frozen}
                      onClick={() => void reload()}
                    >
                      <RefreshCw size={15} />
                      {tr("Tải lại danh sách", "Refresh list")}
                    </button>
                  ) : (
                    <span className={styles.count}>{filteredRows.length}</span>
                  )}
                </div>
                <div className={styles.filters}>
                  <label className={styles.search}>
                    <Search size={16} />
                    <input
                      aria-label={tr(
                        "Tìm đề xuất trong trang",
                        "Search proposals in page",
                      )}
                      placeholder={tr(
                        "Tên ứng viên, Job hoặc bộ phận…",
                        "Candidate, Job or department…",
                      )}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </label>
                  <select
                    aria-label={tr(
                      "Lọc trạng thái đề xuất",
                      "Filter proposal status",
                    )}
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="ALL">
                      {tr("Tất cả trạng thái", "All statuses")}
                    </option>
                    {[
                      "DRAFT",
                      "PENDING",
                      "APPROVED",
                      "REJECTED",
                      "SENT",
                      "ACCEPTED",
                      "DECLINED",
                      "WITHDRAWN",
                      "EXPIRED",
                    ].map((s) => (
                      <option key={s} value={s}>
                        {status(s)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={styles.scroll}>
                  <table>
                    <thead>
                      <tr>
                        <th>{tr("Ứng viên", "Candidate")}</th>
                        <th>{tr("Gói lương", "Compensation")}</th>
                        <th>Level</th>
                        <th>{tr("Trạng thái", "Status")}</th>
                        <th>{tr("Phiên bản", "Version")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.map((o) => (
                        <tr
                          key={o.id}
                          className={
                            selected?.id === o.id ? styles.selectedRow : ""
                          }
                        >
                          <td>
                            <button
                              className={styles.link}
                              disabled={frozen}
                              onClick={() => void choose(o.id)}
                            >
                              {o.snapshot?.candidate_name || o.candidate_name}
                            </button>
                            <small className={styles.jobName}>
                              {o.snapshot?.job_title || o.job_title}
                            </small>
                          </td>
                          <td className={styles.compensation}>
                            {formatSalary(o)}
                          </td>
                          <td>{o.fields.level}</td>
                          <td>
                            <span
                              className={styles.badge}
                              data-status={o.status}
                            >
                              {status(o.status)}
                            </span>
                          </td>
                          <td>{embedded ? `v${o.version}` : o.version}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!filteredRows.length && (
                  <div className={styles.empty} role="status">
                    <strong>
                      {rows.length === 0
                        ? tr(
                            "Job này chưa có Offer Proposal.",
                            "This Job has no Offer Proposals yet",
                          )
                        : tr(
                            "Không tìm thấy đề xuất theo bộ lọc này.",
                            "No proposals match this filter.",
                          )}
                    </strong>
                    <p>
                      {rows.length === 0
                        ? manager
                          ? readyCandidates.length
                            ? readyCandidateHint
                            : tr(
                                "Đưa ứng viên vào cột Offer, rồi chọn Tạo đề xuất.",
                                "Move a candidate to Offer, then select New proposal.",
                              )
                          : tr(
                              "Đề xuất sẽ xuất hiện tại đây sau khi được gửi.",
                              "Proposals will appear here after submission.",
                            )
                        : tr(
                            "Thử chọn “Tất cả trạng thái” hoặc xóa nội dung tìm kiếm.",
                            "Choose “All statuses” or clear the search.",
                          )}
                    </p>
                    {rows.length > 0 && (filter !== "ALL" || search.trim()) && (
                      <button
                        type="button"
                        className={styles.clearFilter}
                        onClick={() => {
                          setFilter("ALL");
                          setSearch("");
                        }}
                      >
                        {tr("Xóa bộ lọc", "Clear filters")}
                      </button>
                    )}
                  </div>
                )}
                {embedded && (
                  <p className={styles.proposalCount}>
                    {filteredRows.length}{" "}
                    {tr("đề xuất trên trang này", "proposals on this page")}
                  </p>
                )}
                {readyCandidates.length > 0 && (
                  <section
                    className={styles.readyCandidates}
                    aria-labelledby="ready-offer-candidates"
                  >
                    <h3 id="ready-offer-candidates">
                      {tr("Ứng viên ở cột Offer", "Candidates in Offer")}
                    </h3>
                    <p className={styles.small}>
                      {tr(
                        "Đã vào cột Offer, chưa có đề xuất.",
                        "In Offer stage and awaiting a proposal.",
                      )}
                    </p>
                    {matchingReadyCandidates.length ? (
                      <ul>
                        {matchingReadyCandidates.map((candidate) => (
                          <li key={candidate.application_id}>
                            <button
                              type="button"
                              className={styles.link}
                              disabled={frozen}
                              onClick={() =>
                                openComposer(candidate.application_id)
                              }
                            >
                              {candidate.candidate_name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className={styles.small}>
                        {tr(
                          "Không tìm thấy ứng viên theo tên.",
                          "No candidates match this search.",
                        )}
                      </p>
                    )}
                  </section>
                )}
                {(!embedded || offset > 0 || rows.length >= 25) && (
                  <div className={styles.bar}>
                    <button
                      disabled={frozen || offset === 0}
                      onClick={() => {
                        const n = Math.max(0, offset - 25);
                        setOffset(n);
                        void refreshRows(n).catch((e) => setError(String(e)));
                      }}
                    >
                      {tr("Trước", "Previous")}
                    </button>
                    <span>{offset / 25 + 1}</span>
                    <button
                      disabled={frozen || rows.length < 25}
                      onClick={() => {
                        const n = offset + 25;
                        setOffset(n);
                        void refreshRows(n).catch((e) => setError(String(e)));
                      }}
                    >
                      {tr("Tiếp", "Next")}
                    </button>
                  </div>
                )}
                {!embedded && composer}
              </section>
              <aside className={`${styles.panel} ${styles.detailPanel}`}>
                <h2>
                  {(!embedded &&
                    (selected?.snapshot?.candidate_name ||
                      selected?.candidate_name)) ||
                    tr("Chi tiết đề xuất", "Proposal details")}
                </h2>
                {!selected && embedded && !rows.length ? (
                  <div className={styles.proposalPlaceholder}>
                    <h3>
                      {tr(
                        "Chưa có đề xuất để xem",
                        "No proposal to review yet",
                      )}
                    </h3>
                    <ProposalProgress includeResponse />
                    <dl className={styles.factRows}>
                      {[
                        tr("Mức lương", "Salary"),
                        "Level",
                        tr("Ngày dự kiến onboard", "Expected onboarding"),
                        tr("Người duyệt", "Approver"),
                      ].map((label) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>—</dd>
                        </div>
                      ))}
                    </dl>
                    <section className={styles.assessmentSummary}>
                      <h3>
                        {tr(
                          "Đánh giá của hiring team",
                          "Hiring team assessment",
                        )}
                      </h3>
                      <p className={styles.small}>
                        {tr(
                          "Đánh giá sẽ xuất hiện tại đây khi có đề xuất.",
                          "Assessment appears here when a proposal is available.",
                        )}
                      </p>
                    </section>
                    <dl
                      className={`${styles.factRows} ${styles.deliveryFacts}`}
                    >
                      <div>
                        <dt>Offer Letter</dt>
                        <dd>—</dd>
                      </div>
                      <div>
                        <dt>{tr("Phản hồi ứng viên", "Candidate response")}</dt>
                        <dd>—</dd>
                      </div>
                    </dl>
                    {manager && (
                      <p className={styles.stageNote}>
                        <CircleAlert size={16} aria-hidden="true" />
                        {readyCandidates.length
                          ? readyCandidateHint
                          : tr(
                              "Đưa ứng viên vào cột Offer, rồi chọn Tạo đề xuất.",
                              "Move the candidate to Offer, then select New proposal.",
                            )}
                      </p>
                    )}
                  </div>
                ) : !selected ? (
                  <div className={styles.detailEmpty}>
                    <ShieldCheck size={34} />
                    <h3>{tr("Chọn một đề xuất", "Select a proposal")}</h3>
                    <p>
                      {tr(
                        "Chọn tên ứng viên trong danh sách bên trái để xem chi tiết.",
                        "Select a candidate in the list to view its details.",
                      )}
                    </p>
                  </div>
                ) : (
                  <>
                    {embedded ? (
                      <>
                        <div className={styles.sectionTitle}>
                          <div>
                            <h3>
                              {selected.snapshot?.candidate_name ||
                                selected.candidate_name}
                            </h3>
                            <p className={styles.small}>
                              {selected.snapshot?.job_title ||
                                selected.job_title}{" "}
                              · {tr("Đề xuất", "Proposal")} v{selected.version}
                            </p>
                          </div>
                          <span
                            className={styles.badge}
                            data-status={selected.status}
                          >
                            {status(selected.status)}
                          </span>
                        </div>
                        <ProposalProgress offer={selected} includeResponse />
                        <dl className={styles.factRows}>
                          {[
                            [tr("Mức lương", "Salary"), formatSalary(selected)],
                            ["Level", selectedFields?.level],
                            [
                              tr("Ngày dự kiến onboard", "Expected onboarding"),
                              selectedFields?.start_date,
                            ],
                            [tr("Người duyệt", "Approver"), approverName],
                          ].map(([label, value]) => (
                            <div key={label}>
                              <dt>{label}</dt>
                              <dd>{value || "—"}</dd>
                            </div>
                          ))}
                        </dl>
                        <OfferAssessment
                          decision={selectedFields?.team_decision}
                          assessment={assessment}
                          onReview={() => openReview(selected)}
                          disabled={frozen}
                        />
                        <dl
                          className={`${styles.factRows} ${styles.deliveryFacts}`}
                        >
                          <div>
                            <dt>Offer Letter</dt>
                            <dd data-sent={!!letterSent}>
                              {letterSent
                                ? tr("Đã gửi", "Sent")
                                : tr("Chưa gửi", "Not sent")}
                            </dd>
                          </div>
                          <div>
                            <dt>
                              {tr("Phản hồi ứng viên", "Candidate response")}
                            </dt>
                            <dd data-sent={!!letterSent}>
                              {!letterSent
                                ? tr("Chưa gửi", "Not sent")
                                : ["ACCEPTED", "DECLINED", "EXPIRED"].includes(
                                      selected.status,
                                    )
                                  ? status(selected.status)
                                  : tr("Chờ phản hồi", "Awaiting response")}
                            </dd>
                          </div>
                        </dl>
                        {stageNote}
                        {manager && selected.can_edit && (
                          <button
                            className={styles.primary}
                            disabled={frozen}
                            onClick={() => openReview(selected)}
                          >
                            {tr("Rà soát đề xuất", "Review proposal")}
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <p
                          className={styles.badge}
                          data-status={selected.status}
                        >
                          {status(selected.status)} · v{selected.version}
                        </p>
                        <div className={styles.packageSummary}>
                          <small>
                            {tr("GÓI LƯƠNG ĐỀ XUẤT", "PROPOSED COMPENSATION")}
                          </small>
                          <strong>{formatSalary(selected)}</strong>
                          <span>
                            {selected.snapshot?.job_title || selected.job_title}{" "}
                            · {selected.fields.level}
                          </span>
                        </div>
                        <div className={styles.approver}>
                          <ShieldCheck size={17} />
                          <div>
                            <small>
                              {tr("Người duyệt DH / CEO", "DH / CEO approver")}
                            </small>
                            <strong>
                              {setup.approvers.find(
                                (a) => a.id === selected.approver_id,
                              )?.display_name ||
                                (selected.can_approve
                                  ? tr(
                                      "Bạn được chỉ định duyệt",
                                      "Assigned to you",
                                    )
                                  : selected.approver_id
                                    ? tr(
                                        "Người duyệt đã được chỉ định",
                                        "Assigned approver",
                                      )
                                    : tr(
                                        "Chưa chọn người duyệt",
                                        "Not yet assigned",
                                      ))}
                            </strong>
                          </div>
                        </div>
                        <dl className={styles.facts}>
                          {[
                            [
                              tr("Bộ phận", "Department"),
                              (selected.snapshot || selected.fields).department,
                            ],
                            [
                              "Function",
                              (selected.snapshot || selected.fields).function,
                            ],
                            [
                              "Level",
                              (selected.snapshot || selected.fields).level,
                            ],
                            [
                              tr("Ngày dự kiến onboard", "Expected onboarding"),
                              (selected.snapshot || selected.fields).start_date,
                            ],
                            [
                              tr("Phúc lợi", "Benefits"),
                              (selected.snapshot || selected.fields).benefits ||
                                "—",
                            ],
                          ].map(([label, value]) => (
                            <div key={label}>
                              <dt>{label}</dt>
                              <dd>{value}</dd>
                            </div>
                          ))}
                        </dl>
                        {selected.fields.notes && (
                          <p>{selected.fields.notes}</p>
                        )}
                        {selected.can_edit && manager && (
                          <button
                            className={styles.primary}
                            disabled={frozen}
                            onClick={() => openReview(selected)}
                          >
                            {tr("Rà soát đề xuất", "Review proposal")}
                          </button>
                        )}
                      </>
                    )}
                    {manager &&
                      ["DRAFT", "PENDING", "APPROVED"].includes(
                        selected.status,
                      ) && (
                        <section>
                          <label>
                            {tr(
                              "Lý do rút đề xuất để sửa",
                              "Reason to withdraw and revise",
                            )}
                            <textarea
                              disabled={frozen}
                              maxLength={4000}
                              value={withdrawNote}
                              onChange={(e) => setWithdrawNote(e.target.value)}
                            />
                          </label>
                          <button
                            disabled={frozen || !withdrawNote.trim()}
                            onClick={() =>
                              void mutate({
                                action: "withdraw",
                                request_id: crypto.randomUUID(),
                                offer_id: selected.id,
                                note: withdrawNote,
                              })
                            }
                          >
                            {tr(
                              "Rút đề xuất để lập bản mới",
                              "Withdraw to create a revised proposal",
                            )}
                          </button>
                        </section>
                      )}
                    {selected.can_approve && (
                      <>
                        <label>
                          {tr(
                            "Nhận xét; bắt buộc khi từ chối",
                            "Comment; required for rejection",
                          )}
                          <textarea
                            maxLength={4000}
                            disabled={frozen}
                            value={decisionNote}
                            onChange={(e) => setDecisionNote(e.target.value)}
                          />
                        </label>
                        <p className={styles.small}>
                          {tr(
                            "Duyệt sẽ tự xếp hàng gửi Offer Letter cho ứng viên.",
                            "Approval automatically queues the Offer Letter to the candidate.",
                          )}
                        </p>
                        <div className={styles.bar}>
                          <button
                            className={styles.primary}
                            disabled={frozen}
                            onClick={() =>
                              void mutate({
                                action: "decide",
                                request_id: crypto.randomUUID(),
                                offer_id: selected.id,
                                approve: true,
                                note: decisionNote,
                              })
                            }
                          >
                            {tr("Phê duyệt", "Approve")}
                          </button>
                          <button
                            disabled={frozen || !decisionNote.trim()}
                            onClick={() =>
                              void mutate({
                                action: "decide",
                                request_id: crypto.randomUUID(),
                                offer_id: selected.id,
                                approve: false,
                                note: decisionNote,
                              })
                            }
                          >
                            {tr("Từ chối", "Reject")}
                          </button>
                        </div>
                      </>
                    )}
                    {selected.decision_note && (
                      <p>
                        {tr("Nhận xét duyệt", "Decision note")}:{" "}
                        {selected.decision_note}
                      </p>
                    )}
                    <h3>{tr("Email và tài liệu", "Email and documents")}</h3>
                    {selected.deliveries.map((d) => (
                      <div className={styles.notice} key={d.id}>
                        <strong>
                          {d.kind === "APPROVAL_REQUEST"
                            ? tr("Đề xuất nội bộ", "Internal proposal")
                            : tr(
                                "Offer Letter cho ứng viên",
                                "Candidate Offer Letter",
                              )}
                        </strong>
                        <p>{d.state}</p>
                        {d.state === "UNCERTAIN" && (
                          <p>
                            {tr(
                              "Chưa rõ kết quả gửi. Cần đối soát hộp thư trước khi gửi lại.",
                              "Send outcome uncertain. Reconcile mailbox evidence before any resend.",
                            )}
                          </p>
                        )}
                        {manager && d.state === "FAILED" && (
                          <button
                            disabled={frozen}
                            onClick={() =>
                              void mutate({
                                action: "retry_delivery",
                                delivery_id: d.id,
                              })
                            }
                          >
                            {tr("Thử lại tác vụ chưa gửi", "Retry unsent task")}
                          </button>
                        )}
                        {d.drive_pdf_id &&
                          /^[A-Za-z0-9_-]+$/.test(d.drive_pdf_id) && (
                            <a
                              target="_blank"
                              rel="noopener noreferrer"
                              href={`https://drive.google.com/file/d/${d.drive_pdf_id}/view`}
                            >
                              {tr(
                                "Mở Offer Letter trên Drive",
                                "Open Offer Letter in Drive",
                              )}
                            </a>
                          )}
                      </div>
                    ))}
                    <h3>
                      {tr("Lịch sử", "History")}{" "}
                      <span className={styles.small}>GMT+7</span>
                    </h3>
                    <ol className={styles.events}>
                      {selected.events.map((e, i) => (
                        <li key={`${e.at}-${i}`}>
                          {e.type} · {e.actor_name || "—"} ·{" "}
                          {new Date(e.at).toLocaleString(
                            en ? "en-GB" : "vi-VN",
                            {
                              timeZone: "Asia/Ho_Chi_Minh",
                            },
                          )}
                        </li>
                      ))}
                    </ol>
                  </>
                )}
              </aside>
            </div>
          )}
          {admin && browsing && (
            <details className={`${styles.panel} ${styles.admin}`}>
              <summary>
                <SlidersHorizontal size={18} />
                {tr(
                  "Cấu hình người duyệt & mẫu thư",
                  "Approvers & template settings",
                )}
                {embedded && (
                  <span className={styles.adminOnly}>
                    {tr("Chỉ Admin", "Admin only")}
                  </span>
                )}
                <ChevronRight size={17} />
              </summary>
              <h2>
                {tr(
                  "Admin: Người duyệt và mẫu thư",
                  "Admin: approvers and templates",
                )}
              </h2>
              <p>
                {tr(
                  "Quyền người duyệt áp dụng cho Job đang chọn. Tài khoản phải đăng nhập ATS ít nhất một lần.",
                  "Approval grants apply to the selected Job. The user must have signed in to ATS at least once.",
                )}
              </p>
              <div className={styles.form}>
                <label>
                  Email DH / CEO
                  <input
                    type="email"
                    disabled={frozen}
                    value={grantEmail}
                    onChange={(e) => setGrantEmail(e.target.value)}
                  />
                </label>
                <div className={styles.bar}>
                  <button
                    disabled={frozen || !jobId || !grantEmail}
                    onClick={() =>
                      void mutate({
                        action: "grant_approver_email",
                        job_id: jobId,
                        email: grantEmail,
                        enabled: true,
                      })
                    }
                  >
                    {tr("Cấp quyền", "Grant")}
                  </button>
                  <button
                    disabled={frozen || !jobId || !grantEmail}
                    onClick={() =>
                      void mutate({
                        action: "grant_approver_email",
                        job_id: jobId,
                        email: grantEmail,
                        enabled: false,
                      })
                    }
                  >
                    {tr("Thu hồi", "Revoke")}
                  </button>
                </div>
                <label>
                  {tr("Tên mẫu thư", "Template name")}
                  <input
                    disabled={frozen}
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                  />
                </label>
                <label>
                  {tr(
                    "Link Google Docs của mẫu thư",
                    "Template Google Docs URL",
                  )}
                  <input
                    disabled={frozen}
                    value={templateDrive}
                    onChange={(e) => setTemplateDrive(e.target.value)}
                  />
                </label>
                <label>
                  {tr("Phiên bản mẫu", "Template version")}
                  <input
                    type="number"
                    min="1"
                    disabled={frozen}
                    value={templateVersion}
                    onChange={(e) => setTemplateVersion(e.target.value)}
                  />
                </label>
                <button
                  disabled={frozen || !templateName || !templateDrive}
                  onClick={() => {
                    const id = templateDrive.match(
                      /^https:\/\/docs\.google\.com\/document\/d\/([A-Za-z0-9_-]+)/,
                    )?.[1];
                    if (!id) {
                      setError(
                        tr(
                          "Nhập link Google Docs hợp lệ.",
                          "Enter a valid Google Docs URL.",
                        ),
                      );
                      return;
                    }
                    void mutate({
                      action: "register_template",
                      name: templateName,
                      drive_file_id: id,
                      version: Number(templateVersion),
                    });
                  }}
                >
                  {tr("Đăng ký mẫu thư", "Register template")}
                </button>
              </div>
              <p className={styles.small}>
                {tr(
                  "Mỗi phiên bản dùng một file mẫu riêng. Đăng ký mẫu không tự cấp quyền Drive hoặc bật gửi email.",
                  "Use a separate source document per template version. Registration does not grant Drive access or enable email.",
                )}
              </p>
            </details>
          )}
        </>
      )}
    </Container>
  );
}
