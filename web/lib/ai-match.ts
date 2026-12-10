import { ApiError, getClient } from "./supabase";

/** v2 assessment (saved before 2026-12-10). */
export type AiMatchDetails = {
  version: number;
  categories: { key: string; label: string; weight: number; score: number; note: string }[];
  requirements: { requirement: string; priority: "MUST" | "NICE"; status: "MET" | "PARTIAL" | "MISSING" | "UNCLEAR"; evidence: string }[];
  relevant_years: number | null;
  recommendation: "INTERVIEW" | "CONSIDER" | "NOT_RECOMMENDED";
  recommendation_reason: string;
  interview_questions: string[];
  verify: string[];
  must_missing: number;
  capped: boolean;
};
/** v3 assessment: Senior Technical Recruiter rubric (Peter 2026-12-10). */
export type AiMatchDetailsV3 = {
  version: 3;
  /** Language the AI wrote the result in. Missing on results saved before 2026-12-10 15:30. */
  lang?: "vi" | "en";
  /** Saved translations into the other UI language (Peter 2026-12-10). */
  translations?: Partial<Record<"vi" | "en", { summary: string; strengths: string[]; gaps: string[]; details: AiMatchDetailsV3 }>>;
  level: "STRONG" | "GOOD" | "POTENTIAL" | "PARTIAL" | "LOW";
  overview: { current_company: string; current_title: string; total_years: number | null; relevant_years: number | null; technical_domain: string; recommended_position: string; primary_role?: string; seniority?: string; location?: string };
  categories: { key: string; label: string; weight: number; max: number; points: number; score: number; note: string }[];
  requirements: { requirement: string; priority: "MUST" | "NICE"; status: "EXCEED" | "MATCH" | "PARTIAL" | "CLARIFY" | "GAP"; candidate: string; evidence: string }[];
  must_unproven: string[];
  strengths: { point: string; why: string }[];
  gaps: { type: "TECHNICAL" | "SENIORITY" | "DOMAIN" | "MISSING_EVIDENCE"; point: string }[];
  alternatives: { position: string; score: number | null; reason: string }[];
  screening_questions: { question: string; purpose: string }[];
  ta_recommendation: "STRONG_HM_REVIEW" | "FURTHER_SCREENING" | "ALTERNATIVE_POSITION" | "LOWER_LEVEL" | "INSUFFICIENT_EVIDENCE";
  ta_reason: string;
  english_summary: string;
};
export const isV3 = (d: AiMatchDetails | AiMatchDetailsV3 | null | undefined): d is AiMatchDetailsV3 => !!d && d.version === 3;
export type AiMatch = {
  score: number; verdict: "STRONG" | "GOOD" | "PARTIAL" | "WEAK"; summary: string; strengths: string[]; gaps: string[];
  provider: string; model: string; cv_hash: string; jd_hash: string; created_at: string; created_by: string; details?: AiMatchDetails | AiMatchDetailsV3 | null;
};
export type AiMatchContext = { job_id: string; job_title: string; can_run: boolean; has_jd: boolean; jd_text: string; jd_hash: string; providers_ready: number; has_sr_link?: boolean; has_drive_cv?: boolean; drive_reader?: string | null };
export type AiMatchView = { context: AiMatchContext; match: AiMatch | null; cached?: boolean };

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient().functions.invoke("cv-match", { body });
  if (error) {
    let message = "Chưa kết nối được dịch vụ đánh giá AI. Hãy thử lại.";
    let field: string | undefined;
    try {
      const payload = await error.context?.json();
      if (typeof payload?.error === "string") message = payload.error;
      if (typeof payload?.field === "string") field = payload.field;
    } catch { /* No body on network errors. */ }
    throw new ApiError(message, error.context?.status, field);
  }
  return data as T;
}

export const getAiMatch = (applicationId: string) => call<AiMatchView>({ action: "get", application_id: applicationId });
export const importSrJd = (applicationId: string) => call<AiMatchView>({ action: "import_sr_jd", application_id: applicationId });
export const readDriveCv = (applicationId: string) => call<{ cv_text: string; file_name: string }>({ action: "drive_cv", application_id: applicationId });
export const saveJobJd = (applicationId: string, jdText: string) => call<AiMatchView>({ action: "save_jd", application_id: applicationId, jd_text: jdText });
export const evaluateAiMatch = (applicationId: string, cvText: string, language: "vi" | "en", force = false) =>
  call<AiMatchView>({ action: "evaluate", application_id: applicationId, cv_text: cvText, language, force });
/** Translates the saved result into the UI language once; the server stores it, so it is not re-scored. */
export const translateAiMatch = (applicationId: string, language: "vi" | "en") =>
  call<AiMatchView>({ action: "translate", application_id: applicationId, language });
const VI_CHARS = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;
/** Returns the result in the wanted language when available, and whether a translation is still needed. */
export function localizeAiMatch(match: AiMatch, lang: "vi" | "en"): { match: AiMatch; needsTranslation: boolean } {
  const d = match.details;
  if (!isV3(d)) return { match, needsTranslation: false };
  const from = d.lang ?? (VI_CHARS.test(match.summary) ? "vi" : "en");
  if (from === lang) return { match, needsTranslation: false };
  const tr = d.translations?.[lang];
  return tr ? { match: { ...match, summary: tr.summary, strengths: tr.strengths, gaps: tr.gaps, details: tr.details }, needsTranslation: false } : { match, needsTranslation: true };
}
export const listJobAiScores = (jobId: string) =>
  call<{ scores: { application_id: string; score: number; verdict: string }[] }>({ action: "job_scores", job_id: jobId });
/** Fills the candidate's ATS profile (title, company, years, seniority, role, city) from the CV. No scoring.
 *  Without cvText the server reads the CV stored in ATS (Drive). overwrite=false only fills empty fields. */
export const fillProfileFromCv = (applicationId: string, cvText?: string, overwrite = false) =>
  call<{ filled: string[] }>({ action: "fill_profile", application_id: applicationId, ...(cvText ? { cv_text: cvText } : {}), overwrite });
export type AiProviderTest = { keys: Record<string, boolean>; results: { provider: string; model: string; status: "ok" | "quota" | "error" | "skipped"; http: number | null }[] };
/** Admin only: pings every configured AI model with a tiny prompt (no candidate data). */
export const testAiProviders = () => call<AiProviderTest>({ action: "test_providers" });
