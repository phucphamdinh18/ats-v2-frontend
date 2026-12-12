import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/react";
import BoschJobInterviewReport from "../components/bosch-job-interview-report";
import FeedbackSummary, { encodeFeedbackSummary } from "../components/feedback-summary";
import HomeWorkDialog, { type DialogInterview } from "../components/home-work-dialog";
import type { InterviewReportBucket, JobInterviewFeedbackReport } from "../lib/interviews";

const { fetchReport, invoke } = vi.hoisted(() => ({ fetchReport: vi.fn(), invoke: vi.fn() }));
vi.mock("../lib/interviews", () => ({ getJobInterviewFeedbackReport: fetchReport }));
vi.mock("../lib/supabase", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/supabase")>(),
  getClient: () => ({ functions: { invoke } }),
}));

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

afterEach(() => { cleanup(); fetchReport.mockReset(); invoke.mockReset(); });

it("renders formatted summaries with only approved markup and secure links", () => {
  const unchecked = `ats-feedback-html:v1
    <p style="text-align: center; position: fixed">Review <em>notes</em></p>
    <a href="http://example.com/notes">Old link</a>
    <a href="https://example.com/notes">Secure link</a>
    <table><tbody><tr><th>Area</th><td>Debugging</td></tr></tbody></table>`;
  const { container } = render(<FeedbackSummary value={unchecked}/>);
  expect(container.querySelector("p")?.style.textAlign).toBe("center");
  expect(container.querySelector("p")?.style.position).toBe("");
  expect(screen.queryByRole("link", { name: "Old link" })).toBeNull();
  expect(screen.getByText("Old link")).toBeTruthy();
  const link = screen.getByRole("link", { name: "Secure link" });
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  expect(within(screen.getByRole("table")).getByText("Debugging")).toBeTruthy();
});

it("shows one row per interview, including interviews without feedback, and filters by candidate, interviewer and outcome", async () => {
  fetchReport.mockResolvedValue({ ...report, buckets: report.buckets.map(
    ({ new_cv_count, screened_cv_count, offer_count, candidate_analysis, ...feedbackOnly }) => feedbackOnly,
  ) });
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

it("lets an assigned reviewer submit from a completed round with existing feedback, then refreshes the selected round", async () => {
  const viewerId = "my-id";
  const assignedRound = {
    ...report.interviews[0],
    interviewers: [...report.interviews[0].interviewers, { id: viewerId, name: "Own user" }],
  };
  const before = { ...report, interviews: [assignedRound, report.interviews[1]] };
  const formatted = '<p style="text-align: right"><strong>Round review</strong> · <a href="https://example.com/notes">Notes</a></p>';
  const storedSummary = encodeFeedbackSummary("Round review · Notes", formatted);
  const submitted = {
    ...report.feedback[0], id: "my-feedback", interviewer_id: viewerId, interviewer_name: "Own user",
    score: 2, recommendation: "NO" as const, summary: storedSummary,
  };
  const after: JobInterviewFeedbackReport = {
    ...before,
    interviews: [{ ...assignedRound, outcome: "MIXED" }, report.interviews[1]],
    feedback: [...before.feedback, submitted],
  };
  fetchReport.mockResolvedValueOnce(before).mockResolvedValueOnce(after);
  invoke.mockResolvedValueOnce({ data: { feedback: [report.feedback[0]] } })
    .mockResolvedValueOnce({ error: { context: { status: 503 } } })
    .mockResolvedValueOnce({ data: { feedback: { feedback_id: submitted.id, submitted: true } } });
  render(<BoschJobInterviewReport jobId="job-1" jobTitle="Engineer" viewerId={viewerId} view="feedback" onAccessLost={vi.fn()}/>);
  const panel = within(await screen.findByRole("complementary", { name: "Chi tiết feedback" }));
  fireEvent.click(panel.getByRole("button", { name: "Viết feedback" }));
  const dialog = within(screen.getByRole("dialog", { name: "Gửi feedback phỏng vấn" }));
  expect(dialog.getByRole("heading", { name: assignedRound.candidate_name })).toBeTruthy();
  await waitFor(() => expect(
    dialog.getByRole<HTMLButtonElement>("button", { name: "Gửi feedback" }).disabled,
  ).toBe(false));
  expect(dialog.getByRole<HTMLInputElement>("radio", { name: "3/5 sao" }).checked).toBe(true);
  fireEvent.click(dialog.getByRole("radio", { name: "2/5 sao" }));
  expect(dialog.getByText("2/5")).toBeTruthy();
  fireEvent.change(dialog.getByRole("combobox", { name: "Đề xuất" }), { target: { value: "NO" } });
  const textbox = await dialog.findByRole<HTMLElement & { editor: Editor }>("textbox", { name: "Nhận xét" });
  act(() => { textbox.editor.commands.setContent(formatted); });
  fireEvent.click(dialog.getByRole("button", { name: "Gửi feedback" }));
  fireEvent.click(await dialog.findByRole("button", { name: "Thử lại cập nhật" }));
  expect(await panel.findByText("Round review")).toBeTruthy();
  expect(panel.getByRole("link", { name: "Notes" }).getAttribute("href")).toBe("https://example.com/notes");
  expect(panel.getByText("Trái chiều")).toBeTruthy();
  expect(panel.queryByRole("button", { name: "Viết feedback" })).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  const first = invoke.mock.calls[1][1].body;
  expect(first).toMatchObject({
    action: "feedback_submit", interview_id: assignedRound.id, score: 2,
    recommendation: "NO", summary: storedSummary, request_id: expect.any(String),
  });
  expect(invoke.mock.calls[2][1].body).toEqual(first);
  expect(fetchReport.mock.calls).toEqual([["job-1", "WEEK", "FEEDBACK"], ["job-1", "WEEK", "FEEDBACK"]]);
});

it.each(["ta-1", "unassigned"])("keeps review read-only for viewer %s on the selected round", async (viewerId) => {
  fetchReport.mockResolvedValue(report);
  render(<BoschJobInterviewReport jobId="job-1" viewerId={viewerId} view="feedback" onAccessLost={vi.fn()}/>);
  const panel = within(await screen.findByRole("complementary", { name: "Chi tiết feedback" }));
  expect(panel.getByText("Good debugging skills.")).toBeTruthy();
  expect(panel.queryByRole("button", { name: "Viết feedback" })).toBeNull();
});

it("opens the Job feedback dialog in read-only mode even when the viewer can write separately", async () => {
  fetchReport.mockResolvedValue(report);
  render(<BoschJobInterviewReport jobId="job-1" jobTitle="Embedded Engineer" viewerId="ta-2" view="feedback" onAccessLost={vi.fn()}/>);
  const table = await screen.findByRole("table");
  fireEvent.click(within(table).getByRole("button", { name: /Phạm Gia Hân/ }));
  const panel = within(screen.getByRole("complementary", { name: "Chi tiết feedback" }));
  expect(panel.getByRole("button", { name: "Viết feedback" })).toBeTruthy();
  const view = panel.getByRole("button", { name: "Xem feedback" });
  view.focus();
  fireEvent.click(view);
  const dialog = within(screen.getByRole("dialog", { name: "Feedback phỏng vấn" }));
  expect(dialog.getByRole("heading", { name: "Phạm Gia Hân" })).toBeTruthy();
  expect(dialog.getByText("Chưa có feedback cho buổi phỏng vấn này.")).toBeTruthy();
  expect(dialog.queryByRole("radio")).toBeNull();
  expect(dialog.queryByRole("button", { name: "Gửi feedback" })).toBeNull();
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.keyDown(dialog.getByRole("button", { name: "Đóng chi tiết" }), { key: "Escape" });
  expect(document.activeElement).toBe(view);
});

it("shows each submitted review with its reviewer, independent recommendation and original summary formatting", async () => {
  const appointment: DialogInterview = {
    id: report.interviews[0].id, candidate_name: "Nguyễn Minh Đức", job_title: "Embedded Engineer",
    starts_at: "2026-11-27T03:00:00Z", interview_type: "INTERVIEW", status: "COMPLETED",
    is_participant: true, feedback_submitted: false,
    participants: [
      { id: "ta-1", display_name: "Linh Trần", role: "INTERVIEWER" },
      { id: "ta-2", display_name: "An Nguyễn", role: "COORDINATOR" },
    ],
  };
  invoke.mockResolvedValue({ data: { feedback: [
    {
      ...report.feedback[0], interviewer_name: undefined, score: 3, recommendation: "YES",
      summary: encodeFeedbackSummary("Summary", '<p style="text-align:center"><strong>Detailed notes</strong></p><ul><li>Debugging</li></ul><table><tbody><tr><th>Area</th><td>Technical</td></tr></tbody></table><p><a href="https://example.com/notes">Notes</a></p>'),
    },
    {
      ...report.feedback[0], id: "feedback-2", interviewer_id: "ta-2", interviewer_name: undefined, score: 5,
      recommendation: "NO", summary: "Legacy notes\nSecond line",
    },
  ] } });
  render(<HomeWorkDialog interview={appointment} readOnly userId="ta-3" en
    onClose={vi.fn()} onChanged={vi.fn()} onAccessLost={vi.fn()}/>);
  const dialog = within(screen.getByRole("dialog", { name: "Interview feedback" }));
  expect(dialog.getByRole("heading", { name: appointment.candidate_name })).toBeTruthy();
  expect(dialog.getByText(appointment.job_title!)).toBeTruthy();
  expect(dialog.getByText(/10:00 · GMT\+7/)).toBeTruthy();
  expect(dialog.getByText("An Nguyễn · Coordinator")).toBeTruthy();
  const [first, second] = await dialog.findAllByRole("article");
  expect(within(first).getByRole("heading", { name: "Linh Trần" })).toBeTruthy();
  expect(within(first).getByText("3/5")).toBeTruthy();
  expect(first.querySelectorAll('svg[data-filled="true"]')).toHaveLength(3);
  expect(within(first).getByText("Yes")).toBeTruthy();
  expect(within(first).getByText("Detailed notes").closest("p")?.style.textAlign).toBe("center");
  expect(within(first).getByRole("listitem").textContent).toBe("Debugging");
  expect(within(first).getByRole("table")).toBeTruthy();
  expect(within(first).getByRole("link", { name: "Notes" }).getAttribute("href")).toBe("https://example.com/notes");
  expect(within(second).getByRole("heading", { name: "An Nguyễn" })).toBeTruthy();
  expect(within(second).getByText("5/5")).toBeTruthy();
  expect(within(second).getByText("No")).toBeTruthy();
  expect(within(second).getByText(/Legacy notes/).textContent).toBe("Legacy notes\nSecond line");
  expect(dialog.queryByRole("textbox")).toBeNull();
  expect(dialog.queryByRole("button", { name: "Submit feedback" })).toBeNull();
  expect(invoke.mock.calls.map(([, request]) => request.body.action)).toEqual(["feedback_list"]);
});

it("lets the interviewer edit their own feedback with the original score and formatting", async () => {
  const own = { ...report.feedback[0], can_manage: true, updated_at: null,
    summary: encodeFeedbackSummary("Existing summary", "<p><strong>Existing summary</strong></p>") };
  const another = { ...own, id: "feedback-2", interviewer_id: "someone-else" };
  const appointment: DialogInterview = { ...report.interviews[0], status: "COMPLETED",
    is_participant: true, feedback_submitted: true, participants: [] };
  const onChanged = vi.fn();
  invoke.mockResolvedValueOnce({ data: { feedback: [own, another] } })
    .mockResolvedValueOnce({ data: { feedback: { feedback_id: own.id } } });
  render(<HomeWorkDialog interview={appointment} readOnly userId={own.interviewer_id} en
    onClose={vi.fn()} onChanged={onChanged} onAccessLost={vi.fn()}/>);
  const dialog = within(screen.getByRole("dialog", { name: "Interview feedback" }));
  fireEvent.click(await dialog.findByRole("button", { name: "Edit feedback" }));
  expect(dialog.getByRole<HTMLInputElement>("radio", { name: "4/5 stars" }).checked).toBe(true);
  const textbox = await dialog.findByRole<HTMLElement & { editor: Editor }>("textbox", { name: "Summary" });
  expect(textbox.querySelector("strong")?.textContent).toBe("Existing summary");
  fireEvent.click(dialog.getByRole("radio", { name: "5/5 stars" }));
  act(() => { textbox.editor.commands.setContent("<p>Updated summary</p>"); });
  fireEvent.click(dialog.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onChanged).toHaveBeenCalledWith("updated"));
  expect(invoke.mock.calls[1][1].body).toMatchObject({
    action: "feedback_edit", feedback_id: own.id, interview_id: own.interview_id,
    expected_updated_at: null, score: 5, summary: "Updated summary",
  });
});

it("only deletes the author's feedback after confirmation", async () => {
  const own = { ...report.feedback[0], can_manage: true, updated_at: "2026-12-02T10:00:00Z" };
  const appointment: DialogInterview = { ...report.interviews[0], status: "COMPLETED",
    is_participant: true, feedback_submitted: true, participants: [] };
  const onChanged = vi.fn();
  invoke.mockResolvedValueOnce({ data: { feedback: { feedback_id: own.id } } });
  render(<HomeWorkDialog interview={appointment} readOnly reportedFeedback={[own]} userId={own.interviewer_id} en
    onClose={vi.fn()} onChanged={onChanged} onAccessLost={vi.fn()}/>);
  const dialog = within(screen.getByRole("dialog", { name: "Interview feedback" }));
  fireEvent.click(dialog.getByRole("button", { name: "Delete feedback" }));
  expect(dialog.getByRole("heading", { name: "Delete your feedback?" })).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Delete feedback" }));
  fireEvent.click(dialog.getByRole("button", { name: "Confirm delete" }));
  await waitFor(() => expect(onChanged).toHaveBeenCalledWith("deleted"));
  expect(invoke.mock.calls[0][1].body).toMatchObject({
    action: "feedback_delete", interview_id: own.interview_id, feedback_id: own.id,
    expected_updated_at: own.updated_at,
  });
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
  expect(fetchReport.mock.calls).toEqual([["job-1", "WEEK", "ANALYSIS"], ["job-1", "MONTH", "ANALYSIS"]]);
  expect(within(screen.getByRole("region", { name: "Phễu tuyển dụng" })).getByText("41")).toBeTruthy();
});


it("selects a historical feedback week with the shared calendar and returns to the latest week", async () => {
  fetchReport.mockResolvedValue(report);
  render(<BoschJobInterviewReport jobId="job-1" view="feedback" onAccessLost={vi.fn()}/>);
  const trigger = await screen.findByRole("button", { name: /Tuần 48 ·/ });
  expect(screen.getByRole("button", { name: /Nguyễn Minh Đức/ })).toBeTruthy();
  fireEvent.click(trigger);
  const picker = within(screen.getByRole("dialog", { name: "Chọn tuần" }));
  expect((picker.getByRole("button", { name: "Tuần 46" }) as HTMLButtonElement).disabled).toBe(true);
  expect((picker.getByRole("button", { name: "Tuần 49" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(picker.getByRole("button", { name: "Tuần 47" }));
  expect(screen.queryByText("Nguyễn Minh Đức")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Tuần này" }));
  expect(screen.getByRole("button", { name: /Nguyễn Minh Đức/ })).toBeTruthy();
});
