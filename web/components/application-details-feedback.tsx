"use client";

import { useState } from "react";
import { CircleCheck, Clock3 } from "lucide-react";
import type { InterviewWorklistItem } from "@/lib/interviews";
import { canWriteRoundFeedback, interviewRoundLabels, type useCandidateInterviewRounds } from "./candidate-interview-progress";
import InterviewFeedbackReviews from "./interview-feedback-reviews";
import styles from "./application-details.module.css";
import pipeline from "./bosch-v2-pipeline.module.css";

export default function ApplicationDetailsFeedback({ data, viewerId, en, onWrite, onManage, onRetry }: {
  data: ReturnType<typeof useCandidateInterviewRounds>;
  viewerId?: string;
  en: boolean;
  onWrite: (round: InterviewWorklistItem) => void;
  onManage: (round: InterviewWorklistItem) => void;
  onRetry: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const { rounds, latest, failed, feedback, feedbackErrors } = data;
  const retry = <button type="button" className={pipeline.retry} onClick={onRetry}>{en ? "Try again" : "Thử lại"}</button>;
  const selected = rounds?.find(({ id }) => id === selectedId) ?? latest ?? rounds?.[0];
  if (failed) return <p role="alert">{en ? "Could not load interview rounds." : "Chưa tải được các vòng phỏng vấn."} {retry}</p>;
  if (!rounds) return <p role="status">{en ? "Loading interview rounds…" : "Đang tải các vòng phỏng vấn…"}</p>;
  if (!selected) return <p>{en ? "No interviews scheduled or completed yet." : "Chưa có buổi phỏng vấn được lên lịch hoặc hoàn tất."}</p>;

  const { title, date, status } = interviewRoundLabels(selected, en);
  const reviews = feedback[selected.id];
  const completed = selected.status === "COMPLETED";
  const hasFeedback = selected.feedback_count > 0 || selected.feedback_submitted;
  const feedbackError = feedbackErrors[selected.id];
  const canWrite = (!hasFeedback || !!reviews) && !feedbackError && canWriteRoundFeedback(selected, viewerId, reviews);

  return <div className={styles.feedbackLayout}>
    <section aria-label={en ? "Interview rounds" : "Các vòng phỏng vấn"}>
      <h2>{en ? "Interview rounds" : "Các vòng phỏng vấn"}</h2>
      <ul className={styles.roundList}>
        {rounds.map((round) => {
          const labels = interviewRoundLabels(round, en);
          const StatusIcon = round.status === "COMPLETED" ? CircleCheck : Clock3;
          return <li key={round.id}><button type="button" aria-pressed={round.id === selected.id}
            onClick={() => setSelectedId(round.id)}>
            <strong>{labels.title}</strong>
            <time dateTime={round.starts_at}>{labels.date}</time>
            <span className={styles.roundStatus} data-completed={round.status === "COMPLETED"}><StatusIcon size={16} aria-hidden="true"/>{labels.status}</span>
          </button></li>;
        })}
      </ul>
    </section>
    <section className={styles.roundDetail} aria-label={title}>
      <header className={styles.sectionHeading}>
        <div><h2>{title}</h2><p><time dateTime={selected.starts_at}>{date}</time> · {status}</p></div>
        {canWrite && <button type="button" className={pipeline.actionSecondary} onClick={() => onWrite(selected)}>
          {reviews?.length ? (en ? "Add my feedback" : "Thêm feedback của tôi") : (en ? "Write feedback" : "Viết feedback")}
        </button>}
      </header>
      {!completed ? <p>{en ? "Feedback is available after the interview is completed." : "Có thể xem feedback sau khi buổi phỏng vấn hoàn tất."}</p>
        : feedbackError === "denied" ? <p role="alert">{en ? "You don’t have access to feedback for this round." : "Bạn không có quyền xem feedback của vòng này."}</p>
        : feedbackError ? <p role="alert">{en ? "Could not load feedback for this round." : "Chưa tải được feedback của vòng này."} {retry}</p>
        : hasFeedback && !reviews ? <p role="status">{en ? "Loading feedback…" : "Đang tải feedback…"}</p>
        : hasFeedback && !reviews?.length ? <p>{en ? "No feedback is available to view for this round." : "Chưa có feedback nào có thể xem ở vòng này."}</p>
        : <InterviewFeedbackReviews reviews={reviews ?? []} participants={selected.participants} en={en} inline
          reviewActions={(review) => review.can_manage && review.interviewer_id === viewerId &&
            <button type="button" className={pipeline.actionSecondary} onClick={() => onManage(selected)}>
              {en ? "Manage my feedback" : "Quản lý feedback của tôi"}
            </button>}/>}
    </section>
  </div>;
}
