"use client";
// Peter 2026-12-10: Job snapshot (Jobs page) and Job detail must show the same values.
// Shared rules for the facts both screens show.
import { useEffect, useState } from "react";
import { listRecruitingTeam, type RecruitingTeamMember } from "./admin-jobs";
import type { Job } from "./policy";

/** HM and HRL-TA from the Job's Team & Access; the names typed on the Job are only a fallback. null while loading. */
export function useJobTeamNames(job: Pick<Job, "id" | "hiring_manager_name" | "hrl_ta_partner"> | null) {
  const [team, setTeam] = useState<RecruitingTeamMember[] | null>(null);
  const id = job?.id;
  useEffect(() => {
    if (!id) return;
    let live = true;
    setTeam(null);
    Promise.resolve().then(() => listRecruitingTeam(id)).then((r) => { if (live) setTeam(r?.members ?? []); }).catch(() => { if (live) setTeam([]); });
    return () => { live = false; };
  }, [id]);
  const nameOf = (p: RecruitingTeamMember) => p.display_name?.trim() || p.email?.split("@")[0] || "—";
  const managers = (team ?? []).filter((p) => p.role === "HIRING_MANAGER").map(nameOf);
  const recruiters = (team ?? []).filter((p) => p.role === "TA_RECRUITER")
    .sort((a, b) => (a.ta_assignment === "PRIMARY" ? 0 : 1) - (b.ta_assignment === "PRIMARY" ? 0 : 1)).map(nameOf);
  return {
    loading: team === null,
    hm: managers.join(", ") || job?.hiring_manager_name || null,
    ta: recruiters[0] || job?.hrl_ta_partner || null,
    supportCount: Math.max(0, recruiters.length - 1),
  };
}

/** Filled headcount = hired + accepted offers waiting for onboarding, capped at HC. */
export function jobFilled(job: Job) {
  const hc = Math.max(1, job.headcount ?? 1);
  const hired = job.metrics?.hired_count ?? 0;
  const accepted = job.metrics?.accepted_count ?? 0;
  const filled = job.status === "FILLED" ? hc : Math.min(hc, hired + accepted);
  return { hc, filled, remaining: Math.max(0, hc - filled), accepted };
}

export function jobStatusLabel(status: string, en: boolean) {
  const map: Record<string, [string, string]> = { OPEN: ["Đang tuyển", "Open"], DRAFT: ["Bản nháp", "Draft"], ON_HOLD: ["Tạm dừng", "On hold"],
    CLOSED: ["Đã đóng", "Closed"], CANCELLED: ["Đã hủy", "Cancelled"], FILLED: ["Đã tuyển đủ", "Filled"] };
  const v = map[status];
  return v ? (en ? v[1] : v[0]) : status;
}

export function jobPriorityLabel(value: string | null | undefined, en: boolean) {
  if (!value) return null;
  const map: Record<string, [string, string]> = { CRITICAL: ["Khẩn cấp", "Critical"], HIGH: ["Cao", "High"], NORMAL: ["Bình thường", "Normal"], LOW: ["Thấp", "Low"] };
  const v = map[value];
  return v ? (en ? v[1] : v[0]) : value;
}
