import { getClient } from "./supabase";

/** Years of experience per application of a Job, from the candidate profile (Peter 2026-12-10: pipeline column
 *  "Kinh nghiệm" must match the profile). Read straight from the tables; RLS limits rows to Admin and the Job team. */
export async function listJobExperience(jobId: string): Promise<Map<string, number>> {
  const { data, error } = await getClient().from("applications").select("id, candidates(total_experience_years)").eq("job_id", jobId).limit(1000);
  if (error) throw error;
  const out = new Map<string, number>();
  for (const row of (data ?? []) as { id: string; candidates: { total_experience_years: number | null } | { total_experience_years: number | null }[] | null }[]) {
    const c = Array.isArray(row.candidates) ? row.candidates[0] : row.candidates;
    if (c && c.total_experience_years != null) out.set(row.id, Number(c.total_experience_years));
  }
  return out;
}
