import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
vi.mock("../lib/home-data", () => ({ allHomeOffers: vi.fn(async () => offersFixture) }));
import RecruitmentDashboard from "../components/recruitment-dashboard";
import type { WorkflowOffer } from "../lib/offer-approval";
import { LanguageProvider } from "../components/language";
import { averageDuration, emptyFilters, excelCsv, excelRows, excelStatus, groupBy, jobHeadcount, modelKey, offerStatsByJob, remainingPivot, requestedJobs, summarize, withOfferStats } from "../lib/recruitment-dashboard";
import type { Job } from "../lib/policy";

const metrics = (hired: number) => ({ total_candidates: 5, new_count: 1, screening_count: 1, interview_count: 2, offer_count: 1, hired_count: hired, rejected_count: 0, source_summary: [] });
const jobs: Job[] = [
  { id: "a", job_code: "A", title: "A", status: "OPEN", section: "MS/ESB", business_unit: "MS/ETA", location: "HCM", level: 51, headcount: 3, talent_supply_model: "HIRING", approved_date: "2026-03-02", metrics: metrics(1) },
  { id: "b", job_code: "B", title: "B", status: "CLOSED", section: "MS/ESB", business_unit: "MS/ETA", location: "Hanoi", level: 52, headcount: 2, talent_supply_model: "HIRING", approved_date: "2026-03-10", closed_date: "2026-04-09", metrics: metrics(1) },
  { id: "c", job_code: "C", title: "C", status: "CANCELLED", section: "SX", business_unit: "SX/BSV", location: "HCM", level: 50, req_date: "2025-11-01", metrics: metrics(0) },
  { id: "d", job_code: "D", title: "D", status: "ON_HOLD", section: "SX", business_unit: "SX/BSV", location: "HCM", level: 50, headcount: 2, talent_supply_model: "INTERN_INTAKE", approved_date: "2026-05-01", metrics: metrics(0) },
  { id: "e", job_code: "E", title: "E", status: "FILLED", business_unit: "BD", location: "HCM", level: 49, headcount: 2, approved_date: "2026-01-01", closed_date: "2026-01-11", metrics: metrics(1) },
  { id: "f", job_code: "F", title: "F", status: "DRAFT", section: "SX", business_unit: "SX/BSV", location: "HCM", level: 50, headcount: 9 },
];
const offer = (id: string, job_id: string, status: string, start_date = "2026-04-20") =>
  ({ id, application_id: id, candidate_name: `Cand ${id}`, job_title: job_id, job_id, status, version: 2, revision: 1,
    fields: { level: "L52", department: "", function: "", salary: 1, currency: "VND", salary_period: "MONTH", start_date }, snapshot: null,
    approver_id: null, template_id: null, decision_note: null }) as unknown as WorkflowOffer;
var offersFixture: WorkflowOffer[] = [offer("1", "b", "ACCEPTED"), offer("2", "b", "DECLINED"), offer("3", "a", "SENT"), offer("4", "a", "PENDING")];
afterEach(cleanup);

it("splits each Job's headcount into recruited, cancelled and remaining", () => {
  expect(jobHeadcount(jobs[0])).toEqual({ requested: 3, recruited: 1, cancelled: 0, remaining: 2, onHold: 0 });
  expect(jobHeadcount(jobs[1])).toMatchObject({ requested: 2, recruited: 1, cancelled: 1, remaining: 0 });
  expect(jobHeadcount(jobs[4])).toMatchObject({ requested: 2, recruited: 2, cancelled: 0 });
  const total = summarize(requestedJobs(jobs, emptyFilters));
  expect(total).toMatchObject({ requested: 10, recruited: 4, cancelled: 2, remaining: 4, onHold: 2, hired: 3, applications: 25 });
});

it("leaves funnel metrics unknown when a Job has no authorized metrics", () => {
  const total = summarize([{ ...jobs[0], metrics: undefined }, jobs[1]]);
  expect(total.applications).toBeNull();
  expect(total.requested).toBe(5);
});

it("groups by section and department, talent supply model and section × level", () => {
  const rows = groupBy(requestedJobs(jobs, emptyFilters), (job) => job.business_unit || "", (job) => job.section || "");
  expect(rows.map((row) => [row.section, row.key, row.requested])).toEqual([["", "BD", 2], ["MS/ESB", "MS/ETA", 5], ["SX", "SX/BSV", 3]]);
  expect(groupBy(requestedJobs(jobs, emptyFilters), modelKey).find((row) => row.key === "INTERN_INTAKE")?.remaining).toBe(2);
  const pivot = remainingPivot(requestedJobs(jobs, emptyFilters));
  expect(pivot.levels).toEqual(["L50", "L51"]);
  expect(pivot.rows).toEqual([{ unit: "MS/ESB", cells: [0, 2], total: 2 }, { unit: "SX", cells: [2, 0], total: 2 }]);
});

it("averages approved-to-closed duration", () => {
  expect(averageDuration(jobs)).toEqual({ days: 20, jobs: 2 });
});

it("renders the dashboard, filters by approved year and shows no SLA", () => {
  render(<LanguageProvider><RecruitmentDashboard jobs={jobs}/></LanguageProvider>);
  const region = () => screen.getByRole("region", { name: "Tiến độ tuyển dụng theo đơn vị" });
  expect(within(region()).getByText("MS/ETA")).toBeTruthy();
  expect(screen.getByRole("region", { name: "Tình trạng tuyển theo mô hình nguồn" }).textContent).toContain("Intern Intake");
  fireEvent.change(screen.getByLabelText("Năm duyệt"), { target: { value: "2025" } });
  expect(within(region()).queryByText("MS/ETA")).toBeNull();
  expect(screen.queryByText(/SLA/)).toBeNull();
});

it("counts offers per Job like the Excel offer columns and uses accepted offers as recruited", () => {
  const stats = offerStatsByJob(offersFixture);
  expect(stats.get("b")).toMatchObject({ offered: 2, accepted: 1, refused: 1, pending: 0 });
  expect(stats.get("a")).toMatchObject({ offered: 1, accepted: 0, pending: 1 });
  const [a, b] = withOfferStats(jobs, stats);
  expect(jobHeadcount({ ...b, metrics: metrics(0) })).toMatchObject({ recruited: 1, cancelled: 1 });
  expect(excelStatus(a)).toBe("Processing");
  expect(excelStatus(b)).toBe("Closed");
  expect(excelStatus(jobs[2])).toBe("Cancelled");
  expect(excelStatus(jobs[3])).toBe("On Hold");
});

it("builds Excel rows with Duration (CD), OB deviation and Guidelines checks", () => {
  const report = withOfferStats(requestedJobs(jobs, emptyFilters), offerStatsByJob(offersFixture));
  report[1] = { ...report[1], expected_onboard_date: "2026-04-15" };
  const rows = excelRows(report, "2026-03-12");
  expect(rows[0]).toMatchObject({ status: "Processing", duration: 10, offered: 1, offerCheck: 1, issues: [] });
  expect(rows[1]).toMatchObject({ status: "Closed", duration: 30, joinerName: "Cand 1", joinerDate: "2026-04-20", obDeviation: 5, offerCheck: 0 });
  expect(rows[2].issues).toEqual(["missingApproved", "missingClosed"]);
  const bad = excelRows([{ ...jobs[1], closed_date: "2026-03-01" }], "2026-03-12")[0];
  expect(bad.issues).toContain("negativeDuration");
  const csv = excelCsv(rows);
  expect(csv.split("\r\n")[0]).toContain("Duration (CD)");
  expect(csv).not.toContain("Planning GB");
});

it("neutralises spreadsheet formulas in the CSV export", () => {
  const rows = excelRows([{ ...jobs[0], title: "=HYPERLINK(1)", remarks: "a,b" }], "2026-03-12");
  const csv = excelCsv(rows);
  expect(csv).toContain("'=HYPERLINK(1)");
  expect(csv).toContain('"a,b"');
});

it("applies the Guidelines status rules", () => {
  // Fully recruited but still Open: Closed with Remaining 0, flagged to close the Job (rule 1.1/1.3).
  const full = { ...jobs[0], headcount: 1, metrics: metrics(1) };
  expect(excelStatus(full)).toBe("Closed");
  const [row] = excelRows([full], "2026-03-12");
  expect(row).toMatchObject({ status: "Closed", remaining: 0, recruited: 1 });
  expect(row.issues).toContain("stillOpen");
  // Intern Intake needs target level Intern; Internal mobility needs Normal IJR / Org re-assignment.
  expect(excelRows([{ ...jobs[3], target_level: "L50" }], "2026-06-01")[0].issues).toContain("internLevel");
  expect(excelRows([{ ...jobs[3], target_level: "Intern" }], "2026-06-01")[0].issues).not.toContain("internLevel");
  const mobility = { ...jobs[4], talent_supply_model: "INTERNAL_MOBILITY" };
  expect(excelRows([mobility], "2026-03-12")[0].issues).toContain("mobilityChannel");
  expect(excelRows([{ ...mobility, new_joiner_channel: "Normal IJR" }], "2026-03-12")[0].issues).not.toContain("mobilityChannel");
});
