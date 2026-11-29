"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { getClient, ApiError } from "@/lib/supabase";
import { listApplications, type Application } from "@/lib/applications";
import { candidateProfile } from "@/lib/candidates";
import { getCandidateCalendarInviteStatus, listInterviewWorklist, sendCandidateCalendarInvite, type CandidateCalendarInvitation, type InterviewWorklistItem } from "@/lib/interviews";
import { useLanguage } from "./language";
import { CalendarDays, Copy, Ellipsis, Pencil, Plus, RefreshCw, Save, Trash2, X } from "lucide-react";
import styles from "./bosch-interview-templates.module.css";

type Mode = "ONSITE" | "ONLINE";
type InvitationTemplate = { id: string; name: string; delivery_mode: Mode; subject: string; body_text: string; is_active: boolean; created_by: string; updated_at: string };
type Draft = Pick<InvitationTemplate, "name" | "delivery_mode" | "subject" | "body_text" | "is_active">;
const emptyDraft: Draft = { name: "", delivery_mode: "ONSITE", subject: "", body_text: "", is_active: true };
const sampleValues: Record<string, string> = {
  candidate_name: "Nguyen Van A", job_title: "Software Engineer", interview_date: "30 Nov 2026", interview_time: "10:00–11:00 (GMT+7)",
  location: "Bosch office, Ho Chi Minh City", meeting_link: "https://meet.google.com/example", interviewer_names: "Phuc Pham", recruiter_name: "",
};
const tokens = Object.keys(sampleValues).filter((token) => token !== "recruiter_name");
function renderPreview(value: string) { return value.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (match, key: string) => sampleValues[key] ?? match); }

function scheduleDateTime(interview: InterviewWorklistItem, locale: "vi" | "en") {
  const timezone = interview.timezone || "Asia/Ho_Chi_Minh";
  try {
    const starts = new Date(interview.starts_at);
    const ends = new Date(interview.ends_at);
    const date = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { day: "2-digit", month: "short", year: "numeric", timeZone: timezone }).format(starts);
    const clock = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { hour: "2-digit", minute: "2-digit", hour12: locale === "en", timeZone: timezone });
    const time = `${clock.format(starts)}–${clock.format(ends)}`;
    const zone = new Intl.DateTimeFormat("en", { timeZone: timezone, timeZoneName: "shortOffset" }).formatToParts(starts).find((part) => part.type === "timeZoneName")?.value;
    return { date, time: zone ? `${time} (${zone})` : time };
  } catch {
    return { date: new Date(interview.starts_at).toLocaleDateString(), time: `${new Date(interview.starts_at).toLocaleTimeString()}–${new Date(interview.ends_at).toLocaleTimeString()}` };
  }
}

export default function BoschInterviewTemplates({ onAccessLost, jobId, jobTitle, initialApplication }: { onAccessLost: () => void; jobId: string; jobTitle: string; initialApplication: Application | null }) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const [rows, setRows] = useState<InvitationTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editing, setEditing] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [applications, setApplications] = useState<Application[]>([]);
  const [applicationId, setApplicationId] = useState(initialApplication?.application_id || "");
  const [candidateEmail, setCandidateEmail] = useState("");
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const libraryRef = useRef<HTMLElement>(null);
  const [scheduledInterviews, setScheduledInterviews] = useState<InterviewWorklistItem[]>([]);
  const [selectedInterviewId, setSelectedInterviewId] = useState("");
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState("");
  const rsvpRequestRef = useRef(false);
  const [calendarInvite, setCalendarInvite] = useState<CandidateCalendarInvitation | null>(null);
  const [calendarInviteLoading, setCalendarInviteLoading] = useState(false);
  const [calendarInviteError, setCalendarInviteError] = useState("");
  const previewSubject = useMemo(() => renderPreview(draft.subject), [draft.subject]);
  const previewBody = useMemo(() => renderPreview(draft.body_text), [draft.body_text]);
  const selectedInterview = scheduledInterviews.find((row) => row.id === selectedInterviewId) || scheduledInterviews[0] || null;

  const load = useCallback(async () => {
    setLoading(true); setError(""); setNotice("");
    try {
      const { data, error: queryError } = await getClient().from("interview_invitation_templates").select("id,name,delivery_mode,subject,body_text,is_active,created_by,updated_at").order("updated_at", { ascending: false });
      if (queryError) throw queryError;
      setRows((data || []) as InvitationTemplate[]);
    } catch (cause) {
      const code = (cause as { code?: string })?.code;
      if ((cause as ApiError)?.status === 401) onAccessLost();
      setRows([]);
      setError(code === "42P01"
        ? (en ? "The template table is missing in the Preview database. Apply the ATS backend migration first." : "Cơ sở dữ liệu Preview chưa có bảng mẫu thư. Cần áp dụng migration backend ATS trước.")
        : code === "42501"
          ? (en ? "Your ATS account does not have access to the template library." : "Tài khoản ATS chưa được cấp quyền truy cập thư viện mẫu.")
          : (en ? "Could not load invitation templates." : "Không tải được mẫu thư mời."));
    } finally { setLoading(false); }
  }, [en, onAccessLost]);

  useEffect(() => { void load(); }, [load, refresh]);
  useEffect(() => {
    let active = true;
    void listApplications(jobId, 100, 0).then(({ applications: rows }) => {
      if (!active) return;
      const available = rows.filter((row) => row.status === "ACTIVE");
      setApplications(available);
      setApplicationId(initialApplication && available.some((row) => row.application_id === initialApplication.application_id)
        ? initialApplication.application_id : "");
    }).catch((cause) => {
      if (!active) return;
      setError(cause instanceof Error ? cause.message : (en ? "Could not load Job candidates." : "Không tải được danh sách ứng viên của Job."));
      if ((cause as ApiError)?.status === 401) onAccessLost();
    });
    return () => { active = false; };
  }, [en, initialApplication, jobId, onAccessLost]);
  useEffect(() => {
    let active = true;
    const selected = applications.find((row) => row.application_id === applicationId);
    setCandidateEmail("");
    if (!selected) return () => { active = false; };
    setCandidateLoading(true);
    void candidateProfile(selected.candidate_id).then(({ candidate }) => {
      if (active) setCandidateEmail(candidate.email || "");
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : (en ? "Could not load candidate email." : "Không tải được email ứng viên."));
      if ((cause as ApiError)?.status === 401) onAccessLost();
    }).finally(() => { if (active) setCandidateLoading(false); });
    return () => { active = false; };
  }, [applicationId, applications, en, onAccessLost]);
  useEffect(() => {
    let active = true;
    setScheduledInterviews([]);
    setSelectedInterviewId("");
    setScheduleError("");
    if (!applicationId) { setScheduleLoading(false); return () => { active = false; }; }
    setScheduleLoading(true);
    void listInterviewWorklist("SCHEDULED", 100, 0, applicationId).then((rows) => {
      if (!active) return;
      const matches = rows.filter((row) => row.job_id === jobId && row.application_id === applicationId && row.status === "SCHEDULED");
      const now = Date.now();
      matches.sort((a, b) => {
        const aStart = Date.parse(a.starts_at); const bStart = Date.parse(b.starts_at);
        const aUpcoming = aStart >= now; const bUpcoming = bStart >= now;
        if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
        return aUpcoming ? aStart - bStart : bStart - aStart;
      });
      setScheduledInterviews(matches);
      setSelectedInterviewId(matches[0]?.id || "");
    }).catch((cause) => {
      if (!active) return;
      setScheduleError(cause instanceof Error ? cause.message : (en ? "Could not load the booked interview." : "Không tải được lịch phỏng vấn đã đặt."));
      if ((cause as ApiError)?.status === 401) onAccessLost();
    }).finally(() => { if (active) setScheduleLoading(false); });
    return () => { active = false; };
  }, [applicationId, en, jobId, onAccessLost]);
  useEffect(() => {
    let active = true;
    setCalendarInvite(null);
    setCalendarInviteError("");
    if (!selectedInterview || !candidateEmail) { setCalendarInviteLoading(false); return () => { active = false; }; }
    setCalendarInviteLoading(true);
    void getCandidateCalendarInviteStatus(selectedInterview.id).then((result) => {
      if (active) setCalendarInvite(result);
    }).catch((cause) => {
      if (!active) return;
      setCalendarInviteError(cause instanceof Error ? cause.message : (en ? "Could not load the candidate RSVP status." : "Không tải được trạng thái phản hồi lịch của ứng viên."));
      if ((cause as ApiError)?.status === 401) onAccessLost();
    }).finally(() => { if (active) setCalendarInviteLoading(false); });
    return () => { active = false; };
  }, [candidateEmail, en, onAccessLost, selectedInterview?.id]);
  useEffect(() => {
    if (!selectedInterview || !calendarInvite?.invited) return;
    let active = true;
    const checkResponse = async () => {
      if (!active || document.visibilityState !== "visible" || rsvpRequestRef.current) return;
      rsvpRequestRef.current = true;
      try {
        const result = await getCandidateCalendarInviteStatus(selectedInterview.id);
        if (active) setCalendarInvite(result);
      } catch (cause) {
        if ((cause as ApiError)?.status === 401) onAccessLost();
      } finally {
        rsvpRequestRef.current = false;
      }
    };
    const timer = window.setInterval(() => { void checkResponse(); }, 20000);
    document.addEventListener("visibilitychange", checkResponse);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkResponse);
    };
  }, [calendarInvite?.invited, onAccessLost, selectedInterview?.id]);
  useEffect(() => {
    if (!selectedTemplateId || !rows.some((row) => row.id === selectedTemplateId && row.is_active))
      setSelectedTemplateId(rows.find((row) => row.is_active)?.id || "");
  }, [rows, selectedTemplateId]);
  useEffect(() => {
    const closeMenusOutside = (event: PointerEvent) => {
      const target = event.target;
      libraryRef.current?.querySelectorAll("details[open]").forEach((menu) => {
        if (target instanceof Node && !menu.contains(target)) menu.removeAttribute("open");
      });
    };
    document.addEventListener("pointerdown", closeMenusOutside);
    return () => document.removeEventListener("pointerdown", closeMenusOutside);
  }, []);
  function startCreate(mode: Mode = "ONSITE") { setDraft({ ...emptyDraft, delivery_mode: mode }); setEditing(null); setFormOpen(true); setNotice(""); setError(""); }
  function startEdit(row: InvitationTemplate) { setDraft({ name: row.name, delivery_mode: row.delivery_mode, subject: row.subject, body_text: row.body_text, is_active: row.is_active }); setEditing(row.id); setFormOpen(true); setNotice(""); setError(""); }
  function closeForm() { setFormOpen(false); setEditing(null); setDraft(emptyDraft); }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = draft.name.trim(); const subject = draft.subject.trim(); const body = draft.body_text.trim();
    if (!name || !subject || !body) { setError(en ? "Enter a name, subject, and message." : "Nhập tên mẫu, tiêu đề và nội dung thư."); return; }
    if (name.length > 120 || subject.length > 240 || body.length > 12000) { setError(en ? "The template is too long." : "Nội dung mẫu vượt quá độ dài cho phép."); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      const { data: auth, error: authError } = await getClient().auth.getUser();
      if (authError || !auth.user) throw new ApiError(en ? "Sign in again to continue." : "Vui lòng đăng nhập lại để tiếp tục.", 401);
      const payload = { name, delivery_mode: draft.delivery_mode, subject, body_text: body, is_active: draft.is_active, created_by: auth.user.id, updated_at: new Date().toISOString() };
      const result = editing
        ? await getClient().from("interview_invitation_templates").update({ name, delivery_mode: draft.delivery_mode, subject, body_text: body, is_active: draft.is_active, updated_at: payload.updated_at }).eq("id", editing)
        : await getClient().from("interview_invitation_templates").insert(payload);
      if (result.error) throw result.error;
      closeForm(); setNotice(en ? "Template saved." : "Đã lưu mẫu thư mời."); setRefresh((value) => value + 1);
    } catch (cause) {
      const code = (cause as { code?: string })?.code;
      if ((cause as ApiError)?.status === 401) onAccessLost();
      setError(code === "42501" ? (en ? "You don't have permission to save this template." : "Tài khoản không có quyền lưu mẫu này.") : (cause instanceof Error ? cause.message : (en ? "Could not save the template." : "Không lưu được mẫu thư mời.")));
    } finally { setSaving(false); }
  }
  async function remove(row: InvitationTemplate) {
    if (!window.confirm(en ? `Delete “${row.name}”?` : `Xóa mẫu “${row.name}”?`)) return;
    setError(""); setNotice("");
    const { error: deleteError } = await getClient().from("interview_invitation_templates").delete().eq("id", row.id);
    if (deleteError) { setError(en ? "Could not delete this template. Check that you own it or have Admin access." : "Không xóa được mẫu này. Kiểm tra bạn là người tạo mẫu hoặc có quyền Admin."); return; }
    setRows((current) => current.filter((item) => item.id !== row.id));
    setNotice(en ? "Template deleted." : "Đã xóa mẫu thư mời.");
  }
  async function copyTemplate(row: InvitationTemplate) {
    const content = `Subject: ${row.subject}\n\n${row.body_text}`;
    try { await navigator.clipboard.writeText(content); setNotice(en ? "Template text copied with placeholders ready to fill in." : "Đã sao chép nội dung mẫu; hãy điền các biến còn trống trước khi gửi."); }
    catch { setNotice(en ? "Clipboard access is unavailable in this browser." : "Trình duyệt chưa cấp quyền sao chép nội dung."); }
  }

  const selectedApplication = applications.find((row) => row.application_id === applicationId);
  const selectedTemplate = rows.find((row) => row.id === selectedTemplateId && row.is_active);
  const formattedSchedule = selectedInterview ? scheduleDateTime(selectedInterview, locale) : null;
  const interviewerNames = selectedInterview?.participants.map((person) => person.display_name.trim()).filter(Boolean).join(", ") || "";
  const scheduledValues: Record<string, string> = selectedInterview ? {
    interview_date: formattedSchedule?.date || "",
    interview_time: formattedSchedule?.time || "",
    location: selectedInterview.location || (en ? "To be confirmed" : "Sẽ xác nhận"),
    meeting_link: selectedInterview.meeting_url || (en ? "To be confirmed" : "Sẽ xác nhận"),
    interviewer_names: interviewerNames || (en ? "To be confirmed" : "Sẽ xác nhận"),
  } : { interview_date: "", interview_time: "", location: "", meeting_link: "", interviewer_names: "" };
  const renderedEmail = selectedTemplate && selectedInterview ? {
    subject: renderEmailText(selectedTemplate.subject, { ...scheduledValues, recruiter_name: "", candidate_name: selectedApplication?.candidate_name || "", job_title: jobTitle }),
    body: renderEmailText(selectedTemplate.body_text, { ...scheduledValues, recruiter_name: "", candidate_name: selectedApplication?.candidate_name || "", job_title: jobTitle }),
  } : null;
  async function sendCalendarInvitation() {
    if (!selectedInterview || !renderedEmail || rsvpRequestRef.current) return;
    rsvpRequestRef.current = true;
    setCalendarInviteLoading(true); setCalendarInviteError(""); setError(""); setNotice("");
    try {
      const result = await sendCandidateCalendarInvite(selectedInterview.id, renderedEmail.subject, renderedEmail.body);
      setCalendarInvite(result);
      setNotice(result.sent
        ? (en ? "Google Calendar sent the invitation with the selected template. Existing internal attendees may also receive an event update." : "Google Calendar đã gửi lời mời kèm mẫu đã chọn. Người tham gia nội bộ hiện tại có thể nhận thông báo cập nhật lịch.")
        : (en ? "The same template is already on this invitation; Google did not send it again." : "Mẫu này đã có trong lời mời; Google không gửi trùng lần nữa."));
    } catch (cause) {
      setCalendarInviteError(cause instanceof Error ? cause.message : (en ? "Could not send the candidate Calendar invitation." : "Không gửi được lời mời Calendar cho ứng viên."));
      if ((cause as ApiError)?.status === 401) onAccessLost();
    } finally { rsvpRequestRef.current = false; setCalendarInviteLoading(false); }
  }
  async function refreshCandidateResponse() {
    if (!selectedInterview || rsvpRequestRef.current) return;
    rsvpRequestRef.current = true;
    setCalendarInviteLoading(true); setCalendarInviteError(""); setError("");
    try {
      const result = await getCandidateCalendarInviteStatus(selectedInterview.id);
      setCalendarInvite(result);
    } catch (cause) {
      setCalendarInviteError(cause instanceof Error ? cause.message : (en ? "Could not refresh the candidate response." : "Không tải được phản hồi ứng viên."));
      if ((cause as ApiError)?.status === 401) onAccessLost();
    } finally { rsvpRequestRef.current = false; setCalendarInviteLoading(false); }
  }
  const responseLabel = (value?: string) => {
    const status = String(value || "NOT_INVITED").toUpperCase();
    if (status === "ACCEPTED") return en ? "Accepted" : "Đã chấp nhận";
    if (status === "DECLINED") return en ? "Declined" : "Đã từ chối";
    if (status === "TENTATIVE") return en ? "Maybe" : "Có thể";
    if (status === "NEEDS_ACTION" || status === "NEEDSACTION") return en ? "Waiting for candidate response" : "Đang chờ ứng viên phản hồi";
    return en ? "Not invited" : "Chưa gửi lời mời";
  }
  const recipient = candidateLoading
    ? (en ? "Loading candidate email…" : "Đang tải email ứng viên…")
    : candidateEmail && selectedApplication
      ? `${selectedApplication.candidate_name} <${candidateEmail}>`
      : selectedApplication
        ? (en ? "No candidate email on file" : "Ứng viên chưa có email trong hồ sơ")
        : "—";

  return <section className={styles.root} aria-label={en ? "Candidate invitation" : "Thư mời ứng viên"}>
    <header className={styles.header}>
      <div>
        <h2>{en ? "Candidate invitation" : "Thư mời ứng viên"}</h2>
        <p>{en ? "Send a Google Calendar invitation using the selected template." : "Gửi lời mời Google Calendar theo mẫu đã chọn."}</p>
      </div>
      <button type="button" className={styles.refresh} onClick={() => setRefresh((value) => value + 1)} disabled={loading}>
        <RefreshCw size={16}/>{en ? "Refresh" : "Tải lại"}
      </button>
    </header>
    <div className={styles.invitationLayout}>
      <section className={styles.composer} aria-label={en ? "Prepare candidate invitation" : "Soạn thư mời ứng viên"}>
        <h3>{en ? "Prepare invitation" : "Soạn thư mời"}</h3>
        <div className={styles.composerGrid}>
          <label>{en ? "Candidate" : "Ứng viên"}
            <select value={applicationId} onChange={(event) => setApplicationId(event.target.value)}>
              <option value="">{en ? "Choose a candidate" : "Chọn ứng viên"}</option>
              {applications.map((row) => <option key={row.application_id} value={row.application_id}>{row.candidate_name}</option>)}
            </select>
          </label>
          <label>{en ? "Email template" : "Mẫu email"}
            <select value={selectedTemplateId} onChange={(event) => setSelectedTemplateId(event.target.value)}>
              <option value="">{en ? "Choose a template" : "Chọn mẫu thư"}</option>
              {rows.filter((row) => row.is_active).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>
          {scheduledInterviews.length > 1 && <label>{en ? "Interview appointment" : "Lịch phỏng vấn"}
            <select value={selectedInterviewId} onChange={(event) => setSelectedInterviewId(event.target.value)}>
              {scheduledInterviews.map((row) => {
                const formatted = scheduleDateTime(row, locale);
                return <option key={row.id} value={row.id}>{formatted.date} · {formatted.time}</option>;
              })}
            </select>
          </label>}
        </div>
        {scheduleLoading && <p className={styles.note} role="status">{en ? "Loading the booked interview details…" : "Đang lấy thông tin lịch đã đặt…"}</p>}
        {scheduleError && <p className={styles.error} role="alert">{scheduleError}</p>}
        {selectedApplication && !scheduleLoading && !scheduleError && !selectedInterview && <p className={styles.scheduleNotice} role="status">
          {en ? "No scheduled interview was found for this candidate on this Job. Book the internal calendar first."
            : "Chưa tìm thấy lịch phỏng vấn của ứng viên này trong Job. Hãy đặt lịch nội bộ trước."}
        </p>}
        {selectedInterview && formattedSchedule && <div className={styles.linkedInterview}>
          <CalendarDays size={24} aria-hidden="true"/>
          <div>
            <strong>{en ? "Linked interview" : "Lịch phỏng vấn đã liên kết"}</strong>
            <span>{formattedSchedule.date} · {formattedSchedule.time}</span>
            {selectedInterview.location && <span>{selectedInterview.location}</span>}
          </div>
        </div>}
        <div className={styles.calendarInvite}>
          <div className={styles.responseRow}>
            <strong>{en ? "Candidate response" : "Phản hồi ứng viên"}</strong>
            <span className={styles.responseBadge} data-response={calendarInvite?.response_status?.toUpperCase()} role="status">
              {calendarInviteLoading ? (en ? "Loading…" : "Đang tải…") : responseLabel(calendarInvite?.response_status)}
            </span>
          </div>
          <div className={styles.inviteButtons}>
            <button type="button" className={styles.primary} onClick={() => void sendCalendarInvitation()}
              disabled={!selectedInterview || !candidateEmail || candidateLoading || scheduleLoading || calendarInviteLoading || !selectedTemplate || !renderedEmail}>
              {calendarInviteLoading ? (en ? "Sending / updating invitation…" : "Đang gửi / cập nhật lời mời…") : (en ? "Send or update invitation" : "Gửi hoặc cập nhật lời mời")}
            </button>
            {calendarInvite?.invited && <button type="button" className={styles.secondary} onClick={() => void refreshCandidateResponse()} disabled={calendarInviteLoading}>
              {calendarInviteLoading ? (en ? "Checking…" : "Đang kiểm tra…") : (en ? "Check response now" : "Kiểm tra phản hồi ngay")}
            </button>}
          </div>
          {calendarInvite?.calendar_organizer_email && <p className={styles.note}>{en ? "Calendar organizer" : "Tài khoản tổ chức lịch"}: {calendarInvite.calendar_organizer_email}</p>}
          {calendarInviteError && <p className={styles.error} role="alert">{calendarInviteError}</p>}
        </div>
      </section>
      <section className={styles.invitationPreview} aria-label={en ? "Candidate Calendar invitation preview" : "Xem trước lời mời Calendar cho ứng viên"}>
        <h3>{en ? "Invitation preview" : "Xem trước thư mời"}</h3>
        <dl className={styles.previewFields}>
          <div><dt>{en ? "To" : "Người nhận"}</dt><dd>{recipient}</dd></div>
          <div><dt>{en ? "Subject" : "Tiêu đề"}</dt><dd>{renderedEmail?.subject || "—"}</dd></div>
        </dl>
        <div className={styles.previewMessage}>
          {renderedEmail ? <p>{renderedEmail.body}</p> : <p className={styles.note}>
            {en ? "Choose a candidate with a booked interview and select an active template." : "Chọn ứng viên đã có lịch phỏng vấn và một mẫu thư đang bật."}
          </p>}
        </div>
        <footer className={styles.previewFooter}>
          {en ? "Google Calendar provides Yes / No / Maybe RSVP options. Internal attendees may receive an event update."
            : "Ứng viên có thể trả lời Có / Không / Có thể trên Google Calendar. Thành viên nội bộ có thể nhận thông báo cập nhật lịch."}
        </footer>
      </section>
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    <section className={styles.templateLibrary} aria-labelledby="invitation-templates-heading" ref={libraryRef}>
      <header className={styles.libraryHeader}>
        <h3 id="invitation-templates-heading">{en ? "Invitation templates" : "Mẫu thư mời"}</h3>
        <button type="button" className={styles.secondary} onClick={() => startCreate()}><Plus size={16}/>{en ? "Create template" : "Tạo mẫu thư"}</button>
      </header>
    {formOpen && <form className={styles.editor} onSubmit={(event) => void save(event)}>
      <div className={styles.editorHeader}><div><h3>{editing ? (en ? "Edit template" : "Sửa mẫu thư") : (en ? "New invitation template" : "Mẫu thư mời mới")}</h3><p>{en ? "Use the placeholders below; the preview shows sample values." : "Chèn các biến bên dưới; phần xem trước hiển thị dữ liệu ví dụ."}</p></div><button type="button" className={styles.iconButton} aria-label={en ? "Close editor" : "Đóng biểu mẫu"} onClick={closeForm}><X size={18}/></button></div>
      <div className={styles.formGrid}><label>{en ? "Template name" : "Tên mẫu"}<input autoFocus maxLength={120} required value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder={en ? "On-site interview invitation" : "Thư mời phỏng vấn tại văn phòng"}/></label><label>{en ? "Interview format" : "Hình thức phỏng vấn"}<select value={draft.delivery_mode} onChange={(event) => setDraft((current) => ({ ...current, delivery_mode: event.target.value as Mode }))}><option value="ONSITE">{en ? "On-site / Office" : "Tại văn phòng"}</option><option value="ONLINE">Online</option></select></label><label className={styles.full}>{en ? "Email subject" : "Tiêu đề email"}<input maxLength={240} required value={draft.subject} onChange={(event) => setDraft((current) => ({ ...current, subject: event.target.value }))} placeholder={en ? "Interview invitation – {{job_title}}" : "Thư mời phỏng vấn – {{job_title}}"}/></label><label className={styles.full}>{en ? "Message" : "Nội dung thư"}<textarea maxLength={12000} rows={9} required value={draft.body_text} onChange={(event) => setDraft((current) => ({ ...current, body_text: event.target.value }))} placeholder={en ? "Dear {{candidate_name}}, ..." : "Chào {{candidate_name}}, ..."}/></label></div>
      <div className={styles.tokenBox}><strong>{en ? "Available placeholders" : "Biến có thể dùng"}</strong><div>{tokens.map((token) => <button type="button" key={token} onClick={() => setDraft((current) => ({ ...current, body_text: `${current.body_text}${current.body_text && !current.body_text.endsWith(" ") ? " " : ""}{{${token}}}` }))}>{`{{${token}}}`}</button>)}</div></div>
      <section className={styles.preview} aria-label={en ? "Message preview" : "Xem trước thư"}><h4>{en ? "Preview with sample details" : "Xem trước với thông tin ví dụ"}</h4><strong>{previewSubject || (en ? "Email subject" : "Tiêu đề email")}</strong><p>{previewBody || (en ? "Your message will appear here." : "Nội dung thư sẽ hiển thị tại đây.")}</p></section>
      <label className={styles.checkbox}><input type="checkbox" checked={draft.is_active} onChange={(event) => setDraft((current) => ({ ...current, is_active: event.target.checked }))}/>{en ? "Active and available to recruiters" : "Đang bật để recruiter sử dụng"}</label>
      <div className={styles.footer}><button type="button" className={styles.secondary} onClick={closeForm}>{en ? "Cancel" : "Hủy"}</button><button type="submit" className={styles.primary} disabled={saving}><Save size={16}/>{saving ? (en ? "Saving…" : "Đang lưu…") : (en ? "Save template" : "Lưu mẫu thư")}</button></div>
    </form>}
      {loading ? <p className={styles.empty} role="status">{en ? "Loading templates…" : "Đang tải mẫu thư…"}</p>
        : rows.length ? <table className={styles.templateTable} aria-labelledby="invitation-templates-heading">
          <thead><tr>
            <th scope="col">{en ? "Template name" : "Tên mẫu"}</th>
            <th scope="col">{en ? "Format" : "Hình thức"}</th>
            <th scope="col">{en ? "Status" : "Trạng thái"}</th>
            <th scope="col" aria-label={en ? "Actions" : "Thao tác"}/>
          </tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <td>{row.name}</td>
            <td>{row.delivery_mode === "ONLINE" ? "Online" : (en ? "On-site" : "Tại văn phòng")}</td>
            <td><span className={row.is_active ? styles.active : styles.inactive}>{row.is_active ? (en ? "Active" : "Đang dùng") : (en ? "Inactive" : "Đã tắt")}</span></td>
            <td>
              <details className={styles.templateActions} name="invitation-template-actions" onKeyDown={(event) => {
                if (event.key !== "Escape" || !event.currentTarget.open) return;
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
                event.stopPropagation();
              }}>
                <summary aria-label={en ? `Actions for ${row.name}` : `Thao tác với ${row.name}`}><Ellipsis size={18}/></summary>
                <div className={styles.templateMenu} onClick={(event) => {
                  if (event.target instanceof Element && event.target.closest("button")) event.currentTarget.closest("details")?.removeAttribute("open");
                }}>
                  <button type="button" onClick={() => void copyTemplate(row)}><Copy size={15}/>{en ? "Copy email" : "Sao chép thư"}</button>
                  <button type="button" onClick={() => startEdit(row)}><Pencil size={15}/>{en ? "Edit" : "Sửa"}</button>
                  <button type="button" className={styles.danger} onClick={() => void remove(row)}><Trash2 size={15}/>{en ? "Delete" : "Xóa"}</button>
                </div>
              </details>
            </td>
          </tr>)}</tbody>
        </table> : !formOpen && !error && <p className={styles.empty}>{en ? "No invitation templates yet." : "Chưa có mẫu thư mời."}</p>}
    </section>
  </section>;
}

function renderEmailText(value: string, values: Record<string, string>) {
  return value.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (match, key: string) => values[key] ?? match);
}
