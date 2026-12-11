import { getClient } from "./supabase";

/**
 * Peter 11/12: a candidate whose APPROVED offer ended without a hire (withdrawn, declined, expired) is a potential
 * candidate; show "Từng được offer" wherever they appear later. Never salary or level (Hiring Managers see this).
 * Needs TEST SQL offer_history_20261212.sql; without it nothing is shown.
 */
export type OfferHistory = { application_id: string; job_id: string; job_title: string; offer_status: string; approved_at: string; ended_at: string | null };

export async function listOfferHistory(jobId: string): Promise<Map<string, OfferHistory[]>> {
  let data: unknown;
  try {
    const result = await getClient().rpc("ats_offer_history", { p_job_id: jobId });
    if (result.error) return new Map();
    data = result.data;
  } catch { return new Map(); } // Optional extra: never break the pipeline.
  const map = new Map<string, OfferHistory[]>();
  for (const row of (data ?? []) as OfferHistory[]) map.set(row.application_id, [...(map.get(row.application_id) ?? []), row]);
  return map;
}

const d = (iso: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
const ended = (s: string, en: boolean) => s === "WITHDRAWN" ? (en ? "withdrawn" : "rút") : s === "DECLINED" ? (en ? "declined by candidate" : "ứng viên từ chối") : (en ? "expired" : "hết hạn");
/** "Frontend Developer · rút 11/12/2026" — no salary, no level. */
export const offerHistoryText = (h: OfferHistory, en: boolean) => `${h.job_title} · ${ended(h.offer_status, en)}${h.ended_at ? ` ${d(h.ended_at)}` : ""}`;
