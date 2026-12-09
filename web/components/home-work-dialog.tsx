"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, UserRound, CalendarClock, BriefcaseBusiness, Video, MapPin, Pencil, Trash2 } from "lucide-react";
import { ApiError, getClient } from "@/lib/supabase";
import {
  taskCall,
  safeMeetingUrl,
  interviewKind,
  HOME_TIME_ZONE,
  type TaskDetail,
} from "@/lib/home-data";
type TaskOwner = { user_id: string; display_name: string; role: string };
import type { InterviewFeedback, InterviewWorklistItem } from "@/lib/interviews";
import InterviewFeedbackFields from "./interview-feedback-fields";
import { FEEDBACK_SUMMARY_LIMIT } from "./feedback-summary";
import { interviewTeamRole } from "./interview-feedback-labels";
import InterviewFeedbackReviews, { type FeedbackReviewer, type SubmittedInterviewFeedback } from "./interview-feedback-reviews";
import styles from "./bosch-home-dashboard.module.css";
import feedbackStyles from "./interview-feedback.module.css";
export type DialogInterview = Pick<InterviewWorklistItem,
  "id" | "candidate_name" | "interview_type" | "starts_at" | "status" | "is_participant" | "feedback_submitted"
> & {
  job_title?: string;
  round_number?: number | null;
  location?: string | null;
  meeting_url?: string | null;
  participants: FeedbackReviewer[];
};
export type FeedbackChange = "submitted" | "updated" | "deleted";
type Props = {
  taskId?: string;
  interview?: DialogInterview;
  readOnly?: boolean;
  reportedFeedback?: SubmittedInterviewFeedback[];
  userId: string;
  roles?: string[];
  en: boolean;
  onClose: () => void;
  onChanged: (feedbackChange?: FeedbackChange) => void;
  onAccessLost: () => void;
};
export default function HomeWorkDialog({
  taskId,
  interview,
  readOnly = false,
  reportedFeedback,
  userId,
  roles = [],
  en,
  onClose,
  onChanged,
  onAccessLost,
}: Props) {
  const [detail, setDetail] = useState<TaskDetail | null>(null),
    [members, setMembers] = useState<TaskOwner[]>([]),
    [owner, setOwner] = useState("");
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(!reportedFeedback),
    [saving, setSaving] = useState(false),
    [feedback, setFeedback] = useState<SubmittedInterviewFeedback[]>([]);
  const [score, setScore] = useState(3),
    [recommendation, setRecommendation] = useState<InterviewFeedback["recommendation"]>("YES"),
    [summary, setSummary] = useState("");
  const [management, setManagement] = useState<{ mode: "edit" | "delete"; review: SubmittedInterviewFeedback }>();
  const [strengths, setStrengths] = useState("");
  const [concerns, setConcerns] = useState("");
  const [memberError, setMemberError] = useState(false);
  const pending = useRef<Record<string, unknown> | null>(null),
    active = useRef(true),
    closeButton = useRef<HTMLButtonElement>(null),
    dialog = useRef<HTMLDivElement>(null),
    managementHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (management) managementHeading.current?.focus(); }, [management]);
  useEffect(() => {
    active.current = true;
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    return () => {
      active.current = false;
      previous?.focus();
    };
  }, []);
  useEffect(() => {
    if (reportedFeedback) return;
    let mounted = true;
    setLoading(true);
    setError("");
    async function load() {
      try {
        if (taskId) {
          const r = await taskCall<TaskDetail>({
            action: "detail",
            task_id: taskId,
          });
          if (!mounted) return;
          setDetail(r);
          setOwner(r.task.owner_id);
          if (r.task) {
            try {
              const roster = await taskCall<{ owners: TaskOwner[] }>({ action: "roster", task_id: r.task.id });
              if (mounted) setMembers(roster.owners);
            } catch {
              if (mounted) setMemberError(true);
            }
          }
        } else if (interview) {
          const { data, error: e } = await getClient().functions.invoke(
            "interviews",
            { body: { action: "feedback_list", interview_id: interview.id } },
          );
          if (e) throw new ApiError("Feedback unavailable", e.context?.status);
          if (data?.error) throw new Error(data.error);
          if (mounted) setFeedback(data?.feedback || []);
        }
      } catch (e) {
        if (mounted) {
          setError(
            en
              ? "Could not load details. Close and try again."
              : "Chưa tải được chi tiết. Đóng và thử lại.",
          );
          if (e instanceof ApiError && e.status === 401) onAccessLost();
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void load();
    return () => {
      mounted = false;
    };
  }, [taskId, interview, reportedFeedback, en, onAccessLost]);
  async function mutate(body: Record<string, unknown>, task: boolean) {
    if (saving) return;
    const change = body.action === "feedback_edit" ? "updated" : body.action === "feedback_delete" ? "deleted"
      : body.action === "feedback_submit" ? "submitted" : undefined;
    const command = pending.current || {
      ...body,
      request_id: crypto.randomUUID(),
    };
    pending.current = command;
    setSaving(true);
    setError("");
    try {
      if (task) await taskCall(command);
      else {
        const { data, error: e } = await getClient().functions.invoke(
          "interviews",
          { body: command },
        );
        if (e)
          throw new ApiError("Feedback submission failed", e.context?.status);
        if (data?.error) throw new Error(data.error);
      }
      pending.current = null;
      if (active.current) {
        onChanged(change);
        onClose();
      }
    } catch (e) {
      if (active.current) {
        const rejected = (change === "updated" || change === "deleted") && e instanceof ApiError && e.status != null &&
          e.status >= 400 && e.status < 500;
        if (rejected) {
          pending.current = null;
          setManagement(undefined);
        }
        setError(rejected
          ? (en ? "This feedback could not be changed. Reopen it to load the latest version and permissions."
            : "Chưa cập nhật được feedback. Hãy mở lại để tải nội dung và quyền mới nhất.")
          : en
            ? "Could not confirm this update. Retry retains the same request."
            : "Chưa xác nhận được cập nhật. Thử lại sẽ giữ nguyên yêu cầu.",
        );
        if (e instanceof ApiError && e.status === 401) onAccessLost();
      }
    } finally {
      if (active.current) setSaving(false);
    }
  }
  function startManagement(mode: "edit" | "delete", review: SubmittedInterviewFeedback) {
    if (saving || pending.current) return;
    setError("");
    setScore(review.score);
    setRecommendation(review.recommendation);
    setSummary(review.summary ?? "");
    setStrengths(review.strengths ?? "");
    setConcerns(review.concerns ?? "");
    setManagement({ mode, review });
  }

  function saveManagement() {
    if (!management || pending.current) return;
    const { mode, review } = management;
    const fields = mode === "edit" ? { score, recommendation, summary: summary.trim(), strengths, concerns } : {};
    void mutate({
      action: mode === "edit" ? "feedback_edit" : "feedback_delete",
      interview_id: review.interview_id, feedback_id: review.id,
      expected_updated_at: review.updated_at ?? null, ...fields,
    }, false);
  }
  const canReassign =
    !!detail &&
    detail.task.status === "OPEN" &&
    (roles.includes("ADMIN") ||
      detail.task.created_by === userId ||
      roles.includes("TA_RECRUITER"));
  const reviews = reportedFeedback ?? feedback;
  const mine =
    !readOnly &&
    interview?.is_participant &&
    !interview.feedback_submitted &&
    !reviews.some((row) => row.interviewer_id === userId) &&
    interview.status === "COMPLETED";
  const showReview = interview && (readOnly || interview.status === "COMPLETED");
  const url = safeMeetingUrl(interview?.meeting_url || null);
  function trap(e: React.KeyboardEvent) {
    if (e.key === "Escape" && !saving) onClose();
    if (e.key !== "Tab") return;
    const nodes = dialog.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled),a[href],input:not([type="radio"]):not(:disabled),input[type="radio"]:checked:not(:disabled),select:not(:disabled),textarea:not(:disabled),[contenteditable="true"],[tabindex="0"]',
    );
    if (!nodes?.length) return;
    const first = nodes[0],
      last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
  const modal = (
    <div className={styles.backdrop} onPointerDown={(event) => {
      // Peter 2026-12-09: click outside closes, unless something was typed or a save is running.
      if (event.target !== event.currentTarget || saving) return;
      const typed = Array.from(dialog.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input[type=text], input:not([type]), [contenteditable='true']") || [])
        .some((field) => (field.isContentEditable ? field.textContent : field.value)?.trim());
      if (!typed) onClose();
    }}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="home-work-heading"
        className={interview ? `${styles.dialog} ${feedbackStyles.dialog} ${!mine && showReview ? feedbackStyles.readDialog : ""}` : styles.dialog}
        onKeyDown={trap}
      >
        <header className={styles.dialogHead}>
          <h2 id="home-work-heading" className={interview ? feedbackStyles.title : undefined}>
            {mine
              ? en ? "Submit interview feedback" : "Gửi feedback phỏng vấn"
              : taskId
              ? en
                ? "Assigned task"
                : "Công việc được giao"
              : showReview ? en ? "Interview feedback" : "Feedback phỏng vấn"
              : en ? "Interview details" : "Chi tiết phỏng vấn"}
          </h2>
          <button
            ref={closeButton}
            type="button"
            aria-label={en ? "Close details" : "Đóng chi tiết"}
            onClick={onClose}
            disabled={saving}
          >
            <X size={20} />
          </button>
        </header>
        {loading && (
          <p role="status">{en ? "Loading details…" : "Đang tải chi tiết…"}</p>
        )}
        {error && (
          <p role="alert" className={styles.inlineError}>
            {error}
          </p>
        )}
        {detail && (
          <>
            <h3>{detail.task.title}</h3>
            <p>
              <UserRound size={16} />{" "}
              {detail.task.owner_id === userId
                ? en
                  ? "Assigned to you"
                  : "Được giao cho bạn"
                : members.find((m) => m.user_id === detail.task.owner_id)
                    ?.display_name ||
                  (en ? "Assigned colleague" : "Đồng nghiệp được giao")}
            </p>
            <p>
              <CalendarClock size={16} />{" "}
              {detail.task.due_at
                ? new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", {
                    timeZone: HOME_TIME_ZONE,
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(detail.task.due_at))
                : en
                  ? "No due date"
                  : "Chưa có hạn xử lý"}
            </p>
            {canReassign && members.length > 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void mutate(
                    {
                      action: "reassign",
                      task_id: detail.task.id,
                      owner_id: owner,
                    },
                    true,
                  );
                }}
              >
                <label>
                  {en ? "Assign to" : "Giao cho"}
                  <select
                    value={owner}
                    disabled={saving || !!pending.current}
                    onChange={(e) => setOwner(e.target.value)}
                  >
                    {!members.some(
                      (m) => m.user_id === detail.task.owner_id,
                    ) && (
                      <option value={detail.task.owner_id}>
                        {en ? "Current owner" : "Người phụ trách hiện tại"}
                      </option>
                    )}
                    {[
                      ...new Map(members.map((m) => [m.user_id, m])).values(),
                    ].map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {m.display_name} · {m.role}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  className={styles.primaryAction}
                  disabled={saving || owner === detail.task.owner_id}
                >
                  {en ? "Reassign task" : "Giao lại công việc"}
                </button>
              </form>
            )}
            {canReassign && memberError && (
              <p>
                {en
                  ? "The colleague list is unavailable with your current access. The task assignment is unchanged."
                  : "Chưa tải được danh sách đồng nghiệp theo quyền hiện tại. Phân công chưa thay đổi."}
              </p>
            )}
            {detail.task.status === "OPEN" &&
              (detail.task.owner_id === userId || roles.includes("ADMIN")) && (
                <button
                  type="button"
                  className={styles.outlineAction}
                  disabled={saving || !!pending.current}
                  onClick={() =>
                    void mutate(
                      { action: "complete", task_id: detail.task.id },
                      true,
                    )
                  }
                >
                  {en ? "Mark task complete" : "Hoàn tất công việc"}
                </button>
              )}
          </>
        )}
        {interview && (
          <>
            <div className={feedbackStyles.interviewContext}>
              <h3 className={feedbackStyles.candidate}>{interview.candidate_name}</h3>
              <div className={feedbackStyles.interviewMeta}>
                {interview.job_title && <span><BriefcaseBusiness size={17} aria-hidden="true"/>{interview.job_title}</span>}
                <span>
                  <CalendarClock size={17} aria-hidden="true"/>
                  {interview.round_number ? `${en ? "Round" : "Vòng"} ${interview.round_number} · ` : ""}
                  {interviewKind(interview.interview_type, en)} ·{" "}
                  <time dateTime={interview.starts_at}>{new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", {
                    timeZone: HOME_TIME_ZONE,
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(interview.starts_at))} · GMT+7</time>
                </span>
              </div>
              {interview.location !== undefined && <div className={feedbackStyles.interviewMeta}>
                <span><MapPin size={17} aria-hidden="true"/>
                  {interview.location || (en ? "Location not specified" : "Chưa có địa điểm")}
                </span>
              </div>}
              {interview.participants.length > 0 && <div className={feedbackStyles.interviewTeam}>
                <strong>{en ? "Interview team" : "Nhóm phỏng vấn"}</strong>
                <ul>{interview.participants.map((person) => {
                  const role = interviewTeamRole(person.role, en);
                  return <li key={person.id}>{person.display_name}{role && ` · ${role}`}</li>;
                })}</ul>
              </div>}
            </div>
            {url && !readOnly && (
              <a
                className={styles.outlineAction}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Video size={16} />
                {en ? "Join meeting" : "Mở cuộc họp"}
              </a>
            )}
            {!loading && (!error || management) && (reviews.length > 0 || (showReview && !mine)) &&
              <InterviewFeedbackReviews reviews={reviews} participants={interview.participants} en={en}
                reviewActions={(review) => !management && interview.status === "COMPLETED" && review.can_manage &&
                  review.interviewer_id === userId && <div className={feedbackStyles.reviewActions}>
                    <button type="button" className={styles.outlineAction} onClick={() => startManagement("edit", review)}>
                      <Pencil size={16} aria-hidden="true"/>{en ? "Edit feedback" : "Sửa feedback"}
                    </button>
                    <button type="button" className={`${styles.outlineAction} ${feedbackStyles.deleteAction}`} onClick={() => startManagement("delete", review)}>
                      <Trash2 size={16} aria-hidden="true"/>{en ? "Delete feedback" : "Xóa feedback"}
                    </button>
                  </div>}/>}
            {management?.mode === "delete" && <section className={feedbackStyles.form} aria-labelledby="delete-interview-feedback">
              <h3 id="delete-interview-feedback" ref={managementHeading} tabIndex={-1}>{en ? "Delete your feedback?" : "Xóa feedback của bạn?"}</h3>
              <p>{en ? "Your feedback will be removed from this interview round." : "Feedback của bạn sẽ được gỡ khỏi vòng phỏng vấn này."}</p>
              <div className={feedbackStyles.footer}>
                <button type="button" className={styles.outlineAction} disabled={saving || !!pending.current} onClick={() => setManagement(undefined)}>{en ? "Cancel" : "Hủy"}</button>
                <button type="button" className={`${styles.outlineAction} ${feedbackStyles.deleteAction}`} disabled={saving || !!pending.current}
                  onClick={saveManagement}>{en ? "Confirm delete" : "Xác nhận xóa"}</button>
              </div>
            </section>}
            {(mine || management?.mode === "edit") && (
              <form
                className={feedbackStyles.form}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (summary.length > FEEDBACK_SUMMARY_LIMIT || loading || pending.current) return;
                  if (management) { saveManagement(); return; }
                  void mutate(
                    {
                      action: "feedback_submit",
                      interview_id: interview.id,
                      score,
                      recommendation,
                      summary: summary.trim(),
                    },
                    false,
                  );
                }}
              >
                {management && <h3 ref={managementHeading} tabIndex={-1}>{en ? "Edit your feedback" : "Sửa feedback của bạn"}</h3>}
                <InterviewFeedbackFields en={en} score={score} recommendation={recommendation}
                  summaryLength={summary.length} onSummary={setSummary} onScore={setScore} onRecommendation={setRecommendation}
                  disabled={saving || !!pending.current} initialSummary={management?.review.summary ?? undefined}/>
                {management?.review.strengths != null && <label className={feedbackStyles.legacyField}>
                  {en ? "Strengths" : "Điểm mạnh"}<textarea rows={3} maxLength={4000} value={strengths}
                    disabled={saving || !!pending.current} onChange={(event) => setStrengths(event.target.value)}/>
                </label>}
                {management?.review.concerns != null && <label className={feedbackStyles.legacyField}>
                  {en ? "Concerns" : "Điểm cần cân nhắc"}<textarea rows={3} maxLength={4000} value={concerns}
                    disabled={saving || !!pending.current} onChange={(event) => setConcerns(event.target.value)}/>
                </label>}
                <div className={feedbackStyles.footer}>
                  <button type="button" className={styles.outlineAction} disabled={saving || (!!management && !!pending.current)}
                    onClick={() => management ? setManagement(undefined) : onClose()}>
                    {en ? "Cancel" : "Hủy"}
                  </button>
                  <button className={styles.primaryAction}
                    disabled={saving || loading || !!pending.current || summary.length > FEEDBACK_SUMMARY_LIMIT} type="submit">
                    {management ? (en ? "Save changes" : "Lưu thay đổi") : (en ? "Submit feedback" : "Gửi feedback")}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
        {pending.current && !saving && (
          <button
            type="button"
            className={styles.outlineAction}
            onClick={() => void mutate(pending.current!, !!taskId)}
          >
            {en ? "Retry update" : "Thử lại cập nhật"}
          </button>
        )}
      </div>
    </div>
  );
  return interview && typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
