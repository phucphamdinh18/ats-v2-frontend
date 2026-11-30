import type { InterviewFeedback } from "@/lib/interviews";

export const feedbackRatings = [1, 2, 3, 4, 5];

export const feedbackRecommendations = {
  STRONG_YES: { en: "Strong yes", vi: "Rất phù hợp" },
  YES: { en: "Yes", vi: "Phù hợp" },
  NO: { en: "No", vi: "Không phù hợp" },
  STRONG_NO: { en: "Strong no", vi: "Rất không phù hợp" },
} satisfies Record<InterviewFeedback["recommendation"], Record<"en" | "vi", string>>;

export function interviewTeamRole(role: string | undefined, en: boolean) {
  if (role === "INTERVIEWER") return en ? "Interviewer" : "Người phỏng vấn";
  if (role === "COORDINATOR") return en ? "Coordinator" : "Điều phối viên";
  return role;
}
