import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import BoschJobInterviews from "../components/bosch-job-interviews";
import { ApiError } from "../lib/supabase";

const api = vi.hoisted(() => ({ applications: vi.fn(), roster: vi.fn(), availability: vi.fn(), worklist: vi.fn(), create: vi.fn(), connect: vi.fn(), connection: vi.fn() }));
vi.mock("../lib/applications", () => ({ listApplications: api.applications }));
vi.mock("../lib/interviews", () => ({
  createInterview: api.create,
  listInterviewAvailability: api.availability,
  listInterviewRoster: api.roster,
  listInterviewWorklist: api.worklist,
}));
vi.mock("../lib/supabase", () => ({ ApiError: class ApiError extends Error { constructor(message: string, public status?: number) { super(message); } } }));
vi.mock("../lib/google-calendar", () => ({ beginGoogleCalendarConnection: api.connect, getGoogleCalendarConnectionStatus: api.connection }));

const application = { application_id: "00000000-0000-4000-8000-000000000001", candidate_id: "candidate-1", candidate_name: "Candidate A", stage: "INTERVIEW", status: "ACTIVE", source: null, created_at: "2026-11-19T00:00:00Z" };
const roster = [{ id: "00000000-0000-4000-8000-000000000002", display_name: "Interviewer A", role: "INTERVIEWER" as const }];
const free = { busy_slots: [], google_calendars: [{ participant_id: roster[0].id, status: "AVAILABLE", can_create_events: true }] };
beforeEach(() => {
  vi.clearAllMocks();
  vi.setSystemTime(new Date(2026, 10, 19, 8, 0, 0));
  api.applications.mockResolvedValue({ applications: [application], limit: 100, offset: 0 });
  api.roster.mockResolvedValue(roster);
  api.availability.mockResolvedValue(free);
  api.connection.mockResolvedValue({ connected: true, can_create_events: true });
  api.worklist.mockResolvedValue([]);
  api.create.mockResolvedValue({ interview_id: "interview-1", created: true, calendar_sync: { status: "SYNCED", invitation_requested: true } });
});
afterEach(() => {
  cleanup();
  vi.setSystemTime(new Date());
});

it("keeps the ATS session when a role-protected interview request returns 403", async () => {
  api.worklist.mockRejectedValueOnce(new ApiError("Forbidden", 403));
  const onAccessLost = vi.fn();
  render(<BoschJobInterviews jobId="job-1" onAccessLost={onAccessLost} onAllInterviews={vi.fn()} />);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(onAccessLost).not.toHaveBeenCalled();
});

it("identifies assigned recruiters and interviewers by email and their Job roles", async () => {
  const interviewer = { ...roster[0], email: "interviewer@example.test", can_invite: true };
  const recruiter = {
    id: "00000000-0000-4000-8000-000000000003",
    display_name: "Team member",
    email: "recruiter@example.test",
    role: "TA_RECRUITER",
    can_invite: true,
  };
  api.roster.mockResolvedValue([interviewer, recruiter]);
  api.availability.mockResolvedValue({
    busy_slots: [],
    google_calendars: [interviewer, recruiter].map((person) => ({
      participant_id: person.id, status: "AVAILABLE", can_create_events: true,
    })),
  });

  render(<BoschJobInterviews jobId="job-1" onAccessLost={vi.fn()} onAllInterviews={vi.fn()} />);
  fireEvent.change(await screen.findByRole("combobox", { name: "Ứng viên" }), { target: { value: application.application_id } });
  const interviewerLabel = (await screen.findByText(interviewer.email)).closest("label")!;
  const recruiterLabel = screen.getByText(recruiter.email).closest("label")!;
  expect(within(interviewerLabel).getByText("Interviewer A")).toBeTruthy();
  expect(within(interviewerLabel).getByText("Interviewer")).toBeTruthy();
  expect(within(recruiterLabel).getByText("TA / Recruiter")).toBeTruthy();

  fireEvent.click(within(interviewerLabel).getByRole("checkbox"));
  fireEvent.click(within(recruiterLabel).getByRole("checkbox"));
  await waitFor(() => expect(api.availability.mock.lastCall?.[1]).toEqual([interviewer.id, recruiter.id]));
  expect(screen.getAllByText(recruiter.email)).toHaveLength(2);
  expect(screen.queryByText("Team member")).toBeNull();
});

async function prepareFreeSlot(props: { onBooked?: (application: { application_id: string }) => void } = {}) {
  render(<BoschJobInterviews jobId="job-1" onAccessLost={vi.fn()} onAllInterviews={vi.fn()} {...props} />);
  fireEvent.change(await screen.findByRole("combobox", { name: "Ứng viên" }), { target: { value: application.application_id } });
  const interviewer = await screen.findByLabelText(/Interviewer A/);
  fireEvent.click(interviewer);
  await screen.findByText("Đã kiểm tra Google Calendar");
}

it("checks selected participants and creates an ATS interview with invitations", async () => {
  const onBooked = vi.fn();
  await prepareFreeSlot({ onBooked });
  expect(screen.queryByLabelText("Địa điểm (không bắt buộc)")).toBeNull();
  const calendar = document.querySelector<HTMLElement>("[data-calendar-rows]")?.parentElement;
  const freeSlot = screen.getAllByRole("button", { name: /10:00$/ }).find((button) => !(button as HTMLButtonElement).disabled);
  expect(freeSlot).toBeTruthy();
  fireEvent.click(freeSlot!);
  const book = screen.getByRole("button", { name: "Block lịch & mời người tham dự" });
  expect((book as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(book);
  await screen.findByRole("status");
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  expect(api.availability).toHaveBeenCalledTimes(3);
  expect(Date.parse(api.availability.mock.calls[0][3]) - Date.parse(api.availability.mock.calls[0][2])).toBe(7 * 24 * 60 * 60 * 1000);
  expect(api.create.mock.calls[0][0]).toMatchObject({ application_id: application.application_id, participant_ids: [roster[0].id], interview_type: "INTERVIEW" });
  expect(api.create.mock.calls[0][0]).not.toHaveProperty("location");
  expect(screen.getByText(/Đã đặt lịch cho Candidate A/)).toBeTruthy();
  expect(screen.getByText(/Google Calendar đã tạo sự kiện/)).toBeTruthy();
  expect(onBooked).toHaveBeenCalledWith(application);
  await waitFor(() => expect(calendar?.querySelector('[data-calendar-event="ats"]')?.textContent).toContain("Candidate A"));
});

it("shows the full Google busy time range inside the weekly calendar block", async () => {
  const starts = new Date(2026, 10, 20, 10, 0);
  const ends = new Date(2026, 10, 20, 13, 45);
  api.availability.mockResolvedValue({
    busy_slots: [{ participant_id: roster[0].id, starts_at: starts.toISOString(), ends_at: ends.toISOString(), source: "GOOGLE" }],
    google_calendars: [{ participant_id: roster[0].id, status: "AVAILABLE", can_create_events: true }],
  });
  const { container } = render(<BoschJobInterviews jobId="job-1" onAccessLost={vi.fn()} onAllInterviews={vi.fn()} />);
  fireEvent.change(await screen.findByRole("combobox", { name: "Ứng viên" }), { target: { value: application.application_id } });
  fireEvent.click(await screen.findByLabelText(/Interviewer A/));
  const event = await screen.findByTitle("Bận · Interviewer A · 10:00–13:45");
  expect(event.querySelector("small")?.textContent).toBe("10:00–13:45");
  expect(container.querySelectorAll('[data-calendar-event="google"]')).toHaveLength(1);
  expect(screen.getByText("Google Busy")).toBeTruthy();
});

it("lets the recruiter drag across week cells to choose the full interview time", async () => {
  const { container } = render(<BoschJobInterviews jobId="job-1" onAccessLost={vi.fn()} onAllInterviews={vi.fn()} />);
  fireEvent.change(await screen.findByRole("combobox", { name: "Ứng viên" }), { target: { value: application.application_id } });
  fireEvent.click(await screen.findByLabelText(/Interviewer A/));
  await screen.findByText("Đã kiểm tra Google Calendar");

  const start = container.querySelector<HTMLButtonElement>('[data-calendar-slot="true"][data-day="2026-11-19"][data-index="6"]')!;
  const end = container.querySelector<HTMLButtonElement>('[data-calendar-slot="true"][data-day="2026-11-19"][data-index="7"]');
  expect(start.disabled).toBe(false);
  const rows = container.querySelector<HTMLDivElement>('[data-calendar-rows="true"]');
  expect(end).toBeTruthy();
  const originalElementFromPoint = document.elementFromPoint;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: vi.fn(() => end) });
  try {
    fireEvent.pointerDown(start, { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(rows!, { pointerId: 1, buttons: 1, clientX: 100, clientY: 132 });
    fireEvent.pointerUp(rows!, { pointerId: 1, button: 0, clientX: 100, clientY: 132 });
  } finally {
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: originalElementFromPoint });
  }
  const selectedRange = container.querySelector<HTMLElement>('[data-calendar-event="selected"]');
  expect(selectedRange).toBeTruthy();
  expect(selectedRange?.querySelector("strong")?.textContent).toBe("Đang chọn · Candidate A");
  expect(selectedRange?.querySelector("small")?.textContent).toBe("10:00–11:00");
  const selectedCells = [...container.querySelectorAll<HTMLButtonElement>('[data-calendar-slot="true"][data-range-selected="true"]')];
  expect(selectedCells).toHaveLength(2);
  expect(selectedCells[0].getAttribute("data-selected-start")).toBe("true");
  expect(selectedCells[1].getAttribute("data-selected-end")).toBe("true");
  expect(container.querySelector('[data-selected-range="true"]')).toBeNull();
});

it("identifies the Organizer, offers a permission upgrade, and blocks booking with availability-only access", async () => {
  api.connection.mockResolvedValue({ connected: true, can_create_events: false });
  api.connect.mockResolvedValue(undefined);
  api.availability.mockResolvedValue({ busy_slots: [], google_calendars: [{ participant_id: roster[0].id, status: "AVAILABLE", can_create_events: false }] });
  render(<BoschJobInterviews jobId="job-1" onAccessLost={vi.fn()} onAllInterviews={vi.fn()} />);
  fireEvent.change(await screen.findByRole("combobox", { name: "Ứng viên" }), { target: { value: application.application_id } });
  fireEvent.click(await screen.findByLabelText(/Interviewer A/));
  await screen.findByText(/Người tổ chức.*Interviewer A.*còn thiếu quyền tạo sự kiện/);
  fireEvent.click(await screen.findByRole("button", { name: "Cấp quyền tạo sự kiện" }));
  expect(api.connect).toHaveBeenCalledTimes(1);
  expect((screen.getByRole("button", { name: "Block lịch & mời người tham dự" }) as HTMLButtonElement).disabled).toBe(true);
  expect(api.create).not.toHaveBeenCalled();
});

it("does not allow booking when Google cannot be verified", async () => {
  api.availability.mockResolvedValue({ busy_slots: [{ participant_id: roster[0].id, starts_at: "2099-01-01T09:00:00Z", ends_at: "2099-01-01T10:00:00Z", source: "ATS" }], google_calendars: [{ participant_id: roster[0].id, status: "NOT_CONNECTED" }] });
  render(<BoschJobInterviews jobId="job-1" onAccessLost={vi.fn()} onAllInterviews={vi.fn()} />);
  fireEvent.change(await screen.findByRole("combobox", { name: "Ứng viên" }), { target: { value: application.application_id } });
  fireEvent.click(await screen.findByLabelText(/Interviewer A/));
  await screen.findByText("Chưa kết nối Google");
  expect((screen.getByRole("button", { name: "Block lịch & mời người tham dự" }) as HTMLButtonElement).disabled).toBe(true);
  expect(api.create).not.toHaveBeenCalled();
});

it("does not allow booking when an ATS appointment overlaps the selected slot", async () => {
  const now = new Date();
  const sunday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  sunday.setDate(sunday.getDate() - sunday.getDay());
  let firstFutureTen = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate(), 10, 0);
  while (firstFutureTen.getTime() <= now.getTime() && firstFutureTen.getTime() < sunday.getTime() + 7 * 86400000) {
    firstFutureTen.setDate(firstFutureTen.getDate() + 1);
    firstFutureTen.setHours(10, 0, 0, 0);
  }
  api.availability.mockResolvedValue({
    busy_slots: [{ participant_id: roster[0].id, starts_at: new Date(firstFutureTen.getTime() + 30 * 60000).toISOString(), ends_at: new Date(firstFutureTen.getTime() + 90 * 60000).toISOString(), source: "ATS" }],
    google_calendars: [{ participant_id: roster[0].id, status: "AVAILABLE", can_create_events: true }],
  });
  render(<BoschJobInterviews jobId="job-1" onAccessLost={vi.fn()} onAllInterviews={vi.fn()} />);
  fireEvent.change(await screen.findByRole("combobox", { name: "Ứng viên" }), { target: { value: application.application_id } });
  fireEvent.click(await screen.findByLabelText(/Interviewer A/));
  await screen.findByText(/Đã kiểm tra Google Calendar/);
  const busySlot = screen.getAllByRole("button").find((button) => (button as HTMLButtonElement).disabled && button.getAttribute("title")?.includes("ATS bận"));
  expect(busySlot).toBeTruthy();
  expect((screen.getByRole("button", { name: "Block lịch & mời người tham dự" }) as HTMLButtonElement).disabled).toBe(true);
  expect(api.create).not.toHaveBeenCalled();
});

it("reuses a ready Calendar connection without launching Google", async () => {
  render(<BoschJobInterviews jobId="job-1" onAccessLost={vi.fn()} />);
  await screen.findByText("Google Calendar sẵn sàng đặt lịch");
  expect(screen.queryByRole("button", { name: /kết nối.*Google Calendar/i })).toBeNull();
  expect(api.connect).not.toHaveBeenCalled();
});

it("offers reconnection when Google reports expired authorization", async () => {
  api.connection.mockResolvedValue({ connected: false, reauth_required: true, can_create_events: true });
  render(<BoschJobInterviews jobId="job-1" onAccessLost={vi.fn()} />);
  expect(await screen.findByRole("button", { name: "Kết nối lại Google Calendar" })).toBeTruthy();
  expect(api.connect).not.toHaveBeenCalled();
});
