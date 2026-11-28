import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import BoschInterviewTemplates from "../components/bosch-interview-templates";

const api = vi.hoisted(() => ({ applications: vi.fn(), candidate: vi.fn(), worklist: vi.fn(), calendarStatus: vi.fn(), templateOrder: vi.fn(), client: vi.fn() }));
vi.mock("../lib/applications", () => ({ listApplications: api.applications }));
vi.mock("../lib/candidates", () => ({ candidateProfile: api.candidate }));
vi.mock("../lib/interviews", () => ({ listInterviewWorklist: api.worklist, getCandidateCalendarInviteStatus: api.calendarStatus, sendCandidateCalendarInvite: vi.fn() }));
vi.mock("../lib/supabase", () => ({ ApiError: class ApiError extends Error { constructor(message: string, public status?: number) { super(message); } }, getClient: api.client }));

const application = { application_id: "00000000-0000-4000-8000-000000000001", candidate_id: "candidate-1", candidate_name: "Candidate A", stage: "INTERVIEW", status: "ACTIVE", source: null, created_at: "2026-11-19T00:00:00Z" };
const invitationTemplate = {
  id: "template-1", name: "Online interview", delivery_mode: "ONLINE", is_active: true, created_by: "user-1", updated_at: "2026-11-20T00:00:00Z",
  subject: "Interview for {{job_title}} on {{interview_date}}",
  body_text: "Dear {{candidate_name}}, {{interview_time}} at {{location}}. Join: {{meeting_link}}. Interviewers: {{interviewer_names}}. {{recruiter_name}}",
};
const bookedInterview = {
  id: "interview-1", application_id: application.application_id, job_id: "job-1", job_title: "Engineer", job_code: null,
  candidate_name: "Candidate A", interview_type: "INTERVIEW", status: "SCHEDULED", starts_at: "2026-11-30T03:00:00.000Z", ends_at: "2026-11-30T04:00:00.000Z",
  timezone: "Asia/Ho_Chi_Minh", location: "HCM Office", meeting_url: "https://meet.google.com/abc-defg-hij", can_manage: true, can_decide: false,
  is_participant: false, feedback_submitted: false, feedback_count: 0, participants: [{ id: "ta-1", display_name: "Interviewer A", role: "INTERVIEWER" }],
};

beforeEach(() => {
  vi.clearAllMocks();
  api.applications.mockResolvedValue({ applications: [application], limit: 100, offset: 0 });
  api.candidate.mockResolvedValue({ candidate: { email: "candidate@example.test" } });
  api.worklist.mockResolvedValue([bookedInterview]);
  api.calendarStatus.mockResolvedValue({ candidate_email: "candidate@example.test", calendar_organizer_email: "organizer@example.test", invited: false, sent: false, response_status: "NOT_INVITED" });
  api.templateOrder.mockResolvedValue({ data: [invitationTemplate], error: null });
  api.client.mockReturnValue({
    from: () => ({ select: () => ({ order: api.templateOrder }) }),
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { email: "ta@example.test" } }, error: null }) },
    functions: { invoke: vi.fn().mockResolvedValue({ data: { sender_email: "ta@example.test", ready: false, reason: "GMAIL_PERMISSION_REQUIRED" }, error: null }) },
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("fills invitation details from the selected candidate's booked Job interview and removes duplicate schedule fields", async () => {
  render(<BoschInterviewTemplates jobId="job-1" jobTitle="Engineer" initialApplication={null} onAccessLost={vi.fn()} />);
  const candidate = await screen.findByRole("combobox", { name: "Ứng viên" });
  fireEvent.change(candidate, { target: { value: application.application_id } });
  expect(await screen.findByText(/Lấy từ lịch nội bộ: 30 thg 11, 2026 · 10:00–11:00/)).toBeTruthy();
  await waitFor(() => expect(api.worklist).toHaveBeenCalledWith("SCHEDULED", 100, 0, application.application_id));
  fireEvent.change(screen.getByRole("combobox", { name: "Mẫu email" }), { target: { value: invitationTemplate.id } });
  const preview = await screen.findByRole("region", { name: "Xem trước email ứng viên" });
  expect(preview.textContent).toContain("HCM Office");
  expect(preview.textContent).toContain("https://meet.google.com/abc-defg-hij");
  expect(preview.textContent).toContain("Interviewer A");
  expect(screen.queryByLabelText("Ngày phỏng vấn")).toBeNull();
  expect(screen.queryByLabelText("Giờ phỏng vấn")).toBeNull();
  expect(screen.queryByLabelText("Địa điểm")).toBeNull();
  const openDraftButton = screen.getByRole("button", { name: "Mở Gmail của TA để gửi thư" });
  expect(openDraftButton.hasAttribute("disabled")).toBe(false);
  const openGmail = vi.spyOn(window, "open").mockImplementation(() => ({ opener: null } as unknown as Window));
  fireEvent.click(openDraftButton);
  expect(openGmail).toHaveBeenCalledTimes(1);
  const composeUrl = new URL(String(openGmail.mock.calls[0]?.[0]));
  expect(composeUrl.origin).toBe("https://mail.google.com");
  expect(composeUrl.searchParams.get("to")).toBe("candidate@example.test");
  expect(composeUrl.searchParams.get("authuser")).toBe("ta@example.test");
  expect(composeUrl.searchParams.get("su")).toContain("Engineer");
});

it("requires an internal booking before enabling a candidate Gmail draft", async () => {
  api.worklist.mockResolvedValue([]);
  render(<BoschInterviewTemplates jobId="job-1" jobTitle="Engineer" initialApplication={null} onAccessLost={vi.fn()} />);
  fireEvent.change(await screen.findByRole("combobox", { name: "Ứng viên" }), { target: { value: application.application_id } });
  expect(await screen.findByText(/Hãy đặt lịch nội bộ trước/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Mở Gmail của TA để gửi thư" }).hasAttribute("disabled")).toBe(true);
});
