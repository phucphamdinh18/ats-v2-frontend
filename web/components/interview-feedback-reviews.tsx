import { Star } from "lucide-react";
import type { ReactNode } from "react";
import type { InterviewFeedback } from "@/lib/interviews";
import FeedbackSummary from "./feedback-summary";
import { feedbackRatings, feedbackRecommendations, interviewTeamRole } from "./interview-feedback-labels";
import styles from "./interview-feedback.module.css";

export type FeedbackReviewer = { id: string; display_name: string; role?: string };
export type SubmittedInterviewFeedback = InterviewFeedback & { interviewer_name?: string };

export default function InterviewFeedbackReviews({ reviews, participants, en, inline = false, reviewActions }: {
  reviews: SubmittedInterviewFeedback[];
  participants: FeedbackReviewer[];
  en: boolean;
  inline?: boolean;
  reviewActions?: (review: SubmittedInterviewFeedback) => ReactNode;
}) {
  return <section className={`${styles.reviews}${inline ? ` ${styles.inlineReviews}` : ""}`} aria-label={en ? "Submitted feedback" : "Feedback đã gửi"}>
    {!inline && <h3>{en ? "Submitted feedback" : "Feedback đã gửi"}</h3>}
    {!reviews.length && <p className={styles.noReviews}>
      {en ? "No feedback has been submitted for this interview." : "Chưa có feedback cho buổi phỏng vấn này."}
    </p>}
    {reviews.map((review) => {
      const reviewer = participants.find(({ id }) => id === review.interviewer_id);
      const name = review.interviewer_name?.trim() || reviewer?.display_name?.trim() || (en ? "Team member" : "Thành viên");
      const role = interviewTeamRole(reviewer?.role, en);
      const initials = name.split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase();
      const recommendation = feedbackRecommendations[review.recommendation]?.[en ? "en" : "vi"] ?? "—";
      return <article className={styles.reviewCard} key={review.id || review.interviewer_id}>
        <div className={styles.reviewHeader}>
          <div className={styles.reviewer}>
            <span className={styles.reviewerInitials} aria-hidden="true">{initials}</span>
            <div><h4>{name}</h4>{role && <span>{role}</span>}</div>
          </div>
          <dl className={styles.reviewRatings}>
            <div>
              <dt>{en ? "Score" : "Điểm"}</dt>
              <dd className={styles.readRating}>
                <span className={styles.stars} aria-hidden="true">
                  {feedbackRatings.map((rating) => <Star key={rating} className={styles.star}
                    data-filled={rating <= review.score} size={21} strokeWidth={1.5}/>)}
                </span>
                <span className={styles.scoreValue}>{review.score}/5</span>
              </dd>
            </div>
            <div>
              <dt>{en ? "Recommendation" : "Đề xuất"}</dt>
              <dd><span className={styles.reviewBadge} data-recommendation={review.recommendation}>{recommendation}</span></dd>
            </div>
          </dl>
        </div>
        <div className={styles.reviewBody}>
          <div>
            <h5>{en ? "Summary" : "Nhận xét"}</h5>
            {review.summary ? <FeedbackSummary value={review.summary}/> : <span className={styles.noReviews}>
              {en ? "No summary provided." : "Chưa có nhận xét."}
            </span>}
          </div>
          {review.strengths && <div><h5>{en ? "Strengths" : "Điểm mạnh"}</h5><div className={styles.plainSummary}>{review.strengths}</div></div>}
          {review.concerns && <div><h5>{en ? "Concerns" : "Điểm cần cân nhắc"}</h5><div className={styles.plainSummary}>{review.concerns}</div></div>}
        </div>
        {reviewActions?.(review)}
      </article>;
    })}
  </section>;
}
