"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ChevronRight,
  CircleAlert,
  ThumbsUp,
  Users,
} from "lucide-react";
import FeedbackSummary, { feedbackSummaryExcerpt } from "./feedback-summary";
import { useLanguage } from "./language";
import {
  listInterviewFeedback,
  listInterviewWorklist,
  type InterviewFeedback,
  type InterviewWorklistItem,
} from "@/lib/interviews";
import type { TeamDecision, WorkflowOffer } from "@/lib/offer-approval";
import styles from "./offer-approval-workspace.module.css";

type FeedbackSource = {
  round: InterviewWorklistItem;
  feedback: InterviewFeedback;
};
type Assessment = {
  applicationId: string;
  jobId: string;
  sources: FeedbackSource[] | null;
  incomplete?: boolean;
};
const pageSize = 25;

export function useOfferAssessment(
  offer: WorkflowOffer | null,
  enabled: boolean,
) {
  const jobId = offer?.job_id;
  const applicationId = offer?.application_id;
  const [assessment, setAssessment] = useState<Assessment | null>(null);

  useEffect(() => {
    setAssessment(null);
    if (!enabled || !applicationId || !jobId) return;
    let current = true;
    async function readAssessment(id: string, job: string) {
      const rounds = [];
      for (let offset = 0; current; offset += pageSize) {
        const page = await listInterviewWorklist(
          "COMPLETED",
          pageSize,
          offset,
          id,
        );
        rounds.push(
          ...page.filter(
            (round) =>
              round.job_id === job &&
              round.application_id === id &&
              round.status === "COMPLETED",
          ),
        );
        if (page.length < pageSize) break;
      }
      const sources: FeedbackSource[] = [];
      let incomplete = false;
      for (const round of rounds) {
        if (!current) return;
        try {
          const submitted = await listInterviewFeedback(round.id);
          sources.push(
            ...submitted
              .filter(
                (feedback) =>
                  feedback.interview_id === round.id && !!feedback.submitted_at,
              )
              .map((feedback) => ({ round, feedback })),
          );
        } catch {
          incomplete = true;
        }
      }
      if (current)
        setAssessment({ applicationId: id, jobId: job, sources, incomplete });
    }
    void readAssessment(applicationId, jobId).catch(() => {
      if (current) setAssessment({ applicationId, jobId, sources: null });
    });
    return () => {
      current = false;
    };
  }, [applicationId, jobId, enabled]);

  if (
    !enabled ||
    assessment?.applicationId !== applicationId ||
    assessment?.jobId !== jobId
  )
    return undefined;
  return assessment;
}

const recommendsProceed = (f: InterviewFeedback) =>
  ["YES", "STRONG_YES"].includes(f.recommendation);
const recommendsAgainst = (f: InterviewFeedback) =>
  ["NO", "STRONG_NO"].includes(f.recommendation);

export function teamDecisionLabel(
  decision: TeamDecision | undefined,
  en: boolean,
) {
  const labels = en
    ? { PROCEED: "Proceed to offer", HOLD: "Hold", DECLINE: "Do not proceed" }
    : {
        PROCEED: "Tiếp tục làm offer",
        HOLD: "Tạm giữ",
        DECLINE: "Không tiếp tục",
      };
  return decision ? labels[decision] : en ? "Not confirmed" : "Chưa xác nhận";
}

export function OfferAssessment({
  assessment,
  onReview,
  disabled,
  decision,
}: {
  assessment: Assessment | null | undefined;
  onReview?: () => void;
  disabled?: boolean;
  decision?: TeamDecision;
}) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const sources = assessment?.sources;
  const tr = (vi: string, english: string) => (en ? english : vi);
  const reviewersProceed = new Set(
    sources
      ?.filter(({ feedback }) => recommendsProceed(feedback))
      .map(({ feedback }) => feedback.interviewer_id),
  ).size;
  const concerns = sources?.filter(
    ({ feedback }) =>
      !!feedback.concerns?.trim() || recommendsAgainst(feedback),
  ).length;
  const mixed =
    reviewersProceed > 0 &&
    sources?.some(({ feedback }) => recommendsAgainst(feedback));
  const roles: Record<string, string> = {
    HIRING_MANAGER: "Hiring Manager",
    INTERVIEWER: "Interviewer",
    COORDINATOR: tr("Điều phối viên", "Coordinator"),
  };
  const recommendations = {
    STRONG_YES: tr("Rất đồng ý", "Strong yes"),
    YES: tr("Đồng ý", "Yes"),
    NO: tr("Không đồng ý", "No"),
    STRONG_NO: tr("Hoàn toàn không đồng ý", "Strong no"),
  };
  return (
    <section
      className={onReview ? styles.assessmentSummary : styles.assessmentDetail}
    >
      <div className={styles.sectionTitle}>
        <h3>{tr("Đánh giá của hiring team", "Hiring team assessment")}</h3>
        {onReview && (
          <button
            type="button"
            className={styles.link}
            disabled={disabled}
            onClick={onReview}
          >
            {tr("Xem đánh giá", "View assessment")}
          </button>
        )}
      </div>
      {sources ? (
        <>
          <dl className={styles.metrics}>
            {[
              {
                Icon: Users,
                label: tr("Feedback đã gửi", "Feedback submitted"),
                value: sources.length,
                tone: "feedback",
              },
              {
                Icon: ThumbsUp,
                label: tr(
                  "Người đề xuất tiếp tục",
                  "Reviewers recommend proceeding",
                ),
                value: reviewersProceed,
                tone: "proceed",
              },
              {
                Icon: CircleAlert,
                label: tr("Feedback có quan ngại", "Concerns raised"),
                value: concerns,
                tone: "concerns",
              },
            ].map(({ Icon, label, value, tone }) => (
              <div key={tone} className={styles.metric} data-tone={tone}>
                <dt>{label}</dt>
                <dd>
                  <Icon aria-hidden="true" size={18} />
                  {value}
                </dd>
              </div>
            ))}
            {onReview && (
              <div className={styles.decisionCard} data-decision={decision}>
                <dt>{tr("Quyết định cuối", "Final decision")}</dt>
                <dd>{teamDecisionLabel(decision, en)}</dd>
              </div>
            )}
          </dl>
          {assessment?.incomplete && (
            <p className={styles.warning} role="status">
              {tr(
                "Chưa tải đủ feedback của tất cả các vòng. Số liệu chỉ tính feedback đã tải.",
                "Some interview rounds could not be loaded. Counts include loaded feedback only.",
              )}
            </p>
          )}
          {!onReview && mixed && (
            <p className={styles.warning}>
              {tr(
                "Có cả đề xuất tiếp tục và đề xuất dừng.",
                "Reviewers have recommended both proceeding and stopping.",
              )}
            </p>
          )}
          {!onReview &&
            (sources.length ? (
              <ul className={styles.feedbackList}>
                {sources.map(({ round, feedback }) => {
                  const participant = round.participants.find(
                    (p) => p.id === feedback.interviewer_id,
                  );
                  const role = participant?.role;
                  const roundName = round.round_number
                    ? tr("Vòng", "Round") + " " + round.round_number
                    : tr("Phỏng vấn", "Interview");
                  const date = new Date(round.starts_at).toLocaleDateString(
                    en ? "en-GB" : "vi-VN",
                    { timeZone: "Asia/Ho_Chi_Minh" },
                  );
                  const label =
                    recommendations[feedback.recommendation] ??
                    feedback.recommendation;
                  return (
                    <li key={feedback.id} className={styles.feedbackItem}>
                      <details>
                        <summary className={styles.feedbackRow}>
                          <span className={styles.feedbackAuthor}>
                            <strong>
                              {feedback.interviewer_name ||
                                participant?.display_name ||
                                tr("Thành viên", "Team member")}
                            </strong>
                            <span className={styles.small}>
                              {[role && (roles[role] || role), roundName, date]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                            <span className={styles.rating}>
                              <span aria-hidden="true">
                                {"★".repeat(
                                  Math.min(5, Math.max(0, feedback.score)),
                                )}
                                {"☆".repeat(
                                  5 - Math.min(5, Math.max(0, feedback.score)),
                                )}
                              </span>
                              <strong>{feedback.score}/5</strong>
                            </span>
                          </span>
                          <span
                            className={styles.badge}
                            data-status={
                              recommendsProceed(feedback)
                                ? "APPROVED"
                                : recommendsAgainst(feedback)
                                  ? "REJECTED"
                                  : "PENDING"
                            }
                          >
                            {label}
                          </span>
                          <span className={styles.feedbackExcerpt}>
                            {feedback.summary
                              ? feedbackSummaryExcerpt(feedback.summary) ||
                                tr(
                                  "Xem nội dung đã định dạng",
                                  "View formatted summary",
                                )
                              : tr("Chưa có tóm tắt.", "No summary provided.")}
                          </span>
                          <span className={styles.feedbackLink}>
                            {tr("Xem đầy đủ feedback", "View feedback")}
                            <ChevronRight size={15} aria-hidden="true" />
                          </span>
                        </summary>
                        {feedback.summary && (
                          <div className={styles.fullFeedback}>
                            <strong>{tr("Tóm tắt", "Summary")}</strong>
                            <FeedbackSummary value={feedback.summary} />
                          </div>
                        )}
                        <dl className={styles.factRows}>
                          <div>
                            <dt>{tr("Điểm mạnh", "Strengths")}</dt>
                            <dd>{feedback.strengths || "—"}</dd>
                          </div>
                          <div>
                            <dt>{tr("Quan ngại", "Concerns")}</dt>
                            <dd>{feedback.concerns || "—"}</dd>
                          </div>
                        </dl>
                      </details>
                    </li>
                  );
                })}
              </ul>
            ) : (
              !assessment?.incomplete && (
                <p className={styles.small}>
                  {tr("Chưa có feedback đã gửi.", "No submitted feedback.")}
                </p>
              )
            ))}
        </>
      ) : (
        <p
          role={sources === undefined ? "status" : undefined}
          className={styles.small}
        >
          {sources === undefined
            ? tr("Đang tải feedback đã gửi…", "Loading submitted feedback…")
            : tr(
                "Không tải được feedback theo quyền truy cập hiện tại.",
                "Feedback is unavailable with the current access.",
              )}
        </p>
      )}
      {onReview && !sources && (
        <dl className={styles.decisionFallback}>
          <div className={styles.decisionCard} data-decision={decision}>
            <dt>{tr("Quyết định cuối", "Final decision")}</dt>
            <dd>{teamDecisionLabel(decision, en)}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

export function ProposalProgress({
  offer,
  includeResponse,
}: {
  offer?: WorkflowOffer;
  includeResponse?: boolean;
}) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const labels = en
    ? [
        "Draft",
        "Pending approval",
        "Approved",
        "Offer sent",
        "Candidate response",
      ]
    : ["Nháp", "Chờ duyệt", "Đã duyệt", "Đã gửi thư", "Phản hồi ứng viên"];
  const stage = offer?.status ?? "";
  const responded = ["ACCEPTED", "DECLINED"].includes(stage);
  const sent =
    stage !== "PENDING" &&
    stage !== "DRAFT" &&
    (stage === "SENT" || responded || !!offer?.sent_at);
  const milestone =
    responded && includeResponse
      ? 4
      : sent
        ? 3
        : stage === "APPROVED"
          ? 2
          : stage === "PENDING"
            ? 1
            : stage === "DRAFT"
              ? 0
              : -1;
  const completed =
    milestone >= 0
      ? milestone
      : stage === "REJECTED"
        ? 1
        : offer?.approver_id
          ? 1
          : 0;
  return (
    <ol
      className={styles.stepper}
      aria-label={en ? "Proposal progress" : "Tiến trình đề xuất"}
      data-response={!!includeResponse}
      data-status={stage}
    >
      {labels.slice(0, includeResponse ? 5 : 4).map((label, i) => (
        <li
          key={label}
          aria-current={i === milestone ? "step" : undefined}
          data-done={i < completed}
        >
          <span className={styles.stepIcon} aria-hidden="true">
            {i < completed ? <Check size={13} /> : i + 1}
          </span>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  );
}
