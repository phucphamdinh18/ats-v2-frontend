// Fills the ATS candidate profile from the CV with AI right after a candidate is added
// (Peter, 2026-12-10: fill the profile correctly, no scoring). Name, email, phone, links,
// address… are removed here and again on the server; those fields come from pdf.js locally.
import { ApiError } from "./supabase";
import { fillProfileFromCv } from "./ai-match";
import { redactCvText } from "./cv-redact";

export type ProfileFillResult = "done" | "skipped" | "quota" | "error";

let queue: Promise<unknown> = Promise.resolve();

/** Queued one at a time so a batch of CVs does not hit the free-tier per-minute limits. */
export function fillNewCandidateProfile(applicationId: string, cvText: string | undefined, candidateName: string): Promise<ProfileFillResult> {
  const text = redactCvText(cvText ?? "", [candidateName]);
  if (text.length < 200) return Promise.resolve("skipped");
  const run = async (): Promise<ProfileFillResult> => {
    try { await fillProfileFromCv(applicationId, text, false); return "done"; }
    catch (cause) { return cause instanceof ApiError && cause.status === 429 ? "quota" : "error"; }
  };
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}
