"use client";

import { useEffect, useState } from "react";
import { listInterviewFeedback, listInterviewWorklist, type InterviewFeedback, type InterviewWorklistItem } from "@/lib/interviews";
import { collectPages, HOME_TIME_ZONE, interviewKind } from "@/lib/home-data";
import { getCopy, roleLabel } from "@/lib/i18n";
import { ApiError } from "@/lib/supabase";
import styles from "./bosch-v2-pipeline.module.css";

type Round = InterviewWorklistItem;
const statuses = ["SCHEDULED", "COMPLETED"] as const;

export function useCandidateInterviewRounds({ applicationId, jobId, includeHistory, revision, onSessionLost }: {
  applicationId: string;
  jobId: string;
  includeHistory: boolean;
  revision: number;
  onSessionLost: () => void;
}) {
  const [rounds, setRounds] = useState<Round[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [feedback, setFeedback] = useState<Record<string, InterviewFeedback[]>>({});
  const [feedbackErrors, setFeedbackErrors] = useState<Record<string, "denied" | "error">>({});
  const latest = rounds?.find((round) => round.status === "COMPLETED");

  useEffect(() => {
    let active = true;
    setFailed(false);
    setRounds(null);
    setFeedback({});
    setFeedbackErrors({});
    if (!applicationId) return;
    void Promise.all(statuses.map((status) =>
      collectPages((limit, offset) => listInterviewWorklist(status, limit, offset, applicationId), () => active),
    )).then((groups) => {
      if (!active) return;
      const scoped = groups.flat().filter((row) => row.application_id === applicationId && row.job_id === jobId);
      const chronology = [...new Map(scoped.map((row) => [row.id, row])).values()]
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id.localeCompare(b.id));
      setRounds(chronology.map((row, index) => ({
        ...row,
        // Job managers see the whole application. Partial worklists need the backend round number.
        round_number: row.round_number ?? (row.can_decide ? index + 1 : null),
      })).reverse());
    }).catch((error: unknown) => {
      if (!active) return;
      setFailed(true);
      if (error instanceof ApiError && error.status === 401) onSessionLost();
    });
    return () => { active = false; };
  }, [applicationId, jobId, revision, onSessionLost]);

  useEffect(() => {
    if (!rounds) return;
    let active = true;
    const visible = includeHistory ? rounds : latest ? [latest] : [];
    const pending = visible.filter((round) => round.status === "COMPLETED" && (round.feedback_count > 0 || round.feedback_submitted));
    for (const round of pending) {
      void listInterviewFeedback(round.id).then((reviews) => {
        if (!active) return;
        setFeedback((current) => ({ ...current, [round.id]: reviews.filter((review) => review.interview_id === round.id) }));
        setFeedbackErrors(({ [round.id]: ignored, ...current }) => current);
      }).catch((error: unknown) => {
        if (!active) return;
        const status = error instanceof ApiError ? error.status : undefined;
        setFeedback(({ [round.id]: ignored, ...current }) => current);
        setFeedbackErrors((current) => ({ ...current, [round.id]: status === 403 || status === 404 ? "denied" : "error" }));
        if (status === 401) onSessionLost();
      });
    }
    return () => { active = false; };
  }, [includeHistory, latest, rounds, onSessionLost]);

  const inScope = !rounds?.length || (rounds[0].application_id === applicationId && rounds[0].job_id === jobId);
  return { rounds: inScope ? rounds : null, latest: inScope ? latest : undefined, failed,
    feedback: inScope ? feedback : {}, feedbackErrors: inScope ? feedbackErrors : {} };
}

export function canWriteRoundFeedback(round: Round, viewerId?: string, reviews: InterviewFeedback[] = []) {
  return round.status === "COMPLETED" && !!viewerId && round.is_participant && !round.feedback_submitted
    && !reviews.some(({ interviewer_id }) => interviewer_id === viewerId);
}

export function interviewRoundLabels(round: Round, en: boolean) {
  const completed = round.status === "COMPLETED";
  const prefix = round.round_number ? `${en ? "Round" : "Vòng"} ${round.round_number} · ` : "";
  const starts = new Date(round.starts_at);
  return {
    title: prefix + interviewKind(round.interview_type, en),
    date: Number.isFinite(starts.getTime()) ? new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", {
      dateStyle: "medium", timeStyle: completed ? undefined : "short", timeZone: HOME_TIME_ZONE,
    }).format(starts) : "—",
    status: completed ? (en ? "Completed" : "Đã hoàn tất") : (en ? "Scheduled" : "Đã lên lịch"),
  };
}

export function CandidateFeedbackRound({ round, reviews = [], viewerId, en, onOpen, featured = false }: {
  round: Round;
  reviews?: InterviewFeedback[];
  viewerId?: string;
  en: boolean;
  onOpen: (round: Round, readOnly: boolean) => void;
  featured?: boolean;
}) {
  const completed = round.status === "COMPLETED";
  const hasFeedback = round.feedback_count > 0 || reviews.length > 0 || round.feedback_submitted;
  const canWrite = canWriteRoundFeedback(round, viewerId, reviews);
  const { title, date, status } = interviewRoundLabels(round, en);
  const reviewers = reviews.flatMap((review) => {
    const person = round.participants.find(({ id }) => id === review.interviewer_id);
    const name = review.interviewer_name || person?.display_name;
    return name ? [{ name, role: person?.role }] : [];
  });
  const authors = reviewers.map(({ name }) => name).join(", ");
  const singleRole = featured && reviewers.length === 1 ? reviewers[0].role : undefined;
  const authorLabel = en ? (featured ? "By" : "Submitted by") : "Người gửi";
  const authorLine = authors
    ? `${authorLabel} ${authors}${singleRole ? ` · ${roleLabel(singleRole, getCopy(en ? "en" : "vi"))}` : ""}`
    : "";
  const awaitingLine = featured && completed && !hasFeedback
    ? (en ? "No feedback submitted yet." : "Chưa có ai gửi feedback.")
    : "";
  return <article className={`${styles.feedbackRow} ${featured ? styles.feedbackFeature : styles.feedbackRound}`}>
    <div className={styles.feedbackRoundInfo}>
      <strong>{title}</strong>
      <div className={styles.feedbackMetadata}>
        <span><time dateTime={round.starts_at}>{date}</time> · {status}</span>
        {completed && (featured || !hasFeedback) && <span className={styles.feedbackStatus} data-submitted={hasFeedback}>{hasFeedback
          ? (en ? "Feedback submitted" : "Đã có feedback") : (en ? "Awaiting feedback" : "Chờ feedback")}</span>}
      </div>
      {(authorLine || awaitingLine) && <span className={styles.feedbackByline} title={authorLine || undefined}>
        {authorLine || awaitingLine}
      </span>}
    </div>
    {completed && (hasFeedback || canWrite) && <div className={styles.feedbackActions}>
      {hasFeedback && <button type="button" className={`${styles.actionSecondary} ${styles.feedbackViewButton}`} onClick={() => onOpen(round, true)}>
        {en ? "View feedback" : "Xem feedback"}
      </button>}
      {canWrite && <button type="button" className={hasFeedback ? styles.feedbackLink : styles.actionPrimary} onClick={() => onOpen(round, false)}>
        {hasFeedback ? (en ? "Add my feedback" : "Thêm feedback của tôi") : (en ? "Write feedback" : "Viết feedback")}
      </button>}
    </div>}
  </article>;
}
