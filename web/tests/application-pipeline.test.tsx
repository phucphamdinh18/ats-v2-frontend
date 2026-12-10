import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ApplicationPipeline from "../components/application-pipeline";
import { ApiError } from "../lib/supabase";

const api = vi.hoisted(() => ({ list: vi.fn(), search: vi.fn(), detail: vi.fn(), screen: vi.fn(), interview: vi.fn(), back: vi.fn(), rounds: vi.fn(), worklist: vi.fn(), feedback: vi.fn(), invoke: vi.fn(), overview: vi.fn(), profile: vi.fn(), saveProfile: vi.fn(), notes: vi.fn(), addNote: vi.fn(), editNote: vi.fn(), deleteNote: vi.fn() }));
const confirmMock = vi.hoisted(() => vi.fn());
const randomUuidMock = vi.hoisted(() => vi.fn());
vi.mock("../lib/applications", () => ({
  listApplications: api.list,
  jobOverview: api.overview,
  searchApplications: api.search,
  applicationDetail: api.detail,
  currentInterviewRounds: api.rounds,
  APPLICATION_NOTE_LIMIT: 1000,
  listApplicationNotes: api.notes,
  addApplicationNote: api.addNote,
  editApplicationNote: api.editNote,
  deleteApplicationNote: api.deleteNote,
  screenApplication: api.screen,
  interviewApplication: api.interview,
  moveApplicationBack: api.back,
}));
// The rich note editor (Tiptap) is replaced by a textarea: jsdom cannot type into contenteditable.
vi.mock("../components/rich-note", async (original) => {
  const real = await original<typeof import("../components/rich-note")>();
  return { ...real, RichNoteEditor: ({ initial, label, disabled, onChange }: { initial: string; label: string; disabled?: boolean; onChange: (v: string, n: number) => void }) =>
    <label>{label}<textarea defaultValue={initial} disabled={disabled} onChange={(e) => onChange(e.target.value.trim(), e.target.value.trim().length)}/></label> };
});
vi.mock("../lib/interviews", () => ({ listInterviewWorklist: api.worklist, listInterviewFeedback: api.feedback }));
vi.mock("../lib/candidates", () => ({ candidateProfile: api.profile, updateCandidateProfile: api.saveProfile }));
vi.mock("../lib/ai-match", () => ({ listJobAiScores: async () => ({ scores: [] }), getAiMatch: async () => ({ context: { job_id: "", job_title: "", can_run: false, has_jd: false, jd_text: "", jd_hash: "", providers_ready: 0 }, match: null }), saveJobJd: async () => ({}), evaluateAiMatch: async () => ({}) }));
vi.mock("../lib/supabase", () => ({
  ApiError: class ApiError extends Error { constructor(message: string, public status?: number) { super(message); } },
  getClient: () => ({
    functions: { invoke: api.invoke },
    from: () => {
      const result = { data: [{ sub_source: "TEST ONLY", source: "TEST ONLY", source_ownership: "TEST ONLY" }], error: null };
      const query = {
        select: () => query,
        order: () => query,
        then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
      };
      return query;
    },
  }),
}));

const requestId = "11111111-1111-4111-8111-111111111111";
const job = { id: "job-1", job_code: "TEST-1", title: "Test only job", status: "OPEN" };
const application = (id: string, stage = "NEW") => ({
  application_id: id, candidate_id: `candidate-${id}`, candidate_name: id,
  stage, status: "ACTIVE", source: "TEST ONLY", created_at: "2026-01-01T00:00:00Z",
});
const detail = (id: string, stage = "NEW") => ({
  application: application(id, stage), events: [], event_count: 0, limit: 50, offset: 0,
});
function renderPipeline(canManageApplications = true, viewerId?: string, restoreLastView = false) {
  return render(<ApplicationPipeline job={job} viewerId={viewerId} onSessionLost={vi.fn()} canManageApplications={canManageApplications} restoreLastView={restoreLastView} />);
}
async function selectCandidate(name = "Ada") {
  fireEvent.click(await screen.findByRole("button", { name }));
  await screen.findByLabelText("Chi tiết ứng viên");
}

function chooseStage(label: string) {
  fireEvent.click(screen.getByRole("button", { name: /Thao tác/ }));
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${escaped}`) }));
}

beforeEach(() => {
  window.sessionStorage.clear();
  Object.values(api).forEach((fn) => fn.mockReset());
  api.rounds.mockResolvedValue(new Map());
  api.overview.mockResolvedValue({ jobs: [] });
  api.worklist.mockResolvedValue([]);
  api.feedback.mockResolvedValue([]);
  api.invoke.mockResolvedValue({ data: { feedback: [] } });
  api.profile.mockImplementation(async (id: string) => ({ candidate: { id }, documents: [], applications: [] }));
  confirmMock.mockReset().mockReturnValue(true);
  randomUuidMock.mockReset().mockReturnValue(requestId);
  vi.stubGlobal("confirm", confirmMock);
  vi.stubGlobal("crypto", { randomUUID: randomUuidMock });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Bosch list-only hiring pipeline", () => {
  it("shows a candidate table, five-stage summary and right-side detail; no Kanban or drag mode", async () => {
    api.list.mockResolvedValue({ applications: [application("Ada")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue(detail("Ada"));
    renderPipeline();
    expect(await screen.findByRole("button", { name: "Ada" })).toBeTruthy();
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Số hồ sơ theo giai đoạn" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kanban" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Giai đoạn NEW" })).toBeNull();
    const candidate = screen.getByRole("button", { name: "Ada" });
    expect(candidate.getAttribute("draggable")).toBeNull();
    const table = screen.getByRole("table");
    const headers = Array.from(table.querySelectorAll("th"), (header) => header.textContent?.trim());
    expect(headers).toEqual(["", "Ứng viên", "Vòng tuyển dụng", "Vòng phỏng vấn", "Độ phù hợp", "Kinh nghiệm", "Nguồn"]);
    expect(headers).not.toContain("Hoạt động gần nhất");
    const overview = screen.getByLabelText("Tổng quan ứng viên");
    expect(overview.previousElementSibling?.contains(table)).toBe(true);
    fireEvent.click(candidate);
    expect((await screen.findByLabelText("Chi tiết ứng viên")).textContent).toContain("Ada");
  });

  it("shows authoritative Interview and Offer counts immediately while the candidate rows load", async () => {
    const scopedJob = { ...job, metrics: { total_candidates: 2, new_count: 0, screening_count: 0,
      interview_count: 2, offer_count: 1, hired_count: 0, rejected_count: 0, source_summary: [] } };
    const interview = application("Ada", "INTERVIEW");
    const offer = application("Lin", "INTERVIEW");
    const board = Promise.withResolvers<{ data: { applications: unknown[] } }>();
    api.list.mockResolvedValue({ applications: [interview, offer] });
    api.invoke.mockReturnValue(board.promise);

    render(<ApplicationPipeline job={scopedJob} onSessionLost={vi.fn()} canViewOffers />);
    const interviewStage = screen.getByRole("button", { name: "Lọc ứng viên theo vòng Phỏng vấn" });
    const offerStage = screen.getByRole("button", { name: "Lọc ứng viên theo vòng Offer" });
    expect(interviewStage.querySelector("strong")?.textContent).toBe("1");
    expect(offerStage.querySelector("strong")?.textContent).toBe("1");
    expect(interviewStage.getAttribute("aria-busy")).toBeNull();
    expect(offerStage.getAttribute("aria-busy")).toBeNull();
    expect(screen.getByText("Đang tải ứng viên…")).toBeTruthy();

    await waitFor(() => expect(api.invoke).toHaveBeenCalledWith("offers", { body: { action: "board", job_id: job.id } }));
    await act(async () => board.resolve({ data: { applications: [
      { application_id: offer.application_id, offer_status: "READY", application: { ...offer, stage: "OFFER" } },
    ] } }));

    expect(interviewStage.querySelector("strong")?.textContent).toBe("1");
    expect(offerStage.querySelector("strong")?.textContent).toBe("1");
    const offerRow = screen.getByRole("row", { name: /Lin/ });
    expect(within(offerRow).getByRole("cell", { name: "Offer" })).toBeTruthy();

    api.search.mockResolvedValue({ applications: [offer] });
    fireEvent.change(screen.getByRole("textbox", { name: "Tìm ứng viên trong vị trí này" }), {
      target: { value: "lin@example.test" },
    });
    await waitFor(() => expect(api.search).toHaveBeenCalled());
    const matchedRow = await screen.findByRole("row", { name: /Lin/ });
    expect(within(matchedRow).getByRole("cell", { name: "Offer" })).toBeTruthy();
    expect(screen.queryByRole("row", { name: /Ada/ })).toBeNull();
  });

  it("keeps server totals visible when loading the Offer candidate rows fails", async () => {
    const scopedJob = { ...job, metrics: { total_candidates: 2, new_count: 1, screening_count: 0,
      interview_count: 1, offer_count: 0, hired_count: 0, rejected_count: 0, source_summary: [] } };
    api.list.mockResolvedValue({ applications: [application("Lin", "INTERVIEW"), application("Sam")] });
    api.invoke.mockResolvedValueOnce({ data: { error: "Offer connection failed" } });
    api.invoke.mockResolvedValueOnce({ data: { applications: [] } });

    render(<ApplicationPipeline job={scopedJob} onSessionLost={vi.fn()} canViewOffers />);
    const error = await screen.findByRole("alert");
    expect(error.textContent).toContain("Offer connection failed");
    const interviewStage = screen.getByRole("button", { name: "Lọc ứng viên theo vòng Phỏng vấn" });
    const offerStage = screen.getByRole("button", { name: "Lọc ứng viên theo vòng Offer" });
    expect(interviewStage.querySelector("strong")?.textContent).toBe("1");
    expect(offerStage.querySelector("strong")?.textContent).toBe("0");
    expect(screen.queryByRole("row", { name: /Lin/ })).toBeNull();
    expect(screen.getByRole("row", { name: /Sam/ })).toBeTruthy();

    fireEvent.click(within(error).getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("row", { name: /Lin/ })).toBeTruthy();
    expect(interviewStage.querySelector("strong")?.textContent).toBe("1");
    expect(offerStage.querySelector("strong")?.textContent).toBe("0");
  });

  it("moves an interview candidate to the Offer lane before a proposal exists", async () => {
    let moved = false;
    api.list.mockResolvedValue({ applications: [application("Ada", "INTERVIEW")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue(detail("Ada", "INTERVIEW"));
    api.invoke.mockImplementation(async (name, { body }) => {
      if (name === "offers") return { data: { applications: moved
        ? [{ offer_status: "READY", application_id: "Ada", application: application("Ada", "OFFER") }]
        : [] } };
      if (name === "offer-workflow" && body.action === "move_to_offer") {
        moved = true;
        return { data: { result: { application_id: "Ada", changed: true } } };
      }
      return { data: { feedback: [] } };
    });
    render(<ApplicationPipeline job={job} onSessionLost={vi.fn()} canManageApplications canViewOffers />);
    await selectCandidate();
    chooseStage("Chuyển sang Offer");
    await waitFor(() => expect(api.invoke).toHaveBeenCalledWith("offer-workflow", {
      body: { action: "move_to_offer", application_id: "Ada", request_id: requestId },
    }));
    await waitFor(() => expect(within(screen.getByRole("table")).getByRole("cell", { name: "Offer" })).toBeTruthy());
  });

  it("keeps the stage summary and empty message for a Job without applications", async () => {
    api.list.mockResolvedValue({ applications: [], limit: 25, offset: 0 });
    renderPipeline();
    await screen.findByText("Chưa có ứng viên");
    expect(screen.getByRole("group", { name: "Số hồ sơ theo giai đoạn" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Giai đoạn SCREEN" })).toBeNull();
  });

  it("shows forbidden access and does not pretend no applications exist", async () => {
    api.list.mockRejectedValue(new ApiError("Không có quyền", 403));
    renderPipeline();
    expect((await screen.findByRole("alert")).textContent).toContain("Không có quyền");
    expect(screen.queryByText("Chưa có ứng viên")).toBeNull();
  });

  it("lets assigned reviewers open Profile, CV and shared notes while restricting stage and Offer actions", async () => {
    const teamNote = { id: "team-note", body: "TA has reviewed the CV", visibility: "SHARED", author_name: "TA",
      created_at: "2026-11-24T10:00:00Z", can_manage: false };
    const recommendation = { ...teamNote, id: requestId, body: "Đề xuất phỏng vấn kỹ thuật", author_name: "Interviewer", can_manage: true };
    api.list.mockResolvedValue({ applications: [application("Ada", "SCREEN")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue(detail("Ada", "SCREEN"));
    api.notes.mockImplementation(async (_jobId, _applicationId, _beforeId, scope) => ({ notes: scope === "SHARED" ? [teamNote] : [] }));
    api.addNote.mockResolvedValue(recommendation);
    api.profile.mockResolvedValue({ candidate: { id: "candidate-Ada", email: "ada@example.test" },
      documents: [{ drive_file_id: "test-cv", drive_url: "https://drive.google.com/file/d/test-cv/view", original_name: "Test CV.pdf" }] });
    renderPipeline(false, "assigned-interviewer");
    await selectCandidate();
    expect(screen.getByRole("status").textContent).toContain("có thể chuyển ứng viên giữa các vòng");
    expect(screen.queryByRole("button", { name: /Thao tác$/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sửa ứng viên" })).toBeNull();
    expect(within(screen.getByRole("group", { name: "Số hồ sơ theo giai đoạn" })).queryByRole("button", { name: /Offer/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hồ sơ" }));
    expect(await screen.findByText("ada@example.test")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Xem CV: Test CV.pdf" })).toBeTruthy();
    expect(api.profile).toHaveBeenCalledWith("candidate-Ada", job.id);
    fireEvent.click(screen.getByRole("button", { name: "Ghi chú" }));
    expect(await screen.findByText(teamNote.body)).toBeTruthy();
    expect(api.notes).toHaveBeenLastCalledWith(job.id, "Ada", undefined, "SHARED");
    expect(screen.getByRole("button", { name: "Thêm ghi chú" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mở rộng Snapshot" }));
    const expanded = within(screen.getByRole("region", { name: "Chi tiết hồ sơ" }));
    fireEvent.click(await expanded.findByRole("button", { name: "Thêm ghi chú" }));
    fireEvent.change(expanded.getByLabelText("Ghi chú mới"), { target: { value: recommendation.body } });
    fireEvent.click(expanded.getByRole("button", { name: "Lưu ghi chú" }));
    expect(await expanded.findByText(recommendation.body)).toBeTruthy();
    expect(api.addNote).toHaveBeenCalledWith(job.id, "Ada", requestId, recommendation.body, "SHARED");
    fireEvent.click(expanded.getByRole("radio", { name: "Chỉ mình tôi" }));
    expect(await expanded.findByText("Chưa có ghi chú.")).toBeTruthy();
    expect(api.notes).toHaveBeenLastCalledWith(job.id, "Ada", undefined, "PRIVATE");
    expect(expanded.getByRole("button", { name: "Thêm ghi chú" })).toBeTruthy();
  });

  it("keeps Overview for matching and shows candidate details and CV only in Profile", async () => {
    api.list.mockResolvedValue({ applications: [application("Ada")] });
    api.detail.mockResolvedValue(detail("Ada"));
    api.profile.mockResolvedValue({
      candidate: { id: "candidate-Ada", email: "ada@example.test", location: "HCMC", current_title: "Test Engineer", current_company: "Test Company", total_experience_years: 0 },
      documents: [{ drive_file_id: "test_cv_file", drive_url: "https://drive.google.com/file/d/test_cv_file/view", original_name: "Test CV.pdf", created_at: "2026-11-24T10:00:00Z" }],
    });
    renderPipeline();
    await selectCandidate();
    const overview = within(screen.getByLabelText("Chi tiết ứng viên"));
    const tabs = within(overview.getByRole("navigation", { name: "Thông tin ứng viên" }));
    expect(tabs.getAllByRole("button").map((button) => button.textContent)).toEqual(["Tổng quan", "Hồ sơ", "Feedback", "Ghi chú"]);
    expect(await overview.findByRole("heading", { name: "Phân tích độ phù hợp bằng AI" })).toBeTruthy();
    expect(await overview.findByText("Hồ sơ này chưa có đánh giá AI.")).toBeTruthy();
    expect(overview.queryByText("Test Engineer")).toBeNull();
    expect(overview.queryByText("ada@example.test")).toBeNull();
    expect(api.profile).not.toHaveBeenCalled();
    fireEvent.click(tabs.getByRole("button", { name: "Feedback" }));
    expect(await overview.findByRole("heading", { name: "Các vòng phỏng vấn" })).toBeTruthy();
    fireEvent.click(tabs.getByRole("button", { name: "Hồ sơ" }));
    expect(await screen.findByText("ada@example.test")).toBeTruthy();
    expect(screen.getByText("Test Company")).toBeTruthy();
    expect(screen.getByText("0 năm", { selector: "dd" })).toBeTruthy();
    expect(screen.getByText("HCMC")).toBeTruthy();
    expect(overview.getAllByRole("term").map((item) => item.textContent)).toEqual([
      "Email", "Số điện thoại", "Địa điểm", "Vị trí hiện tại", "Công ty hiện tại", "Cấp bậc", "Kinh nghiệm",
    ]);
    expect(screen.getByRole("link", { name: "Xem CV: Test CV.pdf" }).getAttribute("href")).toBe("https://drive.google.com/file/d/test_cv_file/view");
    expect(screen.queryByRole("heading", { name: "Các vòng phỏng vấn" })).toBeNull();
    expect(api.profile).toHaveBeenCalledTimes(1);
  });

  it("adds a Job-scoped note and reuses the request ID after a network error", async () => {
    const newNote = { id: requestId, body: "Gọi lại vào thứ Sáu", author_name: "TEST Recruiter", created_at: "2026-11-24T10:00:00Z" };
    api.list.mockResolvedValue({ applications: [application("Ada")] });
    api.detail.mockResolvedValue(detail("Ada"));
    api.notes.mockResolvedValue({ notes: [] });
    api.addNote.mockRejectedValueOnce(new Error("Mạng lỗi")).mockResolvedValueOnce(newNote);
    renderPipeline();
    await selectCandidate();
    fireEvent.click(screen.getByRole("button", { name: "Ghi chú" }));
    expect(await screen.findByText("Chưa có ghi chú.")).toBeTruthy();
    expect(api.notes).toHaveBeenCalledWith(job.id, "Ada", undefined, "SHARED");
    fireEvent.click(screen.getByRole("button", { name: "Thêm ghi chú" }));
    fireEvent.change(screen.getByLabelText("Ghi chú mới"), { target: { value: "  Gọi lại vào thứ Sáu  " } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu ghi chú" }));
    await screen.findByText("Mạng lỗi");
    fireEvent.click(screen.getByRole("button", { name: "Lưu ghi chú" }));
    expect(await screen.findByText(newNote.body)).toBeTruthy();
    expect(screen.getByText(/TEST Recruiter/)).toBeTruthy();
    expect(api.addNote.mock.calls).toEqual([[job.id, "Ada", requestId, newNote.body, "SHARED"], [job.id, "Ada", requestId, newNote.body, "SHARED"]]);
  });

  it("shows the current round and status in the table, using the same scheduled and completed rounds as the sidebar", async () => {
    const applicants = ["Ada", "Lin", "Min", "Sam"];
    api.list.mockResolvedValue({ applications: applicants.map((name) => application(name, "INTERVIEW")) });
    api.detail.mockResolvedValue(detail("Ada", "INTERVIEW"));
    api.rounds.mockResolvedValue(new Map([
      ["Ada", { application_id: "Ada", round_number: 2, interview_status: "SCHEDULED" }],
      ["Lin", { application_id: "Lin", round_number: 1, interview_status: "SCHEDULED" }],
      ["Min", { application_id: "Min", round_number: 1, interview_status: "COMPLETED" }],
    ]));
    api.worklist.mockImplementation(async (status, _limit, _offset, id) => status === "SCHEDULED" ? [
      { id: `${id}-scheduled`, application_id: id, job_id: job.id, round_number: id === "Ada" ? 2 : 1, status: "SCHEDULED", starts_at: "2026-11-20T17:30:00Z", timezone: "Etc/GMT-7", interview_type: "FINAL" },
      { id: "cancelled", status: "CANCELLED", starts_at: "2026-11-20T09:00:00Z", participants: [{ display_name: "Cancelled only" }] },
    ] : id === "Ada" ? [
      { id: "completed", application_id: id, job_id: job.id, round_number: 1, participants: [], status: "COMPLETED", starts_at: "2026-11-20T10:00:00Z", timezone: "Etc/GMT-7", interview_type: "INTERVIEW" },
    ] : []);
    renderPipeline();
    await selectCandidate();
    expect(api.rounds).toHaveBeenCalledWith(job.id, applicants);
    const roundCell = (name: string) => within(screen.getByRole("row", { name: new RegExp(name) })).getAllByRole("cell")[3];
    expect(within(roundCell("Ada")).getByText("Vòng 2")).toBeTruthy();
    expect(within(roundCell("Ada")).getByText("Đã lên lịch")).toBeTruthy();
    expect(within(roundCell("Lin")).getByText("Vòng 1")).toBeTruthy();
    expect(within(roundCell("Lin")).getByText("Đã lên lịch")).toBeTruthy();
    expect(within(roundCell("Min")).getByText("Đã hoàn tất")).toBeTruthy();
    expect(roundCell("Sam").textContent?.trim()).toBe("—");
    fireEvent.click(screen.getByRole("button", { name: "Feedback" }));
    const progress = screen.getByRole("region", { name: "Các vòng phỏng vấn" });
    await within(progress).findByText("Vòng 2 · Phỏng vấn cuối");
    const rounds = within(progress).getAllByRole("article");
    expect(rounds).toHaveLength(2);
    expect(rounds[0].textContent).toContain("Đã lên lịch");
    expect(rounds[1].textContent).toContain("Đã hoàn tất");
    expect(within(progress).queryByText("Cancelled only")).toBeNull();
    expect(api.worklist.mock.calls).toEqual([["SCHEDULED", 100, 0, "Ada"], ["COMPLETED", 100, 0, "Ada"]]);

    api.detail.mockResolvedValue(detail("Lin", "INTERVIEW"));
    await selectCandidate("Lin");
    fireEvent.click(screen.getByRole("button", { name: "Feedback" }));
    expect(await screen.findByText("Vòng 1 · Phỏng vấn cuối")).toBeTruthy();
  });

  it.each([0, 1])("opens the real Round 3 from Overview and Feedback with %i submitted reviews", async (feedbackCount) => {
    const round = {
      id: "completed-3", application_id: "Ada", job_id: job.id, round_number: 3,
      starts_at: "2026-11-29T12:00:00Z", interview_type: "INTERVIEW", status: "COMPLETED",
      job_title: job.title, candidate_name: "Ada", is_participant: true, feedback_submitted: false,
      feedback_count: feedbackCount, participants: [{ id: "reviewer", display_name: "Linh", role: "INTERVIEWER" }],
    };
    const reviews = feedbackCount ? [{
      id: "review-1", interview_id: round.id, interviewer_id: "reviewer", interviewer_name: "Linh",
      score: 3, recommendation: "YES", summary: "Check RTOS",
    }] : [];
    api.list.mockResolvedValue({ applications: [application("Ada", "INTERVIEW")] });
    api.detail.mockResolvedValue(detail("Ada", "INTERVIEW"));
    api.worklist.mockImplementation(async (status) => status === "COMPLETED" ? [round] : []);
    api.feedback.mockResolvedValue(reviews);
    api.invoke.mockResolvedValue({ data: { feedback: reviews } });
    renderPipeline(false, "hm");
    await selectCandidate();
    expect(await screen.findByRole("heading", { name: "Phân tích độ phù hợp bằng AI" })).toBeTruthy();
    expect(await screen.findByText("Vòng 3 · Phỏng vấn")).toBeTruthy();
    if (feedbackCount) {
      expect(await screen.findByText("Người gửi Linh · Người phỏng vấn")).toBeTruthy();
      expect(screen.getByText("Đã có feedback")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Xem feedback" }));
      const dialog = within(screen.getByRole("dialog", { name: "Feedback phỏng vấn" }));
      expect(await dialog.findByText("Check RTOS")).toBeTruthy();
      expect(dialog.queryByRole("button", { name: "Gửi feedback" })).toBeNull();
      fireEvent.click(dialog.getByRole("button", { name: "Đóng chi tiết" }));
      fireEvent.click(screen.getByRole("button", { name: "Thêm feedback của tôi" }));
    } else {
      expect(screen.getByText("Chờ feedback")).toBeTruthy();
      expect(screen.getByText("Chưa có ai gửi feedback.")).toBeTruthy();
      fireEvent.click(await screen.findByRole("button", { name: "Viết feedback" }));
    }
    const dialog = within(screen.getByRole("dialog", { name: "Gửi feedback phỏng vấn" }));
    expect(dialog.getByText(/Vòng 3 · Phỏng vấn/)).toBeTruthy();
    await waitFor(() => expect(dialog.getByRole<HTMLButtonElement>("button", { name: "Gửi feedback" }).disabled).toBe(false));
    fireEvent.click(dialog.getByRole("button", { name: "Hủy" }));
    fireEvent.click(screen.getByRole("button", { name: "Feedback" }));
    const rounds = within(await screen.findByRole("region", { name: "Các vòng phỏng vấn" }));
    const row = within(rounds.getByRole("article"));
    expect(row.getByText("Vòng 3 · Phỏng vấn")).toBeTruthy();
    if (feedbackCount) {
      expect(await row.findByText("Người gửi Linh")).toBeTruthy();
      expect(row.queryByText("Đã có feedback")).toBeNull();
      expect(row.getByRole("button", { name: "Thêm feedback của tôi" })).toBeTruthy();
      fireEvent.click(row.getByRole("button", { name: "Xem feedback" }));
      expect(await screen.findByText("Check RTOS")).toBeTruthy();
    } else {
      expect(row.getByText("Chờ feedback")).toBeTruthy();
      fireEvent.click(row.getByRole("button", { name: "Viết feedback" }));
      expect(dialog.getByText(/Vòng 3 · Phỏng vấn/)).toBeTruthy();
    }
    expect(api.invoke.mock.calls.every(([, arg]) => arg.body.interview_id === round.id)).toBe(true);
  });

  it("shows an existing screening brief as a regular shared note in both views and keeps private notes separate", async () => {
    const note = { id: requestId, body: "Phone Screen\n\nVerify RTOS", visibility: "SHARED", author_name: "Linh", created_at: "2026-11-24T10:00:00Z" };
    api.list.mockResolvedValue({ applications: [application("Ada")] });
    api.detail.mockResolvedValue(detail("Ada"));
    api.notes.mockImplementation(async (_jobId, _applicationId, _cursor, scope) => ({ notes: scope === "SHARED" ? [note] : [] }));
    renderPipeline();
    await selectCandidate();
    fireEvent.click(screen.getByRole("button", { name: "Ghi chú" }));
    expect(await screen.findByText("Verify RTOS")).toBeTruthy();
    expect(screen.queryByText(/Phone Screen/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Thêm tóm tắt sơ vấn" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mở rộng Snapshot" }));
    const expanded = within(screen.getByRole("region", { name: "Chi tiết hồ sơ" }));
    expect(expanded.getByText("Verify RTOS")).toBeTruthy();
    expect(expanded.queryByText(/Phone Screen/)).toBeNull();
    expect(expanded.getByRole("button", { name: "Thêm ghi chú" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Chỉ mình tôi" }));
    expect(screen.queryByText("Verify RTOS")).toBeNull();
    await waitFor(() => expect(api.notes).toHaveBeenLastCalledWith(job.id, "Ada", undefined, "PRIVATE"));
  });

  it("edits and confirms deletion of the user's own note across both views", async () => {
    const original = { id: requestId, body: "My note", visibility: "SHARED", author_name: "Linh",
      created_at: "2026-11-24T10:00:00Z", updated_at: null, can_manage: true };
    const other = { ...original, id: "another-note", body: "Other person's note", can_manage: false };
    const revised = { ...original, body: "Updated note", updated_at: "2026-12-01T08:00:00Z" };
    api.list.mockResolvedValue({ applications: [application("Ada")] });
    api.detail.mockResolvedValue(detail("Ada"));
    api.notes.mockResolvedValue({ notes: [original, other] });
    api.editNote.mockResolvedValue(revised);
    api.deleteNote.mockResolvedValue(undefined);
    renderPipeline();
    await selectCandidate();
    fireEvent.click(screen.getByRole("button", { name: "Ghi chú" }));

    const ownRow = within((await screen.findByText("My note")).closest("li")!);
    const otherRow = within(screen.getByText("Other person's note").closest("li")!);
    expect(otherRow.queryByRole("button", { name: "Sửa" })).toBeNull();
    expect(otherRow.queryByRole("button", { name: "Xóa" })).toBeNull();
    fireEvent.click(ownRow.getByRole("button", { name: "Sửa" }));
    expect(ownRow.getByRole<HTMLInputElement>("textbox").value).toBe("My note");
    fireEvent.change(ownRow.getByRole("textbox"), { target: { value: "Updated note" } });
    fireEvent.click(ownRow.getByRole("button", { name: "Lưu ghi chú" }));
    await ownRow.findByText("Updated note");
    expect(api.editNote).toHaveBeenCalledWith(job.id, "Ada", original, revised.body);
    api.notes.mockResolvedValue({ notes: [revised, other] });

    fireEvent.click(screen.getByRole("button", { name: "Mở rộng Snapshot" }));
    const expanded = within(screen.getByRole("region", { name: "Chi tiết hồ sơ" }));
    await expanded.findByText("Updated note");
    fireEvent.click(expanded.getByRole("button", { name: "Xóa" }));
    expect(expanded.getByText("Xóa ghi chú này?")).toBeTruthy();
    fireEvent.click(expanded.getByRole("button", { name: "Hủy" }));
    expect(api.deleteNote).not.toHaveBeenCalled();
    fireEvent.click(expanded.getByRole("button", { name: "Xóa" }));
    fireEvent.click(expanded.getByRole("button", { name: "Xóa ghi chú" }));
    await expanded.findByText("Đã xóa ghi chú.");
    expect(api.deleteNote).toHaveBeenCalledWith(job.id, "Ada", revised);
    expect(expanded.queryByText("Updated note")).toBeNull();
    expect(expanded.getByText("Other person's note")).toBeTruthy();
  });

  it("opens the four-tab Application Details from the active Snapshot tab and restores the same Pipeline selection", async () => {
    api.list.mockResolvedValue({ applications: [application("Ada", "INTERVIEW"), application("Lin", "INTERVIEW")] });
    api.detail.mockResolvedValue(detail("Ada", "INTERVIEW"));
    api.profile.mockResolvedValue({
      candidate: { id: "candidate-Ada", email: "ada@example.test" }, applications: [],
      documents: [{ drive_file_id: "test-file", original_name: "Ada.pdf", drive_url: "https://drive.google.com/file/d/test-file/view?resourcekey=example" }],
    });
    api.notes.mockResolvedValue({ notes: [] });
    renderPipeline(true, "assigned-ta");
    await selectCandidate();
    fireEvent.click(screen.getByRole("button", { name: "Hồ sơ" }));
    await screen.findByText("ada@example.test");
    fireEvent.click(screen.getByRole("button", { name: "Mở rộng Snapshot" }));
    const page = within(screen.getByRole("region", { name: "Chi tiết hồ sơ" }));
    expect(page.getByRole("heading", { level: 1, name: "Ada" })).toBe(document.activeElement);
    expect(page.getByRole("button", { name: "Hồ sơ", current: "page" })).toBeTruthy();
    expect(page.getByTitle("Xem trước CV: Ada.pdf").getAttribute("src")).toBe("https://drive.google.com/file/d/test-file/preview?resourcekey=example");
    expect(page.getByRole("link", { name: "Xem CV: Ada.pdf" }).getAttribute("href")).toContain("/view?");
    expect(screen.queryByRole("heading", { name: /Tiến độ tuyển dụng/ })).toBeNull();
    expect(page.getByRole("navigation").getElementsByTagName("button")).toHaveLength(4);

    fireEvent.click(page.getByRole("button", { name: "Tổng quan" }));
    expect(page.getByRole("heading", { name: "Phân tích độ phù hợp bằng AI" })).toBeTruthy();
    expect(await page.findByText("Hồ sơ này chưa có đánh giá AI.")).toBeTruthy();
    expect(page.queryByTitle("Xem trước CV: Ada.pdf")).toBeNull();
    fireEvent.click(page.getByRole("button", { name: "Feedback" }));
    await page.findByText("Chưa có buổi phỏng vấn được lên lịch hoặc hoàn tất.");
    fireEvent.click(page.getByRole("button", { name: "Ghi chú" }));
    await page.findByRole("button", { name: "Thêm ghi chú" });
    fireEvent.click(page.getByRole("radio", { name: "Chỉ mình tôi" }));
    await waitFor(() => expect(api.notes).toHaveBeenLastCalledWith(job.id, "Ada", undefined, "PRIVATE"));
    fireEvent.click(page.getByRole("button", { name: "Quay lại Pipeline" }));
    const snapshot = within(screen.getByLabelText("Chi tiết ứng viên"));
    expect(snapshot.getByRole("heading", { name: "Ada" })).toBeTruthy();
    expect(snapshot.getByRole("button", { name: "Ghi chú", current: "page" })).toBeTruthy();
    expect(snapshot.getByRole("button", { name: "Mở rộng Snapshot" })).toBe(document.activeElement);
    expect(screen.queryByRole("region", { name: "Chi tiết hồ sơ" })).toBeNull();
    expect(api.detail).toHaveBeenCalledTimes(1);
    expect(api.detail).toHaveBeenCalledWith(job.id, "Ada");
  });

  it.each([
    { name: "assigned interviewer", participant: true, manage: false, denied: false },
    { name: "assigned TA", participant: false, manage: true, denied: false },
    { name: "reader denied by the API", participant: false, manage: false, denied: true },
  ])("honors the existing round feedback permission for $name in Application Details", async ({ participant, manage, denied }) => {
    const rounds = [1, 2].map((number) => ({
      id: `round-${number}`, application_id: "Ada", job_id: job.id, round_number: number,
      starts_at: `2026-11-2${number}T12:00:00Z`, interview_type: "INTERVIEW", status: "COMPLETED",
      job_title: job.title, candidate_name: "Ada", is_participant: participant, feedback_submitted: participant && number === 2,
      feedback_count: 1, participants: [{ id: "peer", display_name: "Linh", role: "INTERVIEWER" }],
    }));
    const review = (id: string) => ({
      id: `review-${id}`, interview_id: id, interviewer_id: "peer", interviewer_name: "Linh",
      score: 4, recommendation: "YES", summary: `Summary ${id}`,
    });
    api.list.mockResolvedValue({ applications: [application("Ada", "INTERVIEW")] });
    api.detail.mockResolvedValue(detail("Ada", "INTERVIEW"));
    api.worklist.mockImplementation(async (status) => status === "COMPLETED" ? rounds : []);
    api.feedback.mockImplementation(async (id: string) => {
      if (denied) throw new ApiError("Forbidden", 403);
      return [review(id), review(id === "round-1" ? "round-2" : "round-1")];
    });
    renderPipeline(manage, "viewer");
    await selectCandidate();
    fireEvent.click(screen.getByRole("button", { name: "Feedback" }));
    fireEvent.click(screen.getByRole("button", { name: "Mở rộng Snapshot" }));
    const page = within(screen.getByRole("region", { name: "Chi tiết hồ sơ" }));
    expect(page.getByRole("button", { name: "Feedback", current: "page" })).toBeTruthy();
    if (denied) {
      expect(await page.findByText("Bạn không có quyền xem feedback của vòng này.")).toBeTruthy();
      expect(page.queryByText(/Summary round-/)).toBeNull();
      expect(page.queryByRole("button", { name: "Thêm feedback của tôi" })).toBeNull();
      return;
    }
    await page.findByText("Summary round-2");
    expect(page.queryByRole("button", { name: "Thêm feedback của tôi" })).toBeNull();
    fireEvent.click(page.getByRole("button", { name: /Vòng 1 · Phỏng vấn/ }));
    await page.findByText("Summary round-1");
    expect(page.queryByText("Summary round-2")).toBeNull();
    expect(page.getByText("4/5")).toBeTruthy();
    if (participant) {
      fireEvent.click(page.getByRole("button", { name: "Thêm feedback của tôi" }));
      expect(within(screen.getByRole("dialog", { name: "Gửi feedback phỏng vấn" })).getByText(/Vòng 1 · Phỏng vấn/)).toBeTruthy();
      expect(api.invoke.mock.calls.every(([, arg]) => arg.body.interview_id === "round-1")).toBe(true);
    } else {
      expect(page.queryByRole("button", { name: "Thêm feedback của tôi" })).toBeNull();
    }
  });

  it("prefills and saves the selected candidate while reloading the application list", async () => {
    const version = "2026-11-20T10:00:00Z";
    api.list.mockResolvedValueOnce({ applications: [application("Ada")] })
      .mockResolvedValueOnce({ applications: [{ ...application("Ada"), candidate_name: "Ada Nguyen" }] });
    api.detail.mockResolvedValue(detail("Ada"));
    api.profile.mockResolvedValue({ candidate: { id: "candidate-Ada", full_name: "Ada", email: "ada@example.test", updated_at: version }, documents: [], applications: [] });
    api.saveProfile.mockResolvedValue({ candidate_id: "candidate-Ada", full_name: "Ada Nguyen" });
    renderPipeline();
    await selectCandidate();
    fireEvent.click(await screen.findByRole("button", { name: /^Thao tác/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Sửa ứng viên/ }));
    const input = await screen.findByDisplayValue("Ada");
    fireEvent.change(input, { target: { value: "Ada Nguyen" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await screen.findByText("Đã lưu hồ sơ ứng viên.");
    expect(api.saveProfile).toHaveBeenCalledWith(job.id, "Ada", version, {
      full_name: "Ada Nguyen", email: "ada@example.test", phone: "", current_title: "", current_company: "",
    });
    expect(await screen.findByRole("button", { name: "Ada Nguyen" })).toBeTruthy();
  });

  it("moves NEW to SCREEN through confirmed button and guarded backend action", async () => {
    api.list.mockResolvedValue({ applications: [application("Ada")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue(detail("Ada"));
    api.screen.mockResolvedValue({ application: { application_id: "Ada", changed: true } });
    renderPipeline();
    await selectCandidate();
    chooseStage("Chuyển sang Sơ loại");
    await waitFor(() => expect(api.screen).toHaveBeenCalledWith("Ada", requestId));
    expect(confirmMock).toHaveBeenCalledWith("Chuyển Ada sang Sơ loại?");
  });

  it("moves SCREEN back to NEW through the explicit button", async () => {
    api.list.mockResolvedValue({ applications: [application("Ada", "SCREEN")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue(detail("Ada", "SCREEN"));
    api.back.mockResolvedValue({ application: { application_id: "Ada", changed: true } });
    renderPipeline();
    await selectCandidate();
    chooseStage("Chuyển về Mới ứng tuyển");
    await waitFor(() => expect(api.back).toHaveBeenCalledWith("Ada", "NEW", requestId));
    expect(confirmMock).toHaveBeenCalledWith("Chuyển Ada về Mới ứng tuyển?");
  });

  it("moves SCREEN to INTERVIEW via the existing workflow API", async () => {
    api.list.mockResolvedValue({ applications: [application("Ada", "SCREEN")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue(detail("Ada", "SCREEN"));
    api.interview.mockResolvedValue({ application: { application_id: "Ada", changed: true } });
    renderPipeline();
    await selectCandidate();
    chooseStage("Chuyển sang Phỏng vấn");
    await waitFor(() => expect(api.interview).toHaveBeenCalledWith("Ada", requestId));
    expect(confirmMock).toHaveBeenCalledWith("Chuyển Ada sang Phỏng vấn?");
  });

  it("moves INTERVIEW back to SCREEN via the existing workflow API", async () => {
    api.list.mockResolvedValue({ applications: [application("Ada", "INTERVIEW")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue(detail("Ada", "INTERVIEW"));
    api.back.mockResolvedValue({ application: { application_id: "Ada", changed: true } });
    renderPipeline();
    await selectCandidate();
    chooseStage("Chuyển về Sơ loại");
    await waitFor(() => expect(api.back).toHaveBeenCalledWith("Ada", "SCREEN", requestId));
    expect(confirmMock).toHaveBeenCalledWith("Chuyển Ada về Sơ loại?");
  });

  it("does not mutate stage when the recruiter cancels confirmation", async () => {
    api.list.mockResolvedValue({ applications: [application("Ada")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue(detail("Ada"));
    confirmMock.mockReturnValue(false);
    renderPipeline();
    await selectCandidate();
    chooseStage("Chuyển sang Sơ loại");
    expect(api.screen).not.toHaveBeenCalled();
  });

  it("clears scoped data and retries when stage access is revoked", async () => {
    api.list.mockResolvedValue({ applications: [application("Ada")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue(detail("Ada"));
    api.screen.mockRejectedValue(new ApiError("Denied", 403));
    renderPipeline();
    await selectCandidate();
    chooseStage("Chuyển sang Sơ loại");
    expect((await screen.findByRole("alert")).textContent).toContain("Không có quyền");
    expect(screen.queryByRole("button", { name: "Ada" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Thử lại chuyển SCREEN" })).toBeNull();
  });

  it("reuses the original idempotency request_id for retries after a network failure", async () => {
    api.list.mockResolvedValue({ applications: [application("Ada")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue(detail("Ada"));
    api.screen.mockRejectedValueOnce(new Error("Mạng lỗi")).mockResolvedValue({ application: application("Ada") });
    renderPipeline();
    await selectCandidate();
    chooseStage("Chuyển sang Sơ loại");
    await screen.findByText("Mạng lỗi");
    fireEvent.click(screen.getByRole("button", { name: "Gửi lại yêu cầu: Sơ loại" }));
    await waitFor(() => expect(api.screen).toHaveBeenCalledTimes(2));
    expect(api.screen.mock.calls[1]).toEqual(api.screen.mock.calls[0]);
    expect(randomUuidMock).toHaveBeenCalledTimes(1);
    expect(confirmMock).toHaveBeenCalledTimes(1);
  });

  it("does not let stale candidate detail override the newest selection", async () => {
    let resolveOld!: (value: ReturnType<typeof detail>) => void;
    api.list.mockResolvedValue({ applications: [application("Old"), application("New")], limit: 25, offset: 0 });
    api.detail.mockImplementation((_job: string, id: string) => id === "Old"
      ? new Promise((resolve) => { resolveOld = resolve; })
      : Promise.resolve(detail("New")));
    renderPipeline();
    fireEvent.click(await screen.findByRole("button", { name: "Old" }));
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    await waitFor(() => expect(screen.getByLabelText("Chi tiết ứng viên").textContent).toContain("New"));
    await act(async () => resolveOld(detail("Old")));
    expect(screen.getByLabelText("Chi tiết ứng viên").textContent).not.toContain("Old");
  });

  it("closes detail when a new search has no results", async () => {
    api.list.mockResolvedValue({ applications: [application("Ada")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue(detail("Ada"));
    api.search.mockResolvedValue({ applications: [], limit: 25, offset: 0 });
    renderPipeline();
    await selectCandidate();
    fireEvent.change(screen.getByRole("textbox", { name: "Tìm ứng viên trong vị trí này" }), {
      target: { value: "No matching candidate" },
    });
    await screen.findByText("Chưa có ứng viên");
    expect(screen.queryByLabelText("Chi tiết ứng viên")).toBeNull();
  });

  it("restores a selection stored on the retired Activity view to Overview", async () => {
    window.sessionStorage.setItem(`ats-v2:pipeline-view:${job.id}`, JSON.stringify({ applicationId: "Ada", tab: "activity" }));
    api.list.mockResolvedValue({ applications: [application("Ada")], limit: 25, offset: 0 });
    api.detail.mockResolvedValue({
      ...detail("Ada"),
      events: [{
        event_id: "event-1", actor_id: "actor-1", actor_display_name: "TEST ONLY Recruiter",
        event_type: "MOVED", from_stage: "NEW", to_stage: "SCREEN", created_at: "2026-01-01T00:00:00Z",
      }],
      matching_context: null,
    });
    renderPipeline(true, undefined, true);
    const snapshot = within(await screen.findByLabelText("Chi tiết ứng viên"));
    expect(await snapshot.findByRole("heading", { name: "Phân tích độ phù hợp bằng AI" })).toBeTruthy();
    expect(snapshot.getByRole("button", { name: "Tổng quan", current: "page" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Lịch sử" })).toBeNull();
    expect(screen.queryByText(/TEST ONLY Recruiter/)).toBeNull();
    fireEvent.click(await snapshot.findByRole("button", { name: /^Thao tác/ }));
    expect(snapshot.getByRole("menuitem", { name: /^Sửa ứng viên/ })).toBeTruthy();
    expect(snapshot.queryByRole("button", { name: "Hoạt động" })).toBeNull();
    expect(screen.queryByText("Matching context")).toBeNull();
  });
});
