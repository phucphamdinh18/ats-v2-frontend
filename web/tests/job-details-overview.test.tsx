import { describe, expect, it } from "vitest";
import { missingReportFields } from "@/components/job-details-overview";
import { excelRows } from "@/lib/recruitment-dashboard";
import type { Job } from "@/lib/policy";

const base: Job = { id: "j1", job_code: "J-1", title: "Engineer", status: "OPEN", headcount: 2 };

describe("Job workflow derived data", () => {
  it("lists only the report fields the Job request still lacks", () => {
    const missing = missingReportFields({ ...base, section: "EPC", domain: "Auto" }, false);
    expect(missing).not.toContain("Section");
    expect(missing).not.toContain("Domain");
    expect(missing).toContain("Target level");
  });
  it("counts shortlist and interview from stage history when available", () => {
    const metrics = { total_candidates: 5, new_count: 1, screening_count: 1, interview_count: 1, hired_count: 0, rejected_count: 2, source_summary: [] };
    const [current] = excelRows([{ ...base, metrics }], "2026-12-07");
    expect(current.shortlisted).toBe(1);
    const [history] = excelRows([{ ...base, metrics: { ...metrics, ever_screen_count: 4, ever_interview_count: 3 } }], "2026-12-07");
    expect(history.shortlisted).toBe(4);
    expect(history.interview).toBe(3);
  });
});
