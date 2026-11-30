import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import BoschInterviewTemplates from "../components/bosch-interview-templates";

const api = vi.hoisted(() => ({ applications: vi.fn(), candidate: vi.fn(), worklist: vi.fn(), calendarStatus: vi.fn(), sendInvite: vi.fn(), templateOrder: vi.fn(), insertTemplate: vi.fn(), client: vi.fn() }));
vi.mock("../lib/applications", () => ({ listApplications: api.applications }));
vi.mock("../lib/candidates", () => ({ candidateProfile: api.candidate }));
vi.mock("../lib/interviews", () => ({ listInterviewWorklist: api.worklist, getCandidateCalendarInviteStatus: api.calendarStatus, sendCandidateCalendarInvite: api.sendInvite }));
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
  api.sendInvite.mockResolvedValue({ candidate_email: "candidate@example.test", calendar_organizer_email: "organizer@example.test", invited: true, sent: true, response_status: "NEEDS_ACTION" });
  api.templateOrder.mockResolvedValue({ data: [invitationTemplate], error: null });
  api.client.mockReturnValue({
    from: () => ({ select: () => ({ order: api.templateOrder }), insert: api.insertTemplate }),
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1", email: "ta@example.test" } }, error: null }) },
    functions: { invoke: vi.fn().mockResolvedValue({ data: { sender_email: "ta@example.test", ready: false, reason: "GMAIL_PERMISSION_REQUIRED" }, error: null }) },
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("uses the booked interview and selected template in one candidate Calendar invitation", async () => {
  render(<BoschInterviewTemplates jobId="job-1" jobTitle="Engineer" initialApplication={null} onAccessLost={vi.fn()} />);
  fireEvent.change(await screen.findByRole("combobox", { name: "Ứng viên" }), { target: { value: application.application_id } });
  expect(await screen.findByText(/30 thg 11, 2026 · 10:00–11:00/)).toBeTruthy();
  await waitFor(() => expect(api.worklist).toHaveBeenCalledWith("SCHEDULED", 100, 0, application.application_id));
  fireEvent.change(screen.getByRole("combobox", { name: "Mẫu email" }), { target: { value: invitationTemplate.id } });
  await screen.findByText("Interview for Engineer on 30 thg 11, 2026");
  const preview = screen.getByRole("region", { name: "Xem trước lời mời Calendar cho ứng viên" });
  expect(preview.textContent).toContain("Candidate A <candidate@example.test>");
  expect(preview.textContent).toContain("HCM Office");
  expect(preview.textContent).toContain("https://meet.google.com/abc-defg-hij");
  expect(preview.textContent).toContain("Interviewer A");
  expect(screen.queryByLabelText("Ngày phỏng vấn")).toBeNull();
  expect(screen.queryByLabelText("Giờ phỏng vấn")).toBeNull();
  expect(screen.queryByLabelText("Địa điểm")).toBeNull();

  const sendButton = screen.getByRole("button", { name: "Gửi hoặc cập nhật lời mời" });
  expect(sendButton.hasAttribute("disabled")).toBe(false);
  fireEvent.click(sendButton);
  await waitFor(() => expect(api.sendInvite).toHaveBeenCalledWith("interview-1",
    "Interview for Engineer on 30 thg 11, 2026",
    expect.stringContaining("Dear Candidate A")));
  expect(await screen.findByText("Đang chờ ứng viên phản hồi")).toBeTruthy();
  expect(await screen.findByRole("button", { name: "Kiểm tra phản hồi ngay" })).toBeTruthy();
});

it("requires an internal booking before enabling a candidate Calendar invitation", async () => {
  api.worklist.mockResolvedValue([]);
  render(<BoschInterviewTemplates jobId="job-1" jobTitle="Engineer" initialApplication={null} onAccessLost={vi.fn()} />);
  fireEvent.change(await screen.findByRole("combobox", { name: "Ứng viên" }), { target: { value: application.application_id } });
  expect(await screen.findByText(/Chưa tìm thấy lịch phỏng vấn của ứng viên này/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Gửi hoặc cập nhật lời mời" }).hasAttribute("disabled")).toBe(true);
});

it("manages inactive templates independently of the sending dropdown", async () => {
  const inactive = { ...invitationTemplate, id: "inactive", name: "Old template", is_active: false };
  api.templateOrder.mockResolvedValue({ data: [invitationTemplate, inactive], error: null });
  render(<BoschInterviewTemplates jobId="job-1" jobTitle="Engineer" initialApplication={null} onAccessLost={vi.fn()} />);
  const composer = screen.getByRole("region", { name: "Soạn thư mời ứng viên" });
  const manager = within(composer).getByRole("combobox", { name: "Chọn mẫu để quản lý" });
  await within(manager).findByRole("option", { name: "Old template (Đã tắt)" });
  fireEvent.change(manager, { target: { value: inactive.id } });
  const sending = within(composer).getByRole<HTMLSelectElement>("combobox", { name: "Mẫu email" });
  expect(sending.value).toBe(invitationTemplate.id);
  expect(within(sending).queryByRole("option", { name: /Old template/ })).toBeNull();

  fireEvent.click(within(composer).getByRole("button", { name: "Sửa" }));
  const editor = screen.getByRole("form", { name: "Sửa mẫu thư" });
  expect(composer.contains(editor)).toBe(false);
  expect(within(editor).getByRole<HTMLInputElement>("textbox", { name: "Tên mẫu" }).value).toBe(inactive.name);
  fireEvent.click(within(editor).getByRole("button", { name: "Hủy" }));
  expect(screen.queryByRole("form")).toBeNull();
});

it("creates a template with a written on-site address and reloads the dropdowns", async () => {
  const created = {
    ...invitationTemplate, id: "new-template", name: "Office interview", delivery_mode: "ONSITE",
    subject: "Invitation for {{job_title}}", body_text: "Please meet us at 123 Office Street.",
  };
  api.templateOrder
    .mockResolvedValueOnce({ data: [invitationTemplate], error: null })
    .mockResolvedValueOnce({ data: [created, invitationTemplate], error: null });
  api.insertTemplate.mockResolvedValue({ error: null });
  render(<BoschInterviewTemplates jobId="job-1" jobTitle="Engineer" initialApplication={null} onAccessLost={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Tạo mẫu thư" }));
  const editor = within(screen.getByRole("form", { name: "Mẫu thư mời mới" }));
  fireEvent.change(editor.getByRole("textbox", { name: "Tên mẫu" }), { target: { value: created.name } });
  fireEvent.change(editor.getByRole("textbox", { name: "Tiêu đề email" }), { target: { value: created.subject } });
  fireEvent.change(editor.getByRole("textbox", { name: "Nội dung thư" }), { target: { value: created.body_text } });
  expect(editor.getByText(created.body_text, { selector: "p" })).toBeTruthy();
  fireEvent.click(editor.getByRole("button", { name: "Lưu mẫu thư" }));
  await waitFor(() => expect(api.insertTemplate).toHaveBeenCalledWith(expect.objectContaining({
    name: created.name, subject: created.subject, body_text: created.body_text, delivery_mode: "ONSITE",
  })));
  expect(await screen.findByText("Đã lưu mẫu thư mời.")).toBeTruthy();
  for (const name of ["Mẫu email", "Chọn mẫu để quản lý"]) {
    expect(await within(screen.getByRole("combobox", { name })).findByRole("option", { name: created.name })).toBeTruthy();
  }
});
