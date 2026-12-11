import { getClient } from "./supabase";

/** TEST migration application_outcomes_and_weekly_20261208. */
export type RejectReason = "FAILED_CV" | "FAILED_PHONE_SCREEN" | "FAILED_INTERVIEW" | "SALARY_MISMATCH" | "POSITION_FILLED" | "OTHER_REJECT";
export type WithdrawReason = "ACCEPTED_OTHER_OFFER" | "COMPENSATION" | "NO_RESPONSE" | "PERSONAL" | "OTHER_WITHDRAW";
export type OutcomeReason = RejectReason | WithdrawReason;
export type CloseKind = "REJECT" | "WITHDRAW";

export type ApplicationState = {
  application_id: string; status: string; stage: string;
  outcome_reason: OutcomeReason | null; outcome_note: string | null; closed_from_stage: string | null;
  closed_round: number | null; closed_at: string | null; interview_round: number;
  next_interview_at: string | null; awaiting_feedback: boolean; last_interview_at: string | null;
  offer_status: string | null; offer_expires_at: string | null;
};
export type ActivityKind = "NEW" | "MOVED_SCREEN" | "MOVED_INTERVIEW" | "OFFER_READY" | "HIRED" | "INTERVIEW_SCHEDULED"
  | "INTERVIEW_HELD" | "OFFER" | "OFFER_DECLINED" | "REJECTED" | "WITHDRAWN";
export type ActivityEvent = {
  at: string; application_id: string; candidate_name: string; kind: ActivityKind;
  round: number | null; outcome: string | null; detail: string | null;
};

export const REJECT_REASONS: RejectReason[] = ["FAILED_CV", "FAILED_PHONE_SCREEN", "FAILED_INTERVIEW", "SALARY_MISMATCH", "POSITION_FILLED", "OTHER_REJECT"];
export const WITHDRAW_REASONS: WithdrawReason[] = ["ACCEPTED_OTHER_OFFER", "COMPENSATION", "NO_RESPONSE", "PERSONAL", "OTHER_WITHDRAW"];
const reasonLabels: Record<OutcomeReason, [string, string]> = {
  FAILED_CV: ["Không đạt CV / không phù hợp", "Not a fit on CV"],
  FAILED_PHONE_SCREEN: ["Không đạt phone screen", "Failed phone screen"],
  FAILED_INTERVIEW: ["Không đạt phỏng vấn", "Failed interview"],
  SALARY_MISMATCH: ["Lương / kỳ vọng không khớp", "Salary expectations don't match"],
  POSITION_FILLED: ["Vị trí đã tuyển đủ", "Position already filled"],
  OTHER_REJECT: ["Khác", "Other"],
  ACCEPTED_OTHER_OFFER: ["Nhận offer khác", "Accepted another offer"],
  COMPENSATION: ["Lương / phúc lợi", "Pay or benefits"],
  NO_RESPONSE: ["Không phản hồi / không đến PV", "No response or no-show"],
  PERSONAL: ["Lý do cá nhân", "Personal reasons"],
  OTHER_WITHDRAW: ["Khác", "Other"],
};
export const reasonLabel = (reason: string | null | undefined, en: boolean) =>
  reason && reason in reasonLabels ? reasonLabels[reason as OutcomeReason][en ? 1 : 0] : "";

/** Reason suggested from the stage the candidate is at. */
export function suggestedRejectReason(stage: string): RejectReason {
  return stage === "INTERVIEW" ? "FAILED_INTERVIEW" : stage === "SCREEN" ? "FAILED_PHONE_SCREEN" : "FAILED_CV";
}

const errors: Record<string, [string, string]> = {
  APPLICATION_HAS_SCHEDULED_INTERVIEW: ["Ứng viên còn lịch phỏng vấn chưa diễn ra. Hãy hủy lịch trước.", "This candidate still has a scheduled interview. Cancel it first."],
  APPLICATION_HAS_OPEN_OFFER: ["Ứng viên đang có offer. Hãy rút offer trước.", "This candidate has an open offer. Withdraw it first."],
  APPLICATION_NOT_CLOSABLE: ["Chỉ kết thúc được hồ sơ đang xử lý ở Mới, Sơ loại hoặc Phỏng vấn.", "Only active candidates in New, Screening or Interview can be closed."],
  APPLICATION_NOT_CLOSED: ["Hồ sơ này đang xử lý, không cần mở lại.", "This application is already active."],
  APPLICATION_ACCESS_REQUIRED: ["Chỉ Admin hoặc TA được phân công mới làm được thao tác này.", "Only an Admin or the assigned TA can do this."],
  NOTE_REQUIRED: ["Cần ghi chú khi chọn lý do Khác.", "Add a note when the reason is Other."],
  INVALID_REASON: ["Lý do không hợp lệ.", "Choose a valid reason."],
  ACCESS_DENIED: ["Bạn không có quyền xem dữ liệu này.", "You do not have access to this data."],
  JOB_NOT_OPEN: ["Job không ở trạng thái Đang tuyển nên không thao tác được.", "This Job is not open."],
  HEADCOUNT_FULL: ["Job đã đủ HC (tính cả người đã nhận offer).", "This Job's headcount is already filled, counting accepted offers."],
  INTERVIEW_REQUIRED_BEFORE_OFFER: ["Cần phỏng vấn xong ít nhất 1 vòng trước khi offer.", "Finish at least one interview round before an offer."],
  INTERVIEW_NOT_PASSED: ["Vòng phỏng vấn cuối bị đánh Không đạt nên không offer được.", "The last interview round was not passed."],
  REJECTION_MAIL_WORKER_OFFLINE: ["Bộ gửi email (Apps Script) đang tạm ngưng. Thử lại sau vài phút hoặc tắt gửi email.", "The email worker (Apps Script) is offline. Try again in a few minutes or turn off email."],
  PREVIEW_TEST_MAILBOX_REQUIRED: ["Preview chỉ gửi tới hộp thư TEST; email này không nằm trong danh sách cho phép.", "Preview only sends to TEST mailboxes; this address is not allowed."],
  INVALID_EMAIL_SCHEDULE: ["Thời gian gửi không hợp lệ (chọn thời điểm trong tương lai, tối đa 90 ngày).", "Invalid delivery time (pick a future time within 90 days)."],
  INVALID_EMAIL_CONTENT: ["Tiêu đề hoặc nội dung email không hợp lệ.", "The email subject or message is not valid."],
  REJECTION_MAIL_SENDING: ["Email đang được gửi, thử lại sau ít phút.", "The email is being sent right now; try again in a few minutes."],
  NOT_POSITION_FILLED: ["Hồ sơ không còn ở trạng thái đóng vì đã tuyển đủ.", "This application is no longer closed as Position filled."],
  ALREADY_QUEUED: ["Email cho ứng viên này đã được lên lịch hoặc đã gửi.", "An email for this candidate is already scheduled or sent."],
  JOB_NOT_FILLED: ["Job chưa đủ HC nên chưa đóng hàng loạt được.", "The Job is not filled yet."],
};
const MISSING_FN = /Could not find the function|does not exist|PGRST202/i;
export function outcomeError(cause: unknown, en: boolean): string {
  const raw = cause instanceof Error ? cause.message : String((cause as { message?: string })?.message ?? cause);
  if (MISSING_FN.test(raw)) return en ? "This feature needs the TEST database update first." : "Cần chạy bản cập nhật database TEST trước khi dùng tính năng này.";
  const key = Object.keys(errors).find((k) => raw.includes(k));
  return key ? errors[key][en ? 1 : 0] : raw;
}
export const isMissingFunction = (cause: unknown) => MISSING_FN.test(cause instanceof Error ? cause.message : String(cause));

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const closeApplication = (applicationId: string, kind: CloseKind, reason: OutcomeReason, note: string) =>
  rpc<{ application_id: string; changed: boolean }>("ats_close_application", {
    p_application_id: applicationId, p_kind: kind, p_reason: reason, p_note: note.trim() || null, p_request_id: crypto.randomUUID(),
  });
export const reopenApplication = (applicationId: string) =>
  rpc<{ application_id: string; changed: boolean; stage?: string }>("ats_reopen_application", { p_application_id: applicationId, p_request_id: crypto.randomUUID() });
export const closeRemainingApplications = (jobId: string) =>
  rpc<{ closed: number; skipped: number }>("ats_close_remaining_applications", { p_job_id: jobId });
/** Places taken: hired + accepted offers still waiting for onboarding. */
export const filledCount = (states: ApplicationState[]) =>
  states.filter((s) => s.stage === "HIRED" || (s.status === "ACTIVE" && s.offer_status === "ACCEPTED")).length;
export const listApplicationStates = (jobId: string) => rpc<ApplicationState[]>("ats_application_states", { p_job_id: jobId });
export const listJobActivity = (jobId: string, from: Date, to: Date) =>
  rpc<ActivityEvent[]>("ats_job_activity", { p_job_id: jobId, p_from: from.toISOString(), p_to: to.toISOString() });

/* ---------- Status shown in the Pipeline table ---------- */
export type StatusTone = "blue" | "orange" | "purple" | "green" | "red" | "grey";
export type StatusView = { label: string; sub?: string; tone: StatusTone };

const VN_OFFSET_MS = 7 * 3600_000;
const shortDate = (iso: string) => { const d = new Date(new Date(iso).getTime() + VN_OFFSET_MS); return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const shortDateTime = (iso: string) => { const d = new Date(new Date(iso).getTime() + VN_OFFSET_MS); return `${shortDate(iso)} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
const daysAgo = (iso: string, now: Date) => Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000));

export function statusView(s: ApplicationState, en: boolean, now = new Date()): StatusView {
  const round = (n: number | null | undefined) => (n ? (en ? `Round ${n}` : `Vòng ${n}`) : "");
  if (s.status === "WITHDRAWN") return { label: en ? "Withdrew" : "Ứng viên rút", sub: [reasonLabel(s.outcome_reason, en), s.closed_at && shortDate(s.closed_at)].filter(Boolean).join(" · "), tone: "grey" };
  if (s.status === "REJECTED") {
    const label = s.outcome_reason === "FAILED_CV" ? (en ? "Failed CV" : "Rớt CV")
      : s.outcome_reason === "FAILED_PHONE_SCREEN" ? (en ? "Failed phone screen" : "Rớt phone screen")
      : s.outcome_reason === "FAILED_INTERVIEW" ? (en ? "Failed interview" : "Rớt phỏng vấn")
      : (en ? "Rejected" : "Đã loại");
    const why = s.outcome_reason && s.outcome_reason !== "FAILED_CV" && s.outcome_reason !== "FAILED_PHONE_SCREEN" && s.outcome_reason !== "FAILED_INTERVIEW" ? reasonLabel(s.outcome_reason, en) : "";
    return { label, sub: [round(s.closed_round), why, s.closed_at && shortDate(s.closed_at)].filter(Boolean).join(" · "), tone: "red" };
  }
  if (s.status === "HIRED" || s.stage === "HIRED") return { label: en ? "Hired" : "Đã tuyển", tone: "green" };
  switch (s.offer_status) {
    case "PENDING": return { label: en ? "Offer awaiting approval" : "Chờ duyệt offer", tone: "purple" };
    case "APPROVED": return { label: en ? "Offer approved" : "Offer đã duyệt", sub: en ? "Ready to send" : "Sẵn sàng gửi", tone: "purple" };
    case "SENT": return { label: en ? "Offer sent" : "Đã gửi offer", sub: s.offer_expires_at ? `${en ? "Expires" : "Hết hạn"} ${shortDate(s.offer_expires_at)}` : undefined, tone: "purple" };
    case "ACCEPTED": return { label: en ? "Awaiting onboarding" : "Chờ onboard", sub: en ? "Offer accepted" : "Đã nhận offer", tone: "green" };
    case "DECLINED": return { label: en ? "Declined offer" : "Từ chối offer", tone: "red" };
    case "REJECTED": return { label: en ? "Offer not approved" : "Offer không được duyệt", tone: "red" };
    case "EXPIRED": return { label: en ? "Offer expired" : "Offer hết hạn", tone: "red" };
    case "WITHDRAWN": if (s.status === "ACTIVE") return { label: en ? "Offer withdrawn" : "Offer đã rút", sub: en ? "Awaiting decision" : "Chờ quyết định", tone: "grey" }; break;
  }
  if (s.next_interview_at) return { label: en ? "Interview scheduled" : "Đã lên lịch PV", sub: [round(s.interview_round), shortDateTime(s.next_interview_at)].filter(Boolean).join(" · "), tone: "blue" };
  if (s.awaiting_feedback) return { label: en ? "Awaiting feedback" : "Chờ feedback", sub: [round(s.interview_round), s.last_interview_at && (en ? `${daysAgo(s.last_interview_at, now)}d ago` : `${daysAgo(s.last_interview_at, now)} ngày trước`)].filter(Boolean).join(" · "), tone: "orange" };
  if (s.stage === "INTERVIEW") return s.interview_round
    ? { label: en ? "Passed, next round" : "Đã có kết quả", sub: round(s.interview_round), tone: "blue" }
    : { label: en ? "To schedule" : "Chờ xếp lịch PV", tone: "blue" };
  if (s.stage === "SCREEN") return { label: en ? "Screening" : "Đang sơ loại", tone: "blue" };
  if (s.stage === "NEW") return { label: en ? "To screen" : "Chờ sơ loại", tone: "blue" };
  return { label: s.stage, tone: "grey" };
}

/** Counts for the "Đã dừng" chips under the stage totals. */
export type StopGroup = "FAILED_CV" | "FAILED_PHONE_SCREEN" | "FAILED_INTERVIEW" | "OFFER_DECLINED" | "WITHDRAWN" | "OTHER";
export const STOP_GROUPS: StopGroup[] = ["FAILED_CV", "FAILED_PHONE_SCREEN", "FAILED_INTERVIEW", "OFFER_DECLINED", "WITHDRAWN", "OTHER"];
export function stopGroup(s: ApplicationState): StopGroup | null {
  if (s.status === "WITHDRAWN") return "WITHDRAWN";
  if (s.status === "REJECTED") return s.outcome_reason === "FAILED_CV" || s.outcome_reason === "FAILED_PHONE_SCREEN" || s.outcome_reason === "FAILED_INTERVIEW" ? s.outcome_reason : "OTHER";
  if (s.offer_status === "DECLINED") return "OFFER_DECLINED";
  return null;
}
export const stopGroupLabel = (g: StopGroup, en: boolean) => ({
  FAILED_CV: en ? "Failed CV" : "Rớt CV", FAILED_PHONE_SCREEN: en ? "Failed phone screen" : "Rớt phone screen",
  FAILED_INTERVIEW: en ? "Failed interview" : "Rớt phỏng vấn", OFFER_DECLINED: en ? "Declined offer" : "Từ chối offer",
  WITHDRAWN: en ? "Withdrew" : "Ứng viên rút", OTHER: en ? "Other reasons" : "Lý do khác",
})[g];
export function stopCounts(states: ApplicationState[]) {
  const out = Object.fromEntries(STOP_GROUPS.map((g) => [g, 0])) as Record<StopGroup, number>;
  for (const s of states) { const g = stopGroup(s); if (g) out[g] += 1; }
  return out;
}

/* ---------- Weekly aggregation (weeks start Monday, Vietnam time) ---------- */
export function weekStart(date: Date): Date {
  const local = new Date(date.getTime() + VN_OFFSET_MS);
  const day = (local.getUTCDay() + 6) % 7;
  const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - day);
  return new Date(start - VN_OFFSET_MS);
}
export const addWeeks = (d: Date, n: number) => new Date(d.getTime() + n * 7 * 86_400_000);
export function weekLabel(start: Date): string {
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const a = new Date(start.getTime() + VN_OFFSET_MS), b = new Date(end.getTime() + VN_OFFSET_MS);
  return a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()} – ${b.getUTCDate()}/${b.getUTCMonth() + 1}` : `${a.getUTCDate()}/${a.getUTCMonth() + 1} – ${b.getUTCDate()}/${b.getUTCMonth() + 1}`;
}

export type RoundStats = { held: number; passed: number; failed: number; pending: number; hold: number };
export type WeekStats = {
  start: Date; newApplicants: number; screened: number;
  /** Unique candidates interviewed vs. number of interview sessions held. */
  interviewed: number; interviewSessions: number; offers: number; hired: number; stopped: number;
  /** Rejected by us vs. candidate withdrew (incl. declined offer). */
  rejected: number; withdrew: number; rejectReasons: Map<string, number>; withdrawReasons: Map<string, number>;
  rounds: Map<number, RoundStats>; stops: Map<string, number>; events: ActivityEvent[];
};
const uniq = (events: ActivityEvent[]) => new Set(events.map((e) => e.application_id)).size;

/** One candidate counts once per metric per week. */
export function summarizeWeek(events: ActivityEvent[], start: Date): WeekStats {
  return summarizeRange(events, start, addWeeks(start, 1));
}
/** Same counting as summarizeWeek for any [start, end) range: one candidate counts once per metric in the range. */
export function summarizeRange(events: ActivityEvent[], start: Date, end: Date): WeekStats {
  const inWeek = events.filter((e) => { const t = new Date(e.at).getTime(); return t >= start.getTime() && t < end.getTime(); });
  const of = (...kinds: ActivityKind[]) => inWeek.filter((e) => kinds.includes(e.kind));
  const rounds = new Map<number, RoundStats>();
  for (const e of of("INTERVIEW_HELD")) {
    const n = e.round ?? 1;
    const r = rounds.get(n) ?? { held: 0, passed: 0, failed: 0, pending: 0, hold: 0 };
    r.held += 1;
    if (e.outcome === "PROCEED") r.passed += 1; else if (e.outcome === "DECLINE") r.failed += 1; else if (e.outcome === "HOLD" || e.outcome === "MIXED") r.hold += 1; else r.pending += 1;
    rounds.set(n, r);
  }
  const stops = new Map<string, number>();
  const stopEvents = of("REJECTED", "WITHDRAWN", "OFFER_DECLINED");
  for (const e of stopEvents) {
    const key = e.kind === "OFFER_DECLINED" ? "OFFER_DECLINED" : e.kind === "WITHDRAWN" ? `WITHDRAWN:${e.outcome ?? ""}` : `REJECTED:${e.outcome ?? ""}:${e.outcome === "FAILED_INTERVIEW" ? e.round ?? "" : ""}`;
    stops.set(key, (stops.get(key) ?? 0) + 1);
  }
  const rejectReasons = new Map<string, number>(), withdrawReasons = new Map<string, number>();
  for (const e of stopEvents) {
    if (e.kind === "REJECTED") { const k = `REJECTED:${e.outcome ?? ""}:${e.outcome === "FAILED_INTERVIEW" ? e.round ?? "" : ""}`; rejectReasons.set(k, (rejectReasons.get(k) ?? 0) + 1); }
    else { const k = e.kind === "OFFER_DECLINED" ? "OFFER_DECLINED" : `WITHDRAWN:${e.outcome ?? ""}`; withdrawReasons.set(k, (withdrawReasons.get(k) ?? 0) + 1); }
  }
  return {
    rejected: uniq(of("REJECTED")), withdrew: uniq(of("WITHDRAWN", "OFFER_DECLINED")), rejectReasons, withdrawReasons,
    start, newApplicants: uniq(of("NEW")), screened: uniq(of("MOVED_SCREEN")), interviewed: uniq(of("INTERVIEW_HELD")), interviewSessions: of("INTERVIEW_HELD").length,
    offers: uniq(of("OFFER").filter((e) => e.outcome !== "WITHDRAWN")), hired: uniq(of("HIRED")), stopped: uniq(stopEvents),
    rounds, stops, events: inWeek,
  };
}
export function stopKeyLabel(key: string, en: boolean): string {
  if (key === "OFFER_DECLINED") return en ? "Declined offer" : "Từ chối offer";
  const [kind, reason, round] = key.split(":");
  if (kind === "WITHDRAWN") return `${en ? "Withdrew" : "Ứng viên rút"}${reason ? ` · ${reasonLabel(reason, en)}` : ""}`;
  if (reason === "FAILED_INTERVIEW") return `${en ? "Failed interview" : "Rớt phỏng vấn"}${round ? ` · ${en ? "R" : "V"}${round}` : ""}`;
  if (reason === "FAILED_CV") return en ? "Failed CV" : "Rớt CV";
  if (reason === "FAILED_PHONE_SCREEN") return en ? "Failed phone screen" : "Rớt phone screen";
  return `${en ? "Rejected" : "Bị loại"}${reason ? ` · ${reasonLabel(reason, en)}` : ""}`;
}
export function offerStep(outcome: string | null, en: boolean): string {
  const m: Record<string, [string, string]> = {
    DRAFT: ["Tạo đề xuất", "Proposal drafted"], PENDING: ["Gửi duyệt", "Sent for approval"], APPROVED: ["Đã duyệt", "Approved"],
    REJECTED: ["Không duyệt", "Not approved"], SENT: ["Đã gửi thư offer", "Offer letter sent"], ACCEPTED: ["Ứng viên nhận offer", "Candidate accepted"],
    DECLINED: ["Ứng viên từ chối", "Candidate declined"], WITHDRAWN: ["Rút đề xuất", "Proposal withdrawn"], EXPIRED: ["Hết hạn", "Expired"],
  };
  const x = outcome ? m[outcome] : undefined;
  return x ? x[en ? 1 : 0] : (outcome ?? "");
}
/**
 * Result of one held interview, shared by every view (weekly report, activity feed).
 * ats_job_activity (TEST SQL interview_feedback_status_20261209): a formal decision wins; otherwise submitted
 * feedback decides (detail = "FEEDBACK"); only an ended interview with neither is "Awaiting feedback".
 */
export function interviewResult(outcome: string | null, detail: string | null, en: boolean): { label: string; tone: StatusTone } {
  const fb = detail === "FEEDBACK";
  const withFb = (vi: string, enText: string) => fb ? (en ? `Feedback in · ${enText}` : `Đã có feedback · ${vi}`) : (en ? enText : vi);
  switch (outcome) {
    case "PROCEED": return { label: withFb("Đạt", "Passed"), tone: "green" };
    case "DECLINE": return { label: withFb("Không đạt", "Not passed"), tone: "red" };
    case "MIXED": return { label: en ? "Feedback in · Mixed views" : "Đã có feedback · Ý kiến khác nhau", tone: "blue" };
    case "HOLD": return { label: en ? "On hold" : "Giữ lại", tone: "blue" };
    case "UPCOMING": return { label: en ? "In progress" : "Đang diễn ra", tone: "blue" };
    default: return { label: en ? "Awaiting feedback" : "Chờ feedback", tone: "orange" };
  }
}
export function eventText(e: ActivityEvent, en: boolean): { label: string; detail: string; tone: StatusTone } {
  const r = e.round ? (en ? `Round ${e.round}` : `Vòng ${e.round}`) : "";
  switch (e.kind) {
    case "NEW": return { label: en ? "New applicant" : "Hồ sơ mới", detail: e.detail ? `${en ? "Source" : "Nguồn"}: ${e.detail}` : "", tone: "blue" };
    case "MOVED_SCREEN": return { label: en ? "Screening" : "Sơ loại", detail: en ? "Moved to Screening" : "Chuyển sang Sơ loại", tone: "blue" };
    case "MOVED_INTERVIEW": return { label: en ? "To interview" : "Vào phỏng vấn", detail: en ? "Moved to Interview" : "Chuyển sang Phỏng vấn", tone: "blue" };
    case "INTERVIEW_SCHEDULED": return { label: en ? "Scheduled" : "Lên lịch PV", detail: r, tone: "blue" };
    case "INTERVIEW_HELD": {
      const o = interviewResult(e.outcome, e.detail, en);
      return { label: en ? "Interview" : "Phỏng vấn", detail: [r, o.label].filter(Boolean).join(" · "), tone: o.tone };
    }
    case "OFFER_READY": return { label: "Offer", detail: en ? "Moved to Offer" : "Chuyển sang Offer", tone: "purple" };
    case "OFFER": return { label: "Offer", detail: offerStep(e.outcome, en), tone: e.outcome === "ACCEPTED" ? "green" : e.outcome === "WITHDRAWN" || e.outcome === "EXPIRED" ? "grey" : "purple" };
    case "OFFER_DECLINED": return { label: en ? "Declined offer" : "Từ chối offer", detail: e.detail ?? "", tone: "red" };
    case "HIRED": return { label: en ? "Hired" : "Đã tuyển", detail: e.detail ? `${en ? "Onboarding" : "Ngày onboard"}: ${e.detail}` : (en ? "Onboarding confirmed" : "Đã xác nhận onboard"), tone: "green" };
    case "REJECTED": return { label: en ? "Rejected" : "Bị loại", detail: [stopKeyLabel(`REJECTED:${e.outcome ?? ""}:${e.round ?? ""}`, en)].join(""), tone: "red" };
    case "WITHDRAWN": return { label: en ? "Withdrew" : "Ứng viên rút", detail: reasonLabel(e.outcome, en), tone: "grey" };
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "07 Dec" in Vietnam time (Peter, 2026-12-08: dates read as 02 Dec, 25 Dec). */
export function dayLabel(d: Date): string {
  const x = new Date(d.getTime() + VN_OFFSET_MS);
  return `${String(x.getUTCDate()).padStart(2, "0")} ${MONTHS[x.getUTCMonth()]}`;
}
/** ISO-8601 week number of a Monday week start (Vietnam time). */
export function isoWeek(start: Date): { week: number; year: number } {
  const x = new Date(start.getTime() + VN_OFFSET_MS);
  const d = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate() + 3)); // Thursday of this week
  const jan4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - jan4.getTime()) / 86_400_000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return { week, year: d.getUTCFullYear() };
}
/** Index 0..6 (Mon..Sun) of an event inside its Vietnam-time week. */
export function weekdayIndex(iso: string): number {
  const x = new Date(new Date(iso).getTime() + VN_OFFSET_MS);
  return (x.getUTCDay() + 6) % 7;
}
