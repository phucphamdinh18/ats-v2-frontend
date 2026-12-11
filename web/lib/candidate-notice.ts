import { getClient } from "./supabase";

/**
 * "Position filled" notice (Peter 2026-12-11): candidates closed with reason POSITION_FILLED keep that status,
 * but the TA must send them a polite "position filled, we keep your profile" email (NOT a rejection email)
 * and mark it sent. Home reminds the TA when it is still not sent NOTICE_DAYS after closing.
 * Needs TEST SQL candidate_notice_20261211.sql.
 */
export const NOTICE_DAYS = 7;
export type CandidateNotice = {
  application_id: string; job_id: string; job_title: string; candidate_name: string; candidate_email: string | null;
  closed_at: string; sent_at: string | null; sent_by_name: string | null;
};
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const listCandidateNotices = (jobId: string | null, pendingOnly = true) =>
  rpc<CandidateNotice[]>("ats_candidate_notices", { p_job_id: jobId, p_pending_only: pendingOnly });
export const markCandidateNotice = (applicationId: string, sent: boolean) =>
  rpc<{ application_id: string; sent: boolean }>("ats_mark_candidate_notice", { p_application_id: applicationId, p_sent: sent });

/** Send by: closing date + 7 days. */
export const noticeDue = (closedAt: string) => new Date(Date.parse(closedAt) + NOTICE_DAYS * 86_400_000).toISOString();

const COMPANY = "Bosch Global Software Technologies Vietnam";
/** Email text for the TA to send. One candidate: personal greeting; several: generic greeting (sent as BCC). */
export function noticeEmail(lang: "vi" | "en", jobTitle: string, candidateName?: string) {
  if (lang === "en") return {
    subject: `Update on your application – ${jobTitle}`,
    body: [
      `Dear ${candidateName || "Candidate"},`,
      "",
      `Thank you for your interest in the ${jobTitle} position at ${COMPANY} and for the time you spent in our recruitment process.`,
      "",
      "We would like to let you know that this position has now been filled. This is about the number of openings, not an assessment of your profile.",
      "",
      "With your permission, we would like to keep your profile and contact you when a suitable opportunity comes up. If you prefer that we do not keep it, simply reply to this email.",
      "",
      "We wish you every success and hope to have the chance to work together in the future.",
      "",
      "Best regards,",
      `Talent Acquisition – ${COMPANY}`,
    ].join("\n"),
  };
  return {
    subject: `Cập nhật kết quả ứng tuyển vị trí ${jobTitle}`,
    body: [
      `Chào ${candidateName || "bạn"},`,
      "",
      `Cảm ơn bạn đã quan tâm và dành thời gian tham gia quy trình tuyển dụng cho vị trí ${jobTitle} tại ${COMPANY}.`,
      "",
      "Chúng tôi xin thông báo vị trí này hiện đã tuyển đủ người. Đây là quyết định về số lượng tuyển dụng, không phải đánh giá về năng lực của bạn.",
      "",
      "Chúng tôi xin phép được lưu hồ sơ của bạn và sẽ liên hệ lại khi có cơ hội phù hợp. Nếu bạn không muốn chúng tôi lưu hồ sơ, bạn chỉ cần trả lời email này.",
      "",
      "Chúc bạn nhiều thành công và hy vọng sớm có dịp hợp tác cùng bạn.",
      "",
      "Trân trọng,",
      `Talent Acquisition – ${COMPANY}`,
    ].join("\n"),
  };
}

/** Opens the user's own mail app (Outlook / Gmail) with the email ready. Several candidates go in BCC. */
export function noticeMailto(lang: "vi" | "en", jobTitle: string, notices: Pick<CandidateNotice, "candidate_name" | "candidate_email">[]) {
  const withEmail = notices.filter((n) => n.candidate_email);
  const one = withEmail.length === 1 ? withEmail[0] : null;
  const { subject, body } = noticeEmail(lang, jobTitle, one?.candidate_name);
  const enc = encodeURIComponent;
  const emails = withEmail.map((n) => n.candidate_email!.trim()).join(",");
  const to = one ? enc(one.candidate_email!.trim()) : "";
  const bcc = one ? "" : `bcc=${enc(emails)}&`;
  return `mailto:${to}?${bcc}subject=${enc(subject)}&body=${enc(body)}`;
}
