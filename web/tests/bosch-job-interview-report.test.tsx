import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import BoschJobInterviewReport from "../components/bosch-job-interview-report";
import type { InterviewReportBucket, JobInterviewFeedbackReport } from "../lib/interviews";

const fetchReport = vi.hoisted(() => vi.fn());
vi.mock("../lib/interviews", () => ({ getJobInterviewFeedbackReport: fetchReport }));

const roundCounts: InterviewReportBucket = {
  period_start: "2026-11-23", new_cv_count: 18, screened_cv_count: 12, offer_count: 1, interview_count: 2,
  pass_count: 1, failed_count: 0, mixed_count: 0, awaiting_feedback_count: 1, feedback_count: 1, average_score: 4,
};
const bucket: InterviewReportBucket = {
  ...roundCounts,
  candidate_analysis: {
    new_cv_count: 18, screened_cv_count: 12, offer_count: 1, interview_count: 1,
    pass_count: 0, failed_count: 0, mixed_count: 0, awaiting_feedback_count: 1,
  },
};
const report: JobInterviewFeedbackReport = {
  period: "WEEK", period_start: "2026-11-16", period_end: "2026-11-30", totals: bucket,
  buckets: [{
    ...bucket, period_start: "2026-11-16",
    candidate_analysis: { ...bucket.candidate_analysis!, new_cv_count: 14, offer_count: 0 },
  }, bucket],
  interviews: [{
    id: "interview-1", candidate_name: "Nguyễn Minh Đức", interview_type: "INTERVIEW", round_number: 2,
    starts_at: "2026-11-27T03:00:00Z", period_start: bucket.period_start, outcome: "PASSED",
    interviewers: [{ id: "ta-1", name: "Linh Trần" }],
  }, {
    id: "interview-2", candidate_name: "Phạm Gia Hân", interview_type: "INTERVIEW", round_number: 1,
    starts_at: "2026-11-26T03:00:00Z", period_start: bucket.period_start, outcome: "AWAITING",
    interviewers: [{ id: "ta-2", name: "Minh Phạm" }],
  }],
  feedback: [{
    id: "feedback-1", interview_id: "interview-1", interviewer_id: "ta-1", interviewer_name: "Linh Trần",
    candidate_name: "Nguyễn Minh Đức", submitted_at: "2026-11-27T04:00:00Z", starts_at: "2026-11-27T03:00:00Z", interview_type: "INTERVIEW",
    job_title: "Embedded Engineer", score: 4, recommendation: "YES", summary: "Good debugging skills.", strengths: null, concerns: null,
  }],
};

afterEach(() => { cleanup(); fetchReport.mockReset(); });

it("shows one row per interview, including interviews without feedback, and filters by candidate, interviewer and outcome", async () => {
  fetchReport.mockResolvedValue(report);
  render(<BoschJobInterviewReport jobId="job-1" view="feedback" onAccessLost={vi.fn()}/>);
  const table = await screen.findByRole("table");
  const panel = screen.getByRole("complementary", { name: "Chi tiết feedback" });
  expect(within(panel).getByText("Good debugging skills.")).toBeTruthy();
  expect(within(table).getAllByRole("row")).toHaveLength(3);

  const search = screen.getByRole("searchbox", { name: /Tìm ứng viên/ });
  fireEvent.change(search, { target: { value: "nguyen minh duc" } });
  expect(within(table).queryByText("Phạm Gia Hân")).toBeNull();
  fireEvent.change(search, { target: { value: "minh pham" } });
  expect(within(table).queryByText("Nguyễn Minh Đức")).toBeNull();
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Lọc theo kết quả" }), { target: { value: "AWAITING" } });
  fireEvent.click(within(table).getByRole("button", { name: /Phạm Gia Hân/ }));
  expect(screen.getByText("Chưa có feedback cho buổi phỏng vấn này.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Đóng chi tiết feedback" }));
  expect(screen.queryByRole("complementary", { name: "Chi tiết feedback" })).toBeNull();
});

it("uses candidate counts in the funnel, outcomes and comparison rather than round totals", async () => {
  const monthly = {
    ...bucket, period_start: "2026-11-01",
    candidate_analysis: { ...bucket.candidate_analysis!, new_cv_count: 41, offer_count: 2 },
  };
  fetchReport.mockResolvedValueOnce(report).mockResolvedValueOnce({ ...report, period: "MONTH", buckets: [monthly] });
  render(<BoschJobInterviewReport jobId="job-1" view="analysis" onAccessLost={vi.fn()}/>);
  const metrics = await screen.findByRole("region", { name: "Phễu tuyển dụng" });
  expect(within(metrics).getByText("18")).toBeTruthy();
  const interviewed = within(metrics).getByText("Ứng viên đã phỏng vấn").parentElement!;
  expect(within(interviewed).getByText("1")).toBeTruthy();
  const outcomes = screen.getByRole("region", { name: "Kết quả phỏng vấn" });
  expect(within(within(outcomes).getByText("Đạt").parentElement!).getByText("0")).toBeTruthy();
  const selectedRow = within(screen.getByRole("table")).getAllByRole("row")[1];
  expect(within(selectedRow).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["18", "12", "1", "0", "0", "1"]);
  fireEvent.click(screen.getByRole("button", { name: "Kỳ trước" }));
  expect(within(metrics).getByText("14")).toBeTruthy();
  expect(within(metrics).getByText("0")).toBeTruthy();
  expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(2);

  fireEvent.click(screen.getByRole("button", { name: "Theo tháng" }));
  expect(await screen.findByText("Chi tiết theo tháng")).toBeTruthy();
  expect(fetchReport.mock.calls).toEqual([["job-1", "WEEK"], ["job-1", "MONTH"]]);
  expect(within(screen.getByRole("region", { name: "Phễu tuyển dụng" })).getByText("41")).toBeTruthy();
});
