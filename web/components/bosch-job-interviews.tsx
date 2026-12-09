"use client";

import { useDismiss } from "@/lib/use-dismiss";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { listApplications, type Application } from "@/lib/applications";
import { cancelInterview, completeInterview, createInterview, rescheduleInterview, listInterviewAvailability, listInterviewDecisions, listInterviewFeedback, listInterviewRoster, listInterviewWorklist, submitInterviewDecision, submitInterviewFeedback, syncInterviewGoogleCalendar, type InterviewBusySlot, type InterviewDecision, type InterviewFeedback, type InterviewGoogleCalendarStatus, type InterviewRosterMember, type InterviewStatus, type InterviewWorklistItem } from "@/lib/interviews";
import { beginGoogleCalendarConnection, getGoogleCalendarConnectionStatus, type GoogleCalendarConnection } from "@/lib/google-calendar";
import InterviewFeedbackFields from "./interview-feedback-fields";
import FeedbackSummary, { FEEDBACK_SUMMARY_LIMIT } from "./feedback-summary";
import { ApiError } from "@/lib/supabase";
import { useLanguage } from "./language";
import styles from "./bosch-v2-job-detail.module.css";
const LIMIT = 25;
async function loadJobInterviews(jobId: string, status: InterviewStatus): Promise<InterviewWorklistItem[]> {
  const results: InterviewWorklistItem[] = [];
  // The current API has no Job filter. Fetch larger pages in parallel, then
  // filter authorized rows locally instead of making one request per application.
  const PAGE_SIZE = 100;
  const PAGE_BATCH = 4;
  let page = await listInterviewWorklist(status, PAGE_SIZE, 0);
  results.push(...page);
  while (page.length === PAGE_SIZE) {
    const offset = results.length;
    page = await listInterviewWorklist(status, PAGE_SIZE, offset);
    results.push(...page);
    if (page.length < PAGE_SIZE) break;
    const extraPages = await Promise.all(Array.from({ length: PAGE_BATCH - 1 }, (_, index) =>
      listInterviewWorklist(status, PAGE_SIZE, offset + PAGE_SIZE * (index + 1)),
    ));
    extraPages.forEach((rows) => results.push(...rows));
    page = extraPages[extraPages.length - 1];
    if (extraPages.some((rows) => rows.length < PAGE_SIZE)) break;
  }
  return results
    .filter((item) => item.job_id === jobId)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
}
const statuses: InterviewStatus[] = ["SCHEDULED", "COMPLETED", "CANCELLED"];
function deviceZoneLabel() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Ho_Chi_Minh";
  const offset = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" })
    .formatToParts(new Date()).find((part) => part.type === "timeZoneName")?.value;
  return offset ? `${zone}, ${offset}` : zone;
}
function localInputValue(value: Date) {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}
function sundayOf(value: Date) {
  const day = new Date(value.getFullYear(), value.getMonth(), value.getDate());
  day.setDate(day.getDate() - day.getDay());
  return day;
}
function addDays(value: Date, amount: number) {
  const next = new Date(value); next.setDate(next.getDate() + amount); return next;
}
function dateKey(value: Date) { return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`; }
function overlaps(start: number, end: number, slot: InterviewBusySlot) {
  const busyStart = Date.parse(slot.starts_at); const busyEnd = Date.parse(slot.ends_at);
  return Number.isFinite(busyStart) && Number.isFinite(busyEnd) && busyStart < end && busyEnd > start;
}

export function InterviewLifecycleActions({ item, en, onChanged, onAccessLost }: {
  item: InterviewWorklistItem; en: boolean; onChanged: () => void; onAccessLost: () => void;
}) {
  const [feedback, setFeedback] = useState<InterviewFeedback[]>([]);
  const [decisions, setDecisions] = useState<InterviewDecision[]>([]);
  const [score, setScore] = useState(3);
  const [recommendation, setRecommendation] = useState<InterviewFeedback["recommendation"]>("YES");
  const [strengths, setStrengths] = useState(""); const [concerns, setConcerns] = useState(""); const [summary, setSummary] = useState("");
  const [decision, setDecision] = useState<InterviewDecision["decision"]>("PROCEED"); const [decisionNote, setDecisionNote] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleStart, setRescheduleStart] = useState(localInputValue(new Date(item.starts_at)));
  const [rescheduleEnd, setRescheduleEnd] = useState(localInputValue(new Date(item.ends_at)));
  useDismiss(rescheduleOpen && !busy, [], () => setRescheduleOpen(false), { outside: false });
  useEffect(() => { setRescheduleOpen(false); setRescheduleStart(localInputValue(new Date(item.starts_at))); setRescheduleEnd(localInputValue(new Date(item.ends_at))); }, [item.id, item.starts_at, item.ends_at]);
  const mayReadFeedback = item.is_participant || item.can_decide || item.can_manage;
  useEffect(() => {
    let active = true; setFeedback([]); setDecisions([]); setError(""); setNotice("");
    if (item.status !== "COMPLETED") return () => { active = false; };
    const reads: Promise<unknown>[] = [];
    if (mayReadFeedback) reads.push(listInterviewFeedback(item.id).then((rows) => { if (active) setFeedback(rows); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : (en ? "Could not load feedback." : "Không tải được feedback.")); if (cause instanceof ApiError && cause.status === 401) onAccessLost(); }));
    if (item.can_decide) reads.push(listInterviewDecisions(item.id).then((rows) => { if (active) setDecisions(rows); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : (en ? "Could not load decisions." : "Không tải được quyết định.")); if (cause instanceof ApiError && cause.status === 401) onAccessLost(); }));
    void Promise.all(reads); return () => { active = false; };
  }, [item.id, item.status, item.can_decide, item.can_manage, item.is_participant, mayReadFeedback, en, onAccessLost]);
  const submit = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true); setError(""); setNotice("");
    try { await action(); setNotice(success); onChanged(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : (en ? "Could not save this interview action." : "Không lưu được thao tác phỏng vấn.")); if (cause instanceof ApiError && cause.status === 401) onAccessLost(); }
    finally { setBusy(false); }
  };
  const startPassed = Date.parse(item.starts_at) <= Date.now();
  return <section aria-label={en ? "Interview actions" : "Thao tác phỏng vấn"} className={styles.bookingParticipants}>
    <strong>{en ? "Interview actions" : "Thao tác phỏng vấn"}</strong>
    {error && <p role="alert" className={styles.error}>{error}</p>}{notice && <p role="status" className={styles.bookingSuccess}>{notice}</p>}
    {item.status === "SCHEDULED" && item.can_manage && <div className={styles.bookingActions}>
      <button type="button" className={styles.outline} disabled={busy} onClick={() => { setError(""); setNotice(""); setRescheduleOpen((open) => !open); }}>{en ? "Reschedule" : "Đổi lịch"}</button>
      <button type="button" className={styles.outline} disabled={busy || !startPassed} title={!startPassed ? (en ? "Available after the interview starts." : "Chỉ dùng được sau khi buổi phỏng vấn bắt đầu.") : undefined} onClick={() => void submit(() => completeInterview(item.id), en ? "Interview marked as completed." : "Đã đánh dấu phỏng vấn hoàn tất.")}>{en ? "Mark completed" : "Đánh dấu hoàn tất"}</button>
      <button type="button" className={styles.outline} disabled={busy} onClick={() => { const ok = window.confirm(en ? "Cancel this interview? Google Calendar will remove the event and notify invitees." : "Hủy buổi phỏng vấn này? Google Calendar sẽ xóa sự kiện và gửi thông báo hủy cho người được mời."); if (ok) void submit(() => cancelInterview(item.id), en ? "Interview cancelled. Google Calendar cancellation was requested." : "Đã hủy phỏng vấn và yêu cầu Google Calendar gửi thông báo."); }}>{en ? "Cancel interview" : "Hủy phỏng vấn"}</button>
    </div>}
    {item.status === "SCHEDULED" && item.can_manage && rescheduleOpen && <form onSubmit={(event) => {
      event.preventDefault();
      const start = new Date(rescheduleStart); const end = new Date(rescheduleEnd);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start.getTime() <= Date.now() || start >= end) {
        setError(en ? "Choose a valid future start and end time." : "Chọn giờ bắt đầu trong tương lai và giờ kết thúc sau giờ bắt đầu."); return;
      }
      void (async () => {
        setBusy(true); setError(""); setNotice("");
        try {
          const result = await rescheduleInterview({ interviewId: item.id, startsAt: start.toISOString(), endsAt: end.toISOString() });
          setRescheduleOpen(false); setNotice(result.calendar_sync?.status === "SYNCED"
            ? (en ? "Interview rescheduled. Google Calendar sent an update to internal invitees." : "Đã đổi lịch. Google Calendar đã gửi cập nhật cho người tham gia nội bộ.")
            : (en ? "Interview time saved, but Google Calendar was not updated. Use Sync Google Calendar to retry." : "Đã lưu giờ mới nhưng chưa cập nhật được Google Calendar. Hãy dùng Đồng bộ Google Calendar để thử lại."));
          onChanged();
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : (en ? "Could not reschedule this interview." : "Không đổi được lịch phỏng vấn."));
          if (cause instanceof ApiError && cause.status === 401) onAccessLost();
        } finally { setBusy(false); }
      })();
    }}>
      <div className={styles.bookingParticipants}>
        <label className={styles.bookingField}><span>{en ? "New start" : "Giờ bắt đầu mới"}</span><input type="datetime-local" required value={rescheduleStart} min={localInputValue(new Date())} onChange={(event) => setRescheduleStart(event.target.value)} /></label>
        <label className={styles.bookingField}><span>{en ? "New end" : "Giờ kết thúc mới"}</span><input type="datetime-local" required value={rescheduleEnd} min={rescheduleStart || localInputValue(new Date())} onChange={(event) => setRescheduleEnd(event.target.value)} /></label>
        <p>{en ? "Enter the new time in your device time zone" : "Nhập giờ mới theo múi giờ trên máy"} ({deviceZoneLabel()}).</p>
        <p>{en ? "Internal Google Calendar invitees will receive the updated time. Send the candidate an updated email separately." : "Người được mời trong Google Calendar sẽ nhận giờ mới. Hãy gửi email cập nhật cho ứng viên riêng."}</p>
        <div className={styles.bookingActions}>
          <button type="submit" className={styles.outline} disabled={busy}>{busy ? (en ? "Saving…" : "Đang lưu…") : (en ? "Save new time" : "Lưu lịch mới")}</button>
          <button type="button" className={styles.outline} disabled={busy} onClick={() => setRescheduleOpen(false)}>{en ? "Cancel" : "Đóng"}</button>
        </div>
      </div>
    </form>}
    {item.status === "COMPLETED" && item.is_participant && !item.feedback_submitted && <form onSubmit={(event) => {
      event.preventDefault();
      if (busy || summary.length > FEEDBACK_SUMMARY_LIMIT) return;
      void submit(() => submitInterviewFeedback({ interviewId: item.id, score, recommendation, strengths, concerns, summary }), en ? "Feedback submitted." : "Đã gửi feedback.");
    }}>
      <InterviewFeedbackFields en={en} score={score} recommendation={recommendation} summaryLength={summary.length}
        onSummary={setSummary} onScore={setScore} onRecommendation={setRecommendation} disabled={busy}/>
      <label className={styles.bookingField}><span>{en ? "Strengths" : "Điểm mạnh"}</span><textarea maxLength={4000} rows={2} value={strengths} onChange={(event) => setStrengths(event.target.value)} /></label>
      <label className={styles.bookingField}><span>{en ? "Concerns" : "Điểm cần cân nhắc"}</span><textarea maxLength={4000} rows={2} value={concerns} onChange={(event) => setConcerns(event.target.value)} /></label>
      <button type="submit" className={styles.outline} disabled={busy || summary.length > FEEDBACK_SUMMARY_LIMIT}>{en ? "Submit feedback" : "Gửi feedback"}</button>
    </form>}
    {item.status === "COMPLETED" && item.can_decide && feedback.length > 0 && decisions.length === 0 && <form onSubmit={(event) => { event.preventDefault(); void submit(() => submitInterviewDecision({ interviewId: item.id, decision, note: decisionNote }), en ? "Decision recorded." : "Đã ghi nhận quyết định."); }}>
      <label className={styles.bookingField}><span>{en ? "Hiring decision" : "Quyết định tuyển dụng"}</span><select value={decision} onChange={(event) => setDecision(event.target.value as InterviewDecision["decision"])}><option value="PROCEED">Proceed</option><option value="HOLD">Hold</option><option value="DECLINE">Decline</option></select></label>
      <label className={styles.bookingField}><span>{en ? "Decision note (required for Decline)" : "Lý do (bắt buộc nếu từ chối)"}</span><textarea maxLength={1000} rows={2} value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} /></label>
      <button type="submit" className={styles.outline} disabled={busy || (decision === "DECLINE" && !decisionNote.trim())}>{en ? "Record decision" : "Ghi quyết định"}</button>
    </form>}
    {feedback.length > 0 && <div><strong>{en ? "Feedback received" : "Feedback đã nhận"}</strong>{feedback.map((row) => <div key={row.id}>
      <p>{row.score}/5 · {row.recommendation}</p>
      {row.summary && <FeedbackSummary value={row.summary}/>}
    </div>)}</div>}
    {decisions.map((row) => <p key={row.id} role="status">{en ? "Decision" : "Quyết định"}: {row.decision}{row.note ? " · " + row.note : ""}</p>)}
  </section>;
}

export default function BoschJobInterviews({ jobId, initialApplicationId, onAccessLost, onBooked, showWorklist = true }: {
  jobId: string; initialApplicationId?: string; onAccessLost: () => void; onBooked?: (application: Application) => void; showWorklist?: boolean; onAllInterviews?: () => void;
}) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const statusText = (value: InterviewStatus) => en ? ({ SCHEDULED: "Scheduled", COMPLETED: "Completed", CANCELLED: "Cancelled" } as const)[value] : ({ SCHEDULED: "Đã lên lịch", COMPLETED: "Hoàn tất", CANCELLED: "Đã hủy" } as const)[value];
  const [status, setStatus] = useState<InterviewStatus>("SCHEDULED");
  const [items, setItems] = useState<InterviewWorklistItem[]>([]);
  const [allJobItems, setAllJobItems] = useState<InterviewWorklistItem[]>([]);
  const [hasNext, setHasNext] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [availabilityInterviewId, setAvailabilityInterviewId] = useState<string | null>(null);
  const [availabilitySlots, setAvailabilitySlots] = useState<InterviewBusySlot[]>([]);
  const [availabilityCalendars, setAvailabilityCalendars] = useState<InterviewGoogleCalendarStatus[]>([]);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [applications, setApplications] = useState<Application[]>([]);
  const [applicationsLoading, setApplicationsLoading] = useState(true);
  const [applicationsError, setApplicationsError] = useState("");
  const [bookingApplicationId, setBookingApplicationId] = useState(initialApplicationId || "");
  const [roster, setRoster] = useState<InterviewRosterMember[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState("");
  const [calendarParticipantIds, setCalendarParticipantIds] = useState<string[]>([]);
  const [bookingParticipantIds, setBookingParticipantIds] = useState<string[]>([]);
  const [bookingStart, setBookingStart] = useState("");
  const [bookingEnd, setBookingEnd] = useState("");
  const [weekAnchor, setWeekAnchor] = useState(() => new Date());
  const [bookingWeekInterviews, setBookingWeekInterviews] = useState<InterviewWorklistItem[]>([]);
  const optimisticBookingIds = useRef(new Set<string>());
  const dragOrigin = useRef<{ day: string; index: number } | null>(null);
  const dragInvalid = useRef(false);
  const [bookingType, setBookingType] = useState<"PHONE_SCREEN" | "INTERVIEW" | "FINAL">("INTERVIEW");
  const [bookingMeetingMode, setBookingMeetingMode] = useState<"ONSITE" | "ONLINE">("ONLINE");
  const [bookingMeetingUrl, setBookingMeetingUrl] = useState("");
  const [weekAvailability, setWeekAvailability] = useState<{ signature: string; slots: InterviewBusySlot[]; calendars: InterviewGoogleCalendarStatus[] } | null>(null);
  const [weekAvailabilityBusy, setWeekAvailabilityBusy] = useState(false);
  const [weekAvailabilityError, setWeekAvailabilityError] = useState("");
  const [weekRefresh, setWeekRefresh] = useState(0);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [connection, setConnection] = useState<GoogleCalendarConnection | null>(null);
  const [connectionError, setConnectionError] = useState("");
  const [connecting, setConnecting] = useState(false);
  useEffect(() => {
    let active = true;
    void getGoogleCalendarConnectionStatus().then((value) => {
      if (active) setConnection(value);
    }).catch((cause) => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
      setConnectionError(en ? "Could not check your Google Calendar connection. Reload to try again." : "Chưa kiểm tra được kết nối Google Calendar. Hãy tải lại trang.");
    });
    return () => { active = false; };
  }, [en, onAccessLost]);
  async function connectCalendar() {
    setConnecting(true);
    setConnectionError("");
    try {
      await beginGoogleCalendarConnection();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
      setConnectionError(cause instanceof Error ? cause.message : (en ? "Could not connect Google Calendar." : "Không kết nối được Google Calendar."));
      setConnecting(false);
    }
  }
  const [bookingError, setBookingError] = useState("");
  const [bookingSuccess, setBookingSuccess] = useState("");
  const [calendarSyncRetryId, setCalendarSyncRetryId] = useState<string | null>(null);
  const [calendarSyncBusy, setCalendarSyncBusy] = useState(false);
  const [reloadWorklist, setReloadWorklist] = useState(0);
  const version = useRef(0);
  const availabilityVersion = useRef(0);
  const rosterLabels = new Map(roster.map((person) => {
    const name = person.display_name.trim();
    return [person.id, name && name !== "Team member" ? name : person.email || name];
  }));
  const eligibleApplications = applications.filter((item) => item.status === "ACTIVE" && ["SCREEN", "INTERVIEW"].includes(item.stage));
  const selectedApplication = eligibleApplications.find((item) => item.application_id === bookingApplicationId);
  const bookingTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Ho_Chi_Minh";
  const isVietnamTimezone = bookingTimezone === "Asia/Ho_Chi_Minh" || bookingTimezone === "Asia/Saigon";
  const timezoneLabel = new Intl.DateTimeFormat("en", { timeZone: bookingTimezone, timeZoneName: "shortOffset" })
    .formatToParts(new Date()).find((part) => part.type === "timeZoneName")?.value || bookingTimezone;
  const calendarWeekStart = sundayOf(weekAnchor);
  const calendarWeekEnd = addDays(calendarWeekStart, 7);
  const weekSignature = `${bookingApplicationId}|${[...calendarParticipantIds].sort().join(",")}|${calendarWeekStart.toISOString()}|${calendarWeekEnd.toISOString()}|${bookingTimezone}`;
  const bookingStartMs = bookingStart ? new Date(bookingStart).getTime() : NaN;
  const bookingEndMs = bookingEnd ? new Date(bookingEnd).getTime() : NaN;
  const weekAvailabilityCurrent = weekAvailability?.signature === weekSignature;
  const bookingConflicts = weekAvailabilityCurrent && weekAvailability ? weekAvailability.slots.filter((slot) => calendarParticipantIds.includes(slot.participant_id) && overlaps(bookingStartMs, bookingEndMs, slot)) : [];
  const bookingCalendarStatuses = bookingParticipantIds.map((id) => weekAvailabilityCurrent ? weekAvailability?.calendars.find((entry) => entry.participant_id === id)?.status || "UNAVAILABLE" : "UNAVAILABLE");
  const selectedCalendarStatuses = calendarParticipantIds.map((id) => weekAvailabilityCurrent ? weekAvailability?.calendars.find((entry) => entry.participant_id === id)?.status || "UNAVAILABLE" : "UNAVAILABLE");
  const bookingHasUnknownCalendar = !weekAvailabilityCurrent || bookingCalendarStatuses.some((value) => value !== "AVAILABLE");
  const calendarHasUnknownStatus = !weekAvailabilityCurrent || selectedCalendarStatuses.some((value) => value !== "AVAILABLE");
  const organizerId = bookingParticipantIds[0];
  const organizerCalendar = weekAvailabilityCurrent ? weekAvailability?.calendars.find((entry) => entry.participant_id === organizerId) : undefined;
  const organizerCanCreateEvents = organizerCalendar?.can_create_events === true;
  const organizer = roster.find((person) => person.id === organizerId);
  const ownOrganizerStatus = organizer?.is_current_actor ? organizerCalendar : undefined;
  const calendarNeedsReconnect = connection?.reauth_required || ownOrganizerStatus?.status === "REAUTH_REQUIRED";
  const calendarNeedsEventAccess = !calendarNeedsReconnect && connection?.connected && (ownOrganizerStatus?.status === "AVAILABLE" ? !organizerCanCreateEvents : !connection.can_create_events);
  const bookingWriteScopeRequired = organizerCalendar?.status === "AVAILABLE" && !organizerCanCreateEvents;
  const organizerLabel = organizer?.email || (organizerId ? rosterLabels.get(organizerId) : undefined);
  const canCreateBooking = Boolean(bookingApplicationId && bookingParticipantIds.length && Number.isFinite(bookingStartMs) && Number.isFinite(bookingEndMs) && bookingStartMs > Date.now() && bookingEndMs > bookingStartMs && weekAvailabilityCurrent && !bookingHasUnknownCalendar && organizerCanCreateEvents && bookingConflicts.length === 0);
  useEffect(() => {
    let active = true;
    setApplicationsLoading(true); setApplicationsError(""); setApplications([]); setBookingApplicationId(initialApplicationId || ""); setRoster([]); setCalendarParticipantIds([]); setBookingParticipantIds([]);
    void listApplications(jobId, 100, 0).then((result) => {
      if (!active) return;
      setApplications(result.applications);
    }).catch((cause) => {
      if (!active) return;
      setApplicationsError(cause instanceof Error ? cause.message : (en ? "Could not load eligible applications." : "Không tải được hồ sơ đủ điều kiện đặt lịch."));
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
    }).finally(() => { if (active) setApplicationsLoading(false); });
    return () => { active = false; };
  }, [jobId, initialApplicationId, en, onAccessLost]);
  useEffect(() => {
    let active = true;
    setRoster([]); setCalendarParticipantIds([]); setBookingParticipantIds([]); setRosterError(""); setWeekAvailability(null); setBookingSuccess("");
    if (!bookingApplicationId) return () => { active = false; };
    setRosterLoading(true);
    void listInterviewRoster(bookingApplicationId).then((people) => {
      if (active) {
        setRoster(people);
        const actorId = people.find((person) => person.is_current_actor)?.id;
        if (actorId) {
          setCalendarParticipantIds((current) => current.includes(actorId) ? current : [actorId, ...current]);
          setBookingParticipantIds((current) => current.includes(actorId) ? current : [actorId, ...current]);
        }
      }
    }).catch((cause) => {
      if (!active) return;
      setRosterError(cause instanceof Error ? cause.message : (en ? "Could not load interviewers." : "Không tải được danh sách người phỏng vấn."));
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
    }).finally(() => { if (active) setRosterLoading(false); });
    return () => { active = false; };
  }, [bookingApplicationId, en, onAccessLost]);
  useEffect(() => {
    let active = true;
    if (!bookingApplicationId || !calendarParticipantIds.length) {
      setWeekAvailability(null); setWeekAvailabilityError(""); setWeekAvailabilityBusy(false);
      return () => { active = false; };
    }
    setWeekAvailability(null); setWeekAvailabilityError(""); setWeekAvailabilityBusy(true);
    void listInterviewAvailability(bookingApplicationId, calendarParticipantIds, calendarWeekStart.toISOString(), calendarWeekEnd.toISOString(), bookingTimezone).then((result) => {
      if (active) setWeekAvailability({ signature: weekSignature, slots: result.busy_slots, calendars: result.google_calendars });
    }).catch((cause) => {
      if (!active) return;
      setWeekAvailability(null);
      setWeekAvailabilityError(cause instanceof Error ? cause.message : (en ? "Could not load this week's calendars." : "Không tải được lịch tuần này."));
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
    }).finally(() => { if (active) setWeekAvailabilityBusy(false); });
    return () => { active = false; };
  }, [bookingApplicationId, calendarParticipantIds, calendarWeekStart.getTime(), calendarWeekEnd.getTime(), bookingTimezone, weekSignature, weekRefresh, en, onAccessLost]);
  useEffect(() => {
    let active = true;
    if (!bookingApplicationId) {
      setBookingWeekInterviews([]);
      return () => { active = false; };
    }
    void listInterviewWorklist("SCHEDULED", 100, 0, bookingApplicationId).then((rows) => {
      if (active) setBookingWeekInterviews((current) => {
        const currentForApplication = current.filter((item) => item.application_id === bookingApplicationId);
        const serverIds = new Set(rows.map((item) => item.id));
        serverIds.forEach((id) => optimisticBookingIds.current.delete(id));
        return [...rows, ...currentForApplication.filter((item) => optimisticBookingIds.current.has(item.id) && !serverIds.has(item.id))];
      });
    }).catch((cause) => {
      if (!active) return;
      setBookingError(cause instanceof Error ? cause.message : (en ? "Could not load this candidate's scheduled interviews." : "Không tải được lịch đã đặt của ứng viên này."));
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
    });
    return () => { active = false; };
  }, [bookingApplicationId, reloadWorklist, en, onAccessLost]);
  useEffect(() => {
    if (!showWorklist) { setBusy(false); setItems([]); setError(""); setHasNext(false); setSelectedId(null); return; }
    const ticket = ++version.current;
    setBusy(true); setError(""); setHasNext(false);
    setItems([]); setAllJobItems([]); setSelectedId(null);
    void loadJobInterviews(jobId, status).then((rows) => {
      if (ticket !== version.current) return;
      setAllJobItems(rows);
      const pageRows = rows.slice(offset, offset + LIMIT);
      setHasNext(rows.length > offset + LIMIT);
      setItems(pageRows);
      setSelectedId((current) => current && pageRows.some((row) => row.id === current) ? current : null);
    }).catch((cause) => {
      if (ticket !== version.current) return;
      setItems([]); setAllJobItems([]); setSelectedId(null);
      setError(cause instanceof Error ? cause.message : (en ? "Could not load interviews." : "Không tải được lịch phỏng vấn."));
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
    }).finally(() => { if (ticket === version.current) setBusy(false); });
    return () => { version.current += 1; };
  }, [jobId, status, onAccessLost, reloadWorklist, showWorklist]);
  useEffect(() => {
    if (!showWorklist || busy) return;
    const pageRows = allJobItems.slice(offset, offset + LIMIT);
    setItems(pageRows);
    setHasNext(allJobItems.length > offset + LIMIT);
    setSelectedId((current) => current && pageRows.some((item) => item.id === current) ? current : null);
  }, [allJobItems, offset, busy, showWorklist]);
  const active = items.find((item) => item.id === selectedId);
  const date = (value: string) => {
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", {dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Ho_Chi_Minh"}).format(d) : "—";
  };
  async function loadParticipantAvailability(item: InterviewWorklistItem) {
    const ticket = ++availabilityVersion.current;
    setAvailabilityInterviewId(item.id);
    setAvailabilitySlots([]);
    setAvailabilityCalendars([]);
    setAvailabilityError("");
    setAvailabilityLoading(true);
    const start = new Date(item.starts_at);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Ho_Chi_Minh";
      const result = await listInterviewAvailability(item.application_id, item.participants.map((person) => person.id), start.toISOString(), end.toISOString(), timezone);
      if (ticket === availabilityVersion.current) { setAvailabilitySlots(result.busy_slots); setAvailabilityCalendars(result.google_calendars); }
    } catch (cause) {
      if (ticket === availabilityVersion.current) {
        setAvailabilityError(cause instanceof Error ? cause.message : (en ? "Could not load participant schedules." : "Không tải được lịch của người tham gia."));
        if (cause instanceof ApiError && cause.status === 401) onAccessLost();
      }
    } finally {
      if (ticket === availabilityVersion.current) setAvailabilityLoading(false);
    }
  }
  async function submitBooking() {
    setBookingError(""); setBookingSuccess("");
    if (!canCreateBooking || !selectedApplication) {
      setBookingError(en ? "Choose an available time from the week calendar first." : "Hãy chọn một khung giờ còn trống trên lịch tuần trước.");
      return;
    }
    setBookingBusy(true);
    try {
      // Recheck immediately before writing so stale Google/ATS availability is not treated as free.
      const latest = await listInterviewAvailability(bookingApplicationId, calendarParticipantIds, new Date(bookingStartMs).toISOString(), new Date(bookingEndMs).toISOString(), bookingTimezone);
      const latestStatuses = bookingParticipantIds.map((id) => latest.google_calendars.find((entry) => entry.participant_id === id)?.status || "UNAVAILABLE");
      const latestConflicts = latest.busy_slots.filter((slot) => overlaps(bookingStartMs, bookingEndMs, slot));
      if (latestStatuses.some((value) => value !== "AVAILABLE")) {
        setBookingStart(""); setBookingEnd(""); setWeekRefresh((value) => value + 1);
        setBookingError(en ? "At least one interviewer’s Google calendar could not be verified. No interview was booked." : "Không xác minh được Google Calendar của ít nhất một người phỏng vấn. Chưa đặt lịch.");
        return;
      }
      if (!latest.google_calendars.find((entry) => entry.participant_id === organizerId)?.can_create_events) {
        setWeekRefresh((value) => value + 1);
        setBookingError(en ? "The Organizer needs permission to create Google Calendar events." : "Người tổ chức cần cấp quyền tạo sự kiện trên Google Calendar.");
        return;
      }
      if (latestConflicts.length) {
        setBookingStart(""); setBookingEnd(""); setWeekRefresh((value) => value + 1);
        setBookingError(en ? "The selected time now overlaps a busy period. Choose another time." : "Khung giờ vừa chọn đang trùng với lịch bận. Hãy chọn giờ khác.");
        return;
      }
      const created = await createInterview({
        request_id: crypto.randomUUID(), application_id: bookingApplicationId, participant_ids: bookingParticipantIds,
        starts_at: new Date(bookingStartMs).toISOString(), ends_at: new Date(bookingEndMs).toISOString(),
        interview_type: bookingType, timezone: bookingTimezone, meeting_mode: bookingMeetingMode,
        meeting_url: bookingMeetingUrl.trim() || undefined,
      });
      const startsAt = new Date(bookingStartMs).toISOString();
      const endsAt = new Date(bookingEndMs).toISOString();
      const optimisticInterview: InterviewWorklistItem = {
        id: created.interview_id,
        application_id: bookingApplicationId,
        job_id: jobId,
        job_title: "Interview",
        job_code: null,
        candidate_name: selectedApplication.candidate_name,
        interview_type: bookingType,
        status: "SCHEDULED",
        starts_at: startsAt,
        ends_at: endsAt,
        timezone: bookingTimezone,
        location: null,
        meeting_url: created.calendar_sync.meeting_url || bookingMeetingUrl.trim() || null,
        can_manage: true,
        can_decide: false,
        is_participant: false,
        feedback_submitted: false,
        feedback_count: 0,
        participants: bookingParticipantIds.map((id) => {
          const person = roster.find((entry) => entry.id === id);
          return { id, display_name: rosterLabels.get(id) || id, role: person?.role === "TA_RECRUITER" ? "COORDINATOR" : person?.role || "INTERVIEWER" };
        }),
      };
      optimisticBookingIds.current.add(optimisticInterview.id);
      setBookingWeekInterviews((current) => [optimisticInterview, ...current.filter((item) => item.id !== optimisticInterview.id)]);
      setBookingStart(""); setBookingEnd("");
      setWeekRefresh((value) => value + 1);
      if (created.calendar_sync.status === "SYNCED") {
        setBookingSuccess(en
          ? `Interview booked for ${selectedApplication.candidate_name}. Google Calendar event created and invitation emails requested.`
          : `Đã đặt lịch cho ${selectedApplication.candidate_name}. Google Calendar đã tạo sự kiện và gửi yêu cầu thư mời${created.calendar_sync.meeting_url ? `; Google Meet: ${created.calendar_sync.meeting_url}` : created.calendar_sync.meeting_link_pending ? "; link Google Meet đang được Google tạo, hãy mở lại lịch sau ít phút" : ""}.`);
        setCalendarSyncRetryId(null);
      } else {
        setBookingSuccess(en
          ? `The ATS interview is saved, but Google Calendar sync failed (${created.calendar_sync.code || "unknown error"}). Retry the calendar sync below.`
          : `Lịch đã lưu trong ATS nhưng chưa đồng bộ Google Calendar (${created.calendar_sync.code || "lỗi chưa xác định"}). Hãy thử đồng bộ lại.`);
        setCalendarSyncRetryId(created.interview_id);
      }
      setReloadWorklist((value) => value + 1);
      onBooked?.(selectedApplication);
    } catch (cause) {
      setBookingError(cause instanceof Error ? cause.message : (en ? "Could not book this interview." : "Không đặt được lịch phỏng vấn."));
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
    } finally { setBookingBusy(false); }
  }
  async function retryGoogleSync() {
    if (!calendarSyncRetryId) return;
    setCalendarSyncBusy(true); setBookingError("");
    try {
      const result = await syncInterviewGoogleCalendar(calendarSyncRetryId);
      if (result.status === "SYNCED") {
        setBookingSuccess(en ? "Google Calendar event is synced and invitation emails were requested." : "Đã đồng bộ Google Calendar và gửi yêu cầu thư mời.");
        setCalendarSyncRetryId(null);
      } else {
        setBookingError(en ? `Google Calendar sync is still pending (${result.code || "unknown error"}).` : `Google Calendar vẫn chưa đồng bộ được (${result.code || "lỗi chưa xác định"}).`);
      }
    } catch (cause) {
      setBookingError(cause instanceof Error ? cause.message : (en ? "Could not retry Google Calendar sync." : "Không thể thử đồng bộ Google Calendar lần nữa."));
    } finally { setCalendarSyncBusy(false); }
  }
  const googleStatusLabel = (value: string) => en
    ? ({ AVAILABLE: "Google Calendar checked", NO_ACCESS: "Google access unavailable", NO_EMAIL: "Google email missing", NOT_CONFIGURED: "Google is not configured", NOT_CONNECTED: "Not connected", EMAIL_MISMATCH: "Google email does not match ATS", REAUTH_REQUIRED: "Reconnect Google Calendar", UNAVAILABLE: "Calendar could not be checked" } as Record<string, string>)[value] || "Calendar status unknown"
    : ({ AVAILABLE: "Đã kiểm tra Google Calendar", NO_ACCESS: "Không có quyền xem lịch Google", NO_EMAIL: "Thiếu email Google", NOT_CONFIGURED: "Google chưa được cấu hình", NOT_CONNECTED: "Chưa kết nối Google", EMAIL_MISMATCH: "Email Google không khớp ATS", REAUTH_REQUIRED: "Cần kết nối lại Google Calendar", UNAVAILABLE: "Không kiểm tra được lịch" } as Record<string, string>)[value] || "Không rõ trạng thái lịch";
  const calendarDays = Array.from({ length: 7 }, (_, index) => addDays(calendarWeekStart, index));
  const calendarCells = Array.from({ length: 28 }, (_, index) => index);
  const interviewerCalendarColors = ["#0878b9", "#7451b8", "#16835d", "#c46a16", "#cc425b", "#4c65bd", "#8a7428", "#008b91"];
  const interviewerColor = (participantId: string) => interviewerCalendarColors[Math.max(0, roster.findIndex((person) => person.id === participantId)) % interviewerCalendarColors.length];
  const visibleBookingInterviews = bookingWeekInterviews.filter((item) =>
    item.application_id === bookingApplicationId && item.status === "SCHEDULED" && item.participants.some((person) => calendarParticipantIds.includes(person.id)) &&
    Date.parse(item.starts_at) < calendarWeekEnd.getTime() && Date.parse(item.ends_at) > calendarWeekStart.getTime());
  function applyCalendarRange(day: Date, firstIndex: number, lastIndex: number) {
    const startIndex = Math.min(firstIndex, lastIndex);
    const endIndex = Math.max(firstIndex, lastIndex) + 1;
    const startMinute = 7 * 60 + startIndex * 30;
    const endMinute = 7 * 60 + endIndex * 30;
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(startMinute / 60), startMinute % 60);
    const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(endMinute / 60), endMinute % 60);
    const invalid = start.getTime() <= Date.now() || endMinute > 21 * 60 ||
      !weekAvailabilityCurrent || bookingHasUnknownCalendar || weekAvailabilityBusy || Boolean(weekAvailabilityError) ||
      Boolean(weekAvailability?.slots.some((slot) => overlaps(start.getTime(), end.getTime(), slot)));
    if (invalid) return false;
    setBookingStart(localInputValue(start)); setBookingEnd(localInputValue(end)); setBookingError(""); setBookingSuccess("");
    return true;
  }
  function onCalendarPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-calendar-slot]") : null;
    if (!target || target.getAttribute("aria-disabled") === "true") return;
    const day = target.dataset.day;
    const index = Number(target.dataset.index);
    const date = calendarDays.find((value) => dateKey(value) === day);
    if (!date || !Number.isInteger(index)) return;
    event.preventDefault();
    dragOrigin.current = { day: day!, index };
    dragInvalid.current = false;
    if (event.currentTarget.setPointerCapture) event.currentTarget.setPointerCapture(event.pointerId);
    applyCalendarRange(date, index, index);
  }
  function onCalendarPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragOrigin.current) return;
    const calendar = event.currentTarget.closest<HTMLElement>("[data-week-calendar]");
    if (calendar) {
      const bounds = calendar.getBoundingClientRect();
      if (event.clientY < bounds.top + 34 && calendar.scrollTop > 0) calendar.scrollTop = Math.max(0, calendar.scrollTop - 18);
      else if (event.clientY > bounds.bottom - 34) calendar.scrollTop += 18;
    }
    const target = document.elementFromPoint?.(event.clientX, event.clientY);
    const cell = target instanceof HTMLElement ? target.closest<HTMLElement>("[data-calendar-slot]") : null;
    if (!cell || cell.dataset.day !== dragOrigin.current.day) return;
    const date = calendarDays.find((value) => dateKey(value) === dragOrigin.current?.day);
    const index = Number(cell.dataset.index);
    if (!date || !Number.isInteger(index)) return;
    dragInvalid.current = !applyCalendarRange(date, dragOrigin.current.index, index);
  }
  function onCalendarPointerUp() {
    if (dragInvalid.current) {
      setBookingStart(""); setBookingEnd("");
      setBookingError(en ? "That range includes a busy or unavailable time. Drag across free slots only." : "Khung giờ có giờ bận hoặc chưa xác minh. Hãy kéo qua các ô trống đã xác minh.");
    }
    dragOrigin.current = null;
    dragInvalid.current = false;
  }
  function shiftCalendarWeek(amount: number) {
    setWeekAnchor((current) => addDays(current, amount * 7));
    setBookingStart(""); setBookingEnd(""); setBookingError("");
  }
  function toggleCalendarMember(id: string, checked: boolean) {
    if (checked && !calendarParticipantIds.includes(id) && calendarParticipantIds.length >= 20) {
      setWeekAvailabilityError(en ? "You can compare up to 20 calendars at once." : "Bạn có thể đối chiếu tối đa 20 lịch cùng lúc.");
      return;
    }
    setCalendarParticipantIds((current) => checked ? (current.includes(id) ? current : [...current, id]) : current.filter((value) => value !== id));
    setBookingParticipantIds((current) => checked ? (current.includes(id) ? current : [...current, id]) : current.filter((value) => value !== id));
    setBookingStart(""); setBookingEnd(""); setBookingError("");
  }
  function renderCalendarDayEvents(day: Date, dayIndex: number) {
    type CalendarEvent = { key: string; starts: number; ends: number; title: string; kind: "google" | "ats" | "selected"; participantId?: string };
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 7, 0).getTime();
    const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 21, 0).getTime();
    const events: CalendarEvent[] = [];
    const dayInterviews = visibleBookingInterviews.filter((item) => Date.parse(item.starts_at) < dayEnd && Date.parse(item.ends_at) > dayStart);
    const slots = weekAvailabilityCurrent ? weekAvailability?.slots.filter((slot) => calendarParticipantIds.includes(slot.participant_id)) || [] : [];
    slots.filter((slot) => Date.parse(slot.starts_at) < dayEnd && Date.parse(slot.ends_at) > dayStart)
      .filter((slot) => slot.source !== "ATS" || !dayInterviews.some((item) => item.participants.some((person) => person.id === slot.participant_id) && Date.parse(item.starts_at) < Date.parse(slot.ends_at) && Date.parse(item.ends_at) > Date.parse(slot.starts_at)))
      .forEach((slot) => {
        const label = rosterLabels.get(slot.participant_id) || "";
        events.push({
          key: `${slot.source}-${slot.participant_id}-${slot.starts_at}-${dayIndex}`,
          starts: Date.parse(slot.starts_at),
          ends: Date.parse(slot.ends_at),
          title: slot.source === "GOOGLE" ? `${en ? "Busy" : "Bận"} · ${label}` : `${en ? "ATS busy" : "ATS bận"} · ${label}`,
          kind: slot.source === "GOOGLE" ? "google" : "ats",
          participantId: slot.participant_id,
        });
      });
    dayInterviews.forEach((item) => item.participants.filter((person) => calendarParticipantIds.includes(person.id)).forEach((person) => {
      events.push({ key: `interview-${person.id}-${item.id}-${dayIndex}`, starts: Date.parse(item.starts_at), ends: Date.parse(item.ends_at), title: `${en ? "Interview" : "Phỏng vấn"} | ${item.job_code || item.candidate_name}`, kind: "ats", participantId: person.id });
    }));
    const selectedStart = bookingStart ? new Date(bookingStart) : null;
    const selectedEnd = bookingEnd ? new Date(bookingEnd) : null;
    if (selectedStart && selectedEnd && dateKey(selectedStart) === dateKey(day)) {
      events.push({ key: `selected-${dayIndex}`, starts: selectedStart.getTime(), ends: selectedEnd.getTime(), title: `${en ? "Selected" : "Đang chọn"} · ${selectedApplication?.candidate_name || ""}`, kind: "selected" });
    }
    const sorted = events.filter((item) => Number.isFinite(item.starts) && Number.isFinite(item.ends) && item.ends > item.starts).sort((a, b) => a.starts - b.starts || b.ends - a.ends);
    const lanes: CalendarEvent[][] = [];
    sorted.forEach((item) => {
      let lane = lanes.findIndex((current) => current[current.length - 1].ends <= item.starts);
      if (lane < 0) lane = lanes.length;
      (lanes[lane] ||= []).push(item);
    });
    const laneCount = Math.max(1, lanes.length);
    const timeFormatter = new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: bookingTimezone });
    return lanes.flatMap((lane, laneIndex) => lane.map((item) => {
      const clippedStart = Math.max(item.starts, dayStart);
      const clippedEnd = Math.min(item.ends, dayEnd);
      let span = 1;
      for (let nextLane = laneIndex + 1; nextLane < laneCount; nextLane += 1) {
        if (lanes[nextLane].some((other) => other.starts < item.ends && other.ends > item.starts)) break;
        span += 1;
      }
      const color = item.kind === "selected" ? "#df0024" : item.participantId ? interviewerColor(item.participantId) : "#0878b9";
      const startTime = timeFormatter.format(item.starts);
      const endTime = timeFormatter.format(item.ends);
      return <div key={item.key} className={`${styles.weekEvent} ${item.kind === "google" ? styles.weekEventGoogle : item.kind === "ats" ? styles.weekEventAts : styles.weekEventSelected}`} data-calendar-event={item.kind} title={`${item.title} · ${startTime}–${endTime}`} style={{
        top: `calc(var(--week-row-height) * ${(clippedStart - dayStart) / 1_800_000})`,
        height: `max(22px, calc(var(--week-row-height) * ${(clippedEnd - clippedStart) / 1_800_000}))`,
        left: `${laneIndex / laneCount * 100}%`, width: `${span / laneCount * 100}%`, borderLeft: `4px solid ${color}`,
      }}>
        <strong>{item.title}</strong><small><span>{startTime}–</span><wbr/><span>{endTime}</span></small>
      </div>;
    }));
  }
  const selectedTime = bookingStart && bookingEnd
    ? `${new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { weekday: "short", day: "numeric", month: "short", timeZone: bookingTimezone }).format(bookingStartMs)} · ${new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: bookingTimezone }).formatRange(bookingStartMs, bookingEndMs)}`
    : null;
  return <section className={`${styles.aux} ${styles.interviewWorkspace} ${styles.calendarPage}`} aria-label={en ? "Job interviews" : "Phỏng vấn theo Job"}>
    <header className={styles.calendarPageHeader}>
      <h2>{en ? "Interview scheduling" : "Lập lịch phỏng vấn"}</h2>
      <span>{isVietnamTimezone ? (en ? "Vietnam time" : "Giờ Việt Nam") : bookingTimezone} · {timezoneLabel}</span>
    </header>
    <div className={styles.calendarConnection} aria-label="Google Calendar">
      <div>
        <strong>{calendarNeedsReconnect ? (en ? "Google Calendar connection expired" : "Kết nối Google Calendar đã hết hạn")
          : calendarNeedsEventAccess ? (en ? "Connected for availability · Event creation access needed" : "Đã kết nối để xem lịch · Còn thiếu quyền tạo sự kiện")
          : connection?.connected ? (en ? "Google Calendar ready for booking" : "Google Calendar sẵn sàng đặt lịch")
          : connection ? (en ? "Google Calendar not connected" : "Chưa kết nối Google Calendar")
          : connectionError ? "Google Calendar" : (en ? "Checking your Google Calendar connection…" : "Đang kiểm tra kết nối Google Calendar…")}</strong>
        {connection?.google_email && <small>{connection.google_email}</small>}
        {connectionError && <p role="alert" className={styles.error}>{connectionError}</p>}
      </div>
      {connection && (!connection.connected || calendarNeedsReconnect || calendarNeedsEventAccess) && (
        <button type="button" className={styles.outline} disabled={connecting} onClick={() => void connectCalendar()}>
          {connecting ? (en ? "Connecting…" : "Đang kết nối…")
            : calendarNeedsReconnect ? (en ? "Reconnect Google Calendar" : "Kết nối lại Google Calendar")
            : calendarNeedsEventAccess ? (en ? "Grant event creation access" : "Cấp quyền tạo sự kiện")
            : (en ? "Connect Google Calendar" : "Kết nối Google Calendar")}
        </button>
      )}
    </div>
    <div className={styles.calendarBookingLayout}>
    <section className={styles.bookingPanel} aria-label={en ? "Book an interview" : "Đặt lịch phỏng vấn"}>
      <h3>{en ? "Book an interview" : "Đặt lịch phỏng vấn"}</h3>
      {applicationsError && <p role="alert" className={styles.error}>{applicationsError}</p>}
      {applicationsLoading ? <p role="status">{en ? "Loading eligible applications…" : "Đang tải hồ sơ đủ điều kiện…"}</p> : eligibleApplications.length === 0 ?
        <p className={styles.empty}>{en ? "No active application is at Screening or Interview stage for this Job." : "Job này chưa có hồ sơ đang hoạt động ở vòng Sơ loại hoặc Phỏng vấn."}</p> : <>
        <div className={styles.bookingGrid}>
          {initialApplicationId && bookingApplicationId === initialApplicationId && selectedApplication ? <div className={`${styles.bookingField} ${styles.bookingFull}`}>
            <span>{en ? "Candidate" : "Ứng viên"}</span>
            <div className={styles.bookingSelectedCandidate} aria-label={en ? "Selected candidate" : "Ứng viên đã chọn"}>
              <strong>{selectedApplication.candidate_name}</strong>
              <div className={styles.bookingCandidateMeta}><small>{en ? "Interview stage · selected from this Job’s Pipeline" : "Vòng Phỏng vấn · đã chọn từ Pipeline của Job"}</small>
                <button type="button" className={styles.changeCandidate} onClick={() => { setBookingApplicationId(""); setBookingStart(""); setBookingEnd(""); setBookingError(""); }}>{en ? "Choose another" : "Chọn ứng viên khác"}</button>
              </div>
            </div>
          </div> : <label className={`${styles.bookingField} ${styles.bookingFull}`}><span>{en ? "Candidate" : "Ứng viên"}</span><select value={bookingApplicationId} onChange={(event) => { setBookingApplicationId(event.target.value); setBookingStart(""); setBookingEnd(""); setBookingError(""); }}>
            <option value="">{en ? "Choose a candidate" : "Chọn ứng viên"}</option>
            {eligibleApplications.map((item) => <option key={item.application_id} value={item.application_id}>{item.candidate_name} · {item.stage === "SCREEN" ? (en ? "Screening" : "Sơ loại") : (en ? "Interview" : "Phỏng vấn")}</option>)}
          </select></label>}
          <label className={`${styles.bookingField} ${styles.bookingFull}`}><span>{en ? "Interview type" : "Loại phỏng vấn"}</span><select value={bookingType} onChange={(event) => setBookingType(event.target.value as typeof bookingType)}>
            <option value="PHONE_SCREEN">{en ? "Phone screen" : "Sơ loại qua điện thoại"}</option><option value="INTERVIEW">{en ? "Interview" : "Phỏng vấn"}</option><option value="FINAL">{en ? "Final interview" : "Phỏng vấn cuối"}</option>
          </select></label>
          <label className={`${styles.bookingField} ${styles.bookingFull}`}><span>{en ? "Meeting mode" : "Hình thức phỏng vấn"}</span><select value={bookingMeetingMode} onChange={(event) => { setBookingMeetingMode(event.target.value as "ONSITE" | "ONLINE"); setBookingMeetingUrl(""); }}><option value="ONLINE">{en ? "Online — create Google Meet" : "Online — tự tạo Google Meet"}</option><option value="ONSITE">{en ? "On-site" : "Phỏng vấn trực tiếp"}</option></select></label>
          {bookingMeetingMode === "ONLINE" && <label className={`${styles.bookingField} ${styles.bookingFull}`}><span>{en ? "Use another meeting link (optional)" : "Dùng link họp khác (không bắt buộc)"}</span><input type="url" maxLength={2048} placeholder={en ? "Leave blank to create a Google Meet link" : "Để trống để ATS tự tạo link Google Meet"} value={bookingMeetingUrl} onChange={(event) => setBookingMeetingUrl(event.target.value)} /></label>}
        </div>
        <fieldset className={styles.bookingParticipants}><legend>{en ? "Team members" : "Thành viên tham gia"}</legend>
          {rosterLoading ? <p role="status">{en ? "Loading job team…" : "Đang tải nhóm Job…"}</p> : rosterError ? <p role="alert" className={styles.error}>{rosterError}</p> : roster.length === 0 ? <p className={styles.empty}>{en ? "No members are assigned to this Job." : "Job chưa có thành viên được phân công."}</p> : <div className={styles.bookingParticipantPicker} role="group" aria-label={en ? "Job member calendars and interview invitees" : "Lịch thành viên Job và người được mời phỏng vấn"}>{roster.map((person) => {
            const status = weekAvailabilityCurrent ? weekAvailability?.calendars.find((item) => item.participant_id === person.id)?.status || "UNAVAILABLE" : "UNAVAILABLE";
            const roleLabel = person.role === "HIRING_MANAGER" ? "Hiring Manager" : person.role === "TA_RECRUITER" ? "TA / Recruiter" : "Interviewer";
            const name = rosterLabels.get(person.id);

            return <div key={person.id} className={styles.bookingMemberCard}>
              <label><input type="checkbox" checked={calendarParticipantIds.includes(person.id)} disabled={person.is_current_actor} onChange={(event) => toggleCalendarMember(person.id, event.target.checked)} /><span className={styles.bookingParticipantIdentity}><span className={styles.bookingParticipantName}><i style={{ backgroundColor: interviewerColor(person.id) }} />{name}</span>{person.email && person.email !== name && <small className={styles.bookingParticipantEmail}>{person.email}</small>}</span><small>{roleLabel}{person.id === organizerId ? (en ? " · Organizer" : " · Người tổ chức") : ""}</small>{calendarParticipantIds.includes(person.id) && <small className={styles.bookingCalendarStatus}>{weekAvailabilityBusy ? (en ? "Checking Google Calendar…" : "Đang kiểm tra Google Calendar…") : googleStatusLabel(status)}</small>}</label>
            </div>;
          })}</div>}
        </fieldset>
        {bookingError && <p role="alert" className={styles.error}>{bookingError}</p>}{bookingSuccess && <p role="status" className={styles.bookingSuccess}>{bookingSuccess}</p>}
        {bookingWriteScopeRequired && <p role="alert" className={styles.error}>
          {en ? `Organizer${organizerLabel ? ` (${organizerLabel})` : ""} has shared availability and still needs permission to create Google Calendar events.`
            : `Người tổ chức${organizerLabel ? ` (${organizerLabel})` : ""} đã chia sẻ lịch rảnh/bận và còn thiếu quyền tạo sự kiện.`}
        </p>}
        <div className={styles.bookingSelection} aria-live="polite">
          <span>{en ? "Selected time" : "Giờ đã chọn"}</span>
          <strong>{selectedTime || (en ? "Choose a slot in the weekly calendar" : "Chọn một khung giờ trên lịch tuần")}</strong>
        </div>
        <div className={styles.bookingActions}>
          <button className={styles.bookButton} type="button" disabled={bookingBusy || !canCreateBooking} onClick={() => void submitBooking()}>{bookingBusy ? (en ? "Booking…" : "Đang đặt lịch…") : (en ? "Block calendar & invite participants" : "Block lịch & mời người tham dự")}</button>
        </div>
        <p className={styles.bookingRecipientHint}>{en
          ? "Selected team members receive this Calendar invitation. Send the candidate’s invitation from Candidate invitation."
          : "Lịch này được gửi cho thành viên đã chọn. Gửi lịch cho ứng viên trong tab Thư mời ứng viên."}</p>
        {calendarSyncRetryId && <button className={styles.outline} type="button" disabled={calendarSyncBusy} onClick={() => void retryGoogleSync()}>{calendarSyncBusy ? (en ? "Retrying…" : "Đang đồng bộ lại…") : (en ? "Retry Google Calendar sync" : "Thử đồng bộ Google Calendar lại")}</button>}
      </>}
    </section>
        <section className={styles.weekAvailability} aria-label={en ? "Weekly participant availability" : "Lịch bận/rảnh trong tuần"}>
          <div className={styles.weekToolbar}>
            <div>
              <h3>{en ? "Weekly calendar" : "Lịch tuần"}</h3>
              <p className={styles.weekTimezone}>{en ? "Drag across free 30-minute slots to select a time." : "Kéo qua các ô trống 30 phút để chọn giờ phỏng vấn."}</p>
            </div>
            <div className={styles.weekControls}>
              <button type="button" className={styles.outline} onClick={() => shiftCalendarWeek(-1)} aria-label={en ? "Previous week" : "Tuần trước"}>‹</button>
              <button type="button" className={styles.outline} onClick={() => { setWeekAnchor(new Date()); setBookingStart(""); setBookingEnd(""); }}>{en ? "Today" : "Tuần này"}</button>
              <button type="button" className={styles.outline} onClick={() => shiftCalendarWeek(1)} aria-label={en ? "Next week" : "Tuần sau"}>›</button>
            </div>
            <span>{new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { day: "numeric", month: "short" }).format(calendarWeekStart)} – {new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { dateStyle: "medium" }).format(addDays(calendarWeekEnd, -1))}</span>
          </div>
          {weekAvailabilityError && <p role="alert" className={styles.error}>{weekAvailabilityError}</p>}
          <div className={styles.weekLegend}><span><i className={styles.legendGoogle} />Google Busy</span><span><i className={styles.legendAts} />{en ? "ATS interview" : "Lịch phỏng vấn ATS"}</span><span><i className={styles.legendSelected} />{en ? "Selected slot" : "Khung giờ đã chọn"}</span>{calendarParticipantIds.map((id) => <span key={id}><i style={{ backgroundColor: interviewerColor(id) }} />{rosterLabels.get(id) || id}</span>)}</div>
          {bookingApplicationId && calendarParticipantIds.length > 0 ? <div className={styles.weekCalendar} data-week-calendar="true">
            <div className={styles.weekHeader}><span title={bookingTimezone}>{timezoneLabel}</span>{calendarDays.map((day) => <strong key={dateKey(day)} data-selected-day={bookingStart && dateKey(new Date(bookingStart)) === dateKey(day) || undefined}><small>{new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { weekday: "short" }).format(day)}</small>{new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { day: "numeric", month: "short" }).format(day)}</strong>)}</div>
            <div className={styles.weekRows} data-calendar-rows="true" onPointerDown={onCalendarPointerDown} onPointerMove={onCalendarPointerMove} onPointerUp={onCalendarPointerUp} onPointerCancel={onCalendarPointerUp}>
              {calendarCells.map((index) => {
                const minute = 7 * 60 + index * 30;
                const timeLabel = String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
                return <div className={styles.weekRow} key={timeLabel}><span className={styles.weekTime}>{timeLabel}</span>{calendarDays.map((day) => {
                  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minute / 60), minute % 60);
                  const end = new Date(start.getTime() + 30 * 60_000);
                  const rangeOk = end.getHours() < 21 || (end.getHours() === 21 && end.getMinutes() === 0);
                  const cellSlots = weekAvailabilityCurrent && weekAvailability ? weekAvailability.slots.filter((slot) => calendarParticipantIds.includes(slot.participant_id) && overlaps(start.getTime(), end.getTime(), slot)) : [];
                  const cellInterviews = visibleBookingInterviews.filter((item) => Date.parse(item.starts_at) < end.getTime() && Date.parse(item.ends_at) > start.getTime());
                  const past = start.getTime() <= Date.now();
                  const selected = Boolean(bookingStart && new Date(bookingStart).getTime() < end.getTime() && new Date(bookingEnd).getTime() > start.getTime());
                  const selectedStart = selected && start.getTime() === bookingStartMs;
                  const selectedEnd = selected && end.getTime() === bookingEndMs;
                  const unknown = !weekAvailabilityCurrent || calendarHasUnknownStatus || weekAvailabilityBusy || Boolean(weekAvailabilityError);
                  const disabled = past || unknown || !rangeOk || cellSlots.length > 0;
                  const googlePeople = [...new Set(cellSlots.filter((slot) => slot.source === "GOOGLE").map((slot) => rosterLabels.get(slot.participant_id)).filter(Boolean))];
                  const atsPeople = [...new Set(cellSlots.filter((slot) => slot.source === "ATS").map((slot) => rosterLabels.get(slot.participant_id)).filter(Boolean))];
                  const busyText = [googlePeople.length ? `${en ? "Google busy" : "Google bận"}: ${googlePeople.join(", ")}` : "", atsPeople.length ? `${en ? "ATS busy" : "ATS bận"}: ${atsPeople.join(", ")}` : ""].filter(Boolean).join(" · ");
                  const interviewText = cellInterviews.length ? `${en ? "Interview" : "Phỏng vấn"}: ${[...new Set(cellInterviews.map((item) => item.candidate_name))].join(", ")}` : "";
                  const title = busyText || interviewText || (unknown ? (en ? "Calendar availability is not verified" : "Chưa xác minh được lịch") : timeLabel);
                  const classes = [styles.weekCell, unknown && !past ? styles.weekUnknown : "", cellSlots.some((slot) => slot.source === "GOOGLE") ? styles.weekMiniGoogleBusy : "", cellSlots.some((slot) => slot.source === "ATS") ? styles.weekMiniAtsBusy : "", selected ? styles.weekSelected : "", selectedStart ? styles.weekSelectedStart : "", selectedEnd ? styles.weekSelectedEnd : ""].filter(Boolean).join(" ");
                  return <button key={`${dateKey(day)}-${index}`} type="button" data-calendar-slot="true" data-day={dateKey(day)} data-index={index} data-range-selected={selected || undefined} data-selected-start={selectedStart || undefined} data-selected-end={selectedEnd || undefined} aria-disabled={disabled} className={classes} disabled={disabled} title={selectedStart ? `${en ? "Starts" : "Bắt đầu"} ${timeLabel}` : selectedEnd ? `${en ? "Ends" : "Kết thúc"} ${String(Math.floor((minute + 30) / 60)).padStart(2, "0")}:${String((minute + 30) % 60).padStart(2, "0")}` : title} aria-label={`${new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { dateStyle: "full" }).format(day)}${title ? ` · ${title}` : ""} · ${timeLabel}`} onClick={(event) => { if (event.detail === 0) applyCalendarRange(day, index, index); }} />;
                })}</div>;
              })}
              <div className={styles.weekEventLayer} aria-hidden="true">{calendarDays.map((day, dayIndex) => <div className={styles.weekDayEvents} key={dateKey(day)} style={{ gridColumn: dayIndex + 2 }}>{renderCalendarDayEvents(day, dayIndex)}</div>)}</div>
            </div>
          </div> : <p className={styles.empty}>{en ? "Select a candidate and team members to load the week." : "Chọn ứng viên và thành viên tham gia để xem lịch tuần."}</p>}
        </section>
    </div>
    {showWorklist && <section className={styles.interviewListPanel} aria-label={en ? "Interview list" : "Danh sách phỏng vấn"}>
    <h3>{en ? "Interview list" : "Danh sách phỏng vấn"}</h3>
    <div className={styles.subTabs} role="group" aria-label={en ? "Interview status" : "Trạng thái phỏng vấn"}>
      {statuses.map((value) => <button key={value} type="button" aria-pressed={status === value} className={status === value ? styles.currentSubTab : ""}
        onClick={() => { setStatus(value); setOffset(0); }}>{statusText(value)}</button>)}
    </div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {busy ? <p role="status">{en ? "Loading schedule…" : "Đang tải lịch…"}</p> :
      <div className={styles.twoColumn}>
        <div className={styles.tableScroll}><table className={styles.nativeTable}><thead><tr><th>{en ? "Candidate" : "Ứng viên"}</th><th>{en ? "Start (GMT+7)" : "Bắt đầu (GMT+7)"}</th><th>{en ? "Interview type" : "Loại phỏng vấn"}</th></tr></thead>
          <tbody>{items.map((item) => <tr key={item.id}><td><button className={styles.linkButton} aria-pressed={selectedId === item.id} type="button" onClick={() => setSelectedId(item.id)}>{item.candidate_name}</button></td>
            <td>{date(item.starts_at)}</td><td>{item.interview_type === "PHONE_SCREEN" ? (en ? "Phone screen" : "Sơ loại qua điện thoại")
              : item.interview_type === "FINAL" ? (en ? "Final interview" : "Phỏng vấn cuối")
              : item.interview_type === "INTERVIEW" ? (en ? "Interview" : "Phỏng vấn") : item.interview_type}</td></tr>)}</tbody></table>
          {!items.length && !error && <p className={styles.empty}>{en ? "No matching appointments on this API page." : "Không có lịch thuộc Job này trong trang dữ liệu hiện tại."}</p>}
        </div>
        <aside className={styles.detailPane} aria-label={en ? "Schedule details" : "Chi tiết lịch"}>
          <h3>{en ? "Interview details" : "Chi tiết phỏng vấn"}</h3>
          {active && <strong className={styles.interviewDetailName}>{active.candidate_name}</strong>}
          {active ? <dl className={styles.facts}>
            <dt>{en ? "Status" : "Trạng thái"}</dt><dd>{statusText(active.status)}</dd>
            <dt>{en ? "Start (GMT+7)" : "Bắt đầu (GMT+7)"}</dt><dd>{date(active.starts_at)}</dd>
            <dt>{en ? "End (GMT+7)" : "Kết thúc (GMT+7)"}</dt><dd>{date(active.ends_at)}</dd>
            <dt>{en ? "Location" : "Địa điểm"}</dt><dd>{active.location || "—"}</dd>
            <dt>{en ? "Feedback" : "Đánh giá"}</dt><dd>{active.feedback_count}</dd>
            <dt>{en ? "Interviewers" : "Người phỏng vấn"}</dt><dd>{active.participants?.map((p) => p.display_name).join(", ") || "—"}</dd>
          </dl> : <p className={styles.empty}>{en ? "Select an interview." : "Chọn một lịch để xem chi tiết."}</p>}
          {active?.can_manage && active.participants?.length > 0 && <div className={styles.availability}>
            <button className={styles.outline} type="button" disabled={availabilityLoading} onClick={() => void loadParticipantAvailability(active)}>
              {availabilityLoading ? (en ? "Loading schedules…" : "Đang tải lịch…") : (en ? "Check Google and ATS availability" : "Kiểm tra lịch Google và ATS của người tham gia")}
            </button>
            <p>{en ? "Shows Google Calendar Free/Busy and ATS appointments for the 7 days starting on this interview date. Event details are never shown." : "Hiển thị giờ Busy từ Google Calendar và lịch ATS trong 7 ngày tính từ ngày phỏng vấn. Không hiển thị nội dung sự kiện."}</p>
            {availabilityInterviewId === active.id && availabilityLoading && <p role="status">{en ? "Loading busy times…" : "Đang tải các khung giờ bận…"}</p>}
            {availabilityInterviewId === active.id && availabilityError && <p className={styles.error} role="alert">{availabilityError}</p>}
            {availabilityInterviewId === active.id && !availabilityLoading && !availabilityError && active.participants.map((person) => {
              const blocks = availabilitySlots.filter((slot) => slot.participant_id === person.id);
              const googleStatus = availabilityCalendars.find((entry) => entry.participant_id === person.id)?.status || "UNAVAILABLE";
              const googleBlocks = blocks.filter((slot) => slot.source === "GOOGLE");
              const atsBlocks = blocks.filter((slot) => slot.source === "ATS");
              const googleLabel = en
                ? ({ AVAILABLE: "Google Calendar checked", NO_ACCESS: "Google Calendar access unavailable", NO_EMAIL: "Google account email not found", NOT_CONFIGURED: "Google connection is not configured", NOT_CONNECTED: "Interviewer has not connected Google Calendar", EMAIL_MISMATCH: "Google email does not match ATS account", REAUTH_REQUIRED: "Google connection expired; reconnect required", UNAVAILABLE: "Google Calendar could not be checked" } as const)[googleStatus]
                : ({ AVAILABLE: "Đã kiểm tra Google Calendar", NO_ACCESS: "Google không cho phép xem lịch", NO_EMAIL: "Không tìm thấy email Google", NOT_CONFIGURED: "Chưa cấu hình kết nối Google", NOT_CONNECTED: "Interviewer chưa kết nối Google Calendar", EMAIL_MISMATCH: "Email Google không khớp email ATS", REAUTH_REQUIRED: "Kết nối Google hết hạn, cần kết nối lại", UNAVAILABLE: "Không kiểm tra được Google Calendar" } as const)[googleStatus];
              return <div className={styles.availabilityPerson} key={person.id}>
                <strong>{person.display_name}</strong>
                <span>{googleLabel}</span>
                {googleStatus === "AVAILABLE" && googleBlocks.length === 0 && <span>{en ? "No busy Google Calendar events in this period." : "Google Calendar không có giờ bận trong khoảng này."}</span>}
                {googleBlocks.map((slot) => <span key={"google-" + slot.participant_id + "-" + slot.starts_at}>{date(slot.starts_at)} – {date(slot.ends_at)} · Google Busy</span>)}
                {atsBlocks.map((slot) => <span key={"ats-" + slot.participant_id + "-" + slot.starts_at}>{date(slot.starts_at)} – {date(slot.ends_at)} · {en ? "ATS appointment" : "Lịch hẹn ATS"}</span>)}
              </div>;
            })}
          </div>}
          {active && <InterviewLifecycleActions
            key={active.id}
            item={active}
            en={en}
            onChanged={() => setReloadWorklist((value) => value + 1)}
            onAccessLost={onAccessLost}
          />}
        </aside>
      </div>}
    <div className={styles.pager}><span>{en ? "Worklist page" : "Trang lịch tổng"} {Math.floor(offset / LIMIT) + 1}</span>
      <button className={styles.outline} type="button" disabled={busy || offset === 0} onClick={() => setOffset(offset - LIMIT)}>{en ? "Previous" : "Trước"}</button>
      <button className={styles.outline} type="button" disabled={busy || !hasNext} onClick={() => setOffset(offset + LIMIT)}>{en ? "Next" : "Tiếp"}</button>
    </div>
    <p className={styles.footnote}>{en ? "Showing interviews for this Job only. Access follows your Job permissions." : "Danh sách chỉ hiển thị lịch của Job này, theo quyền truy cập Job của bạn."}</p>
    </section>}
  </section>;
}
