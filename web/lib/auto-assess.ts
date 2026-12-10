// Runs the AI CV ↔ JD assessment right after a candidate is added (Peter, 2026-12-10).
// The CV text comes from the PDF the recruiter picked; name, email, phone, links,
// address… are removed here and again on the server. After a successful assessment
// the server also fills the candidate's empty profile fields (title, company, years,
// seniority, role, city) from the AI overview.
import { ApiError } from "./supabase";
import { evaluateAiMatch, importSrJd } from "./ai-match";
import { redactCvText } from "./cv-redact";

export type AutoAssessResult = "done" | "skipped" | "no_jd" | "quota" | "error";

let queue: Promise<unknown> = Promise.resolve();

/** Queued one at a time so a batch of CVs does not hit the free-tier per-minute limits. */
export function autoAssessCandidate(applicationId: string, cvText: string | undefined, candidateName: string, language: "vi" | "en"): Promise<AutoAssessResult> {
  const text = redactCvText(cvText ?? "", [candidateName]);
  if (text.length < 200) return Promise.resolve("skipped");
  const run = async (): Promise<AutoAssessResult> => {
    try {
      await evaluateAiMatch(applicationId, text, language, false);
      return "done";
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : undefined;
      if (status === 429) return "quota";
      if (status === 409 && (cause as ApiError).field === "jd") {
        // Job has no JD text yet: try the Job's SR/JD Drive link once, then assess.
        try { await importSrJd(applicationId); } catch { return "no_jd"; }
        try { await evaluateAiMatch(applicationId, text, language, false); return "done"; }
        catch (again) { return again instanceof ApiError && again.status === 429 ? "quota" : "error"; }
      }
      return "error";
    }
  };
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}
