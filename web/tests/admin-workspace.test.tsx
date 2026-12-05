import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import AdminConsole from "../components/admin-console";
import JobTeamAccess from "../components/job-team-access";
import { ApiError } from "../lib/supabase";
const api = vi.hoisted(() => ({
  save: vi.fn(),
  get: vi.fn(),
  list: vi.fn(),
  users: vi.fn(),
  pendingRequests: vi.fn(),
  assign: vi.fn(),
  recruiter: vi.fn(),
  remove: vi.fn(),
  change: vi.fn(),
  workflow: vi.fn(),
}));
vi.mock("../lib/offer-approval", () => ({ offerWorkflow: api.workflow }));
vi.mock("../lib/admin-jobs", () => ({
  saveJobOpening: api.save,
  getJobOpening: api.get,
  listJobMembers: api.list,
  listAdminUserAccess: api.users,
  listPendingATSAccessRequests: api.pendingRequests,
  assignJobMember: api.assign,
  assignJobRecruiter: api.recruiter,
  removeJobMember: api.remove,
  changeJobMemberRole: api.change,
}));
const job = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "TEST Position",
  job_code: "ATS-AUTO",
  status: "DRAFT",
};
const noop = () => {};
const recruiter = { user_id: "user-ta", display_name: "Nguyễn Minh Anh", email: "recruiter@example.invalid", is_active: true };
const inactive = { user_id: "user-inactive", display_name: "Inactive user", email: "inactive@example.invalid", is_active: false };
if (!HTMLDialogElement.prototype.showModal) {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
}
async function openAddMember() {
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Thêm thành viên" }).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Thêm thành viên" }));
  return within(await screen.findByRole("dialog", { name: "Thêm thành viên" }));
}
async function selectRecruiter(modal: Awaited<ReturnType<typeof openAddMember>>) {
  fireEvent.change(modal.getByRole("searchbox", { name: "Tìm người dùng ATS" }), { target: { value: "nguyen minh" } });
  fireEvent.click(await modal.findByRole("button", { name: /Nguyễn Minh Anh/ }));
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.save.mockResolvedValue({
    job: {
      job_id: job.id,
      job_code: "ATS-AUTO",
      job_title: "TEST Position",
      job_status: "DRAFT",
      changed: true,
    },
  });
  api.get.mockResolvedValue({
    job: { ...job, updated_at: "2026-11-17T00:00:00.123456Z" },
  });
  api.list.mockResolvedValue({ members: [] });
  api.users.mockResolvedValue({ users: [recruiter, inactive] });
  api.pendingRequests.mockResolvedValue([]);
  api.recruiter.mockResolvedValue({member:{}});
  api.assign.mockResolvedValue({ member: { added: true } });
  api.remove.mockResolvedValue({ removed: true });
  api.change.mockResolvedValue({ changed: true });
  api.workflow.mockResolvedValue({ approvers: [] });
});
afterEach(cleanup);
it("uses one atomic request with automatic code and preserves identical retry after lost response", async () => {
  const refreshed = vi.fn(async () => {});
  render(<AdminConsole jobs={[]} onRefresh={refreshed} onAccessLost={noop} />);
  expect((screen.getByLabelText("Mã Job") as HTMLInputElement).readOnly).toBe(
    true,
  );
  fireEvent.change(screen.getByLabelText("Tên vị trí"), {
    target: { value: "TEST Position" },
  });
  api.save.mockRejectedValueOnce(new ApiError("Network unavailable", 503));
  fireEvent.submit(
    screen.getByRole("button", { name: "Lưu nháp" }).closest("form")!,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Thử lại yêu cầu cũ" }),
  );
  await waitFor(() => expect(refreshed).toHaveBeenCalledOnce());
  expect(api.save.mock.calls).toHaveLength(2);
  expect(api.save.mock.calls[1][0]).toEqual(api.save.mock.calls[0][0]);
  expect(api.save.mock.calls[0][0].fields.job_code).toBeUndefined();
  expect(api.save.mock.calls[0][0].fields.status).toBe("DRAFT");
});
it("loads an existing draft version and atomically opens it without requesting a manual code", async () => {
  render(
    <AdminConsole
      jobs={[job]}
      onRefresh={async () => {}}
      onAccessLost={noop}
    />,
  );
  fireEvent.change(
    screen.getByRole("combobox", { name: "Chọn Job nháp để tiếp tục" }),
    { target: { value: job.id } },
  );
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Tên vị trí") as HTMLInputElement).value,
    ).toBe(job.title),
  );
  fireEvent.click(screen.getByRole("button", { name: "Lưu & mở tuyển" }));
  await waitFor(() => expect(api.save).toHaveBeenCalledOnce());
  expect(api.save.mock.calls[0][0]).toMatchObject({
    jobId: job.id,
    expectedUpdatedAt: "2026-11-17T00:00:00.123456Z",
    fields: { status: "OPEN" },
  });
});
it("does not offer mutation retry when refresh fails after a successful save", async () => {
  render(
    <AdminConsole
      jobs={[]}
      onRefresh={async () => {
        throw Error("read failed");
      }}
      onAccessLost={noop}
    />,
  );
  fireEvent.change(screen.getByLabelText("Tên vị trí"), {
    target: { value: "TEST Position" },
  });
  fireEvent.submit(
    screen.getByRole("button", { name: "Lưu nháp" }).closest("form")!,
  );
  await screen.findByText(/Đã lưu Job. Danh sách chưa tải lại/);
  expect(
    screen.queryByRole("button", { name: "Thử lại yêu cầu cũ" }),
  ).toBeNull();
  expect(api.save).toHaveBeenCalledOnce();
});
it("assigns only on the current Job and retries the identical member after an unknown outcome", async () => {
  render(<JobTeamAccess job={job} onAccessLost={noop} />);
  const modal = await openAddMember();
  await selectRecruiter(modal);
  api.recruiter.mockRejectedValueOnce(new ApiError("lost", 503));
  fireEvent.submit(
    screen.getByRole("button", { name: "Gán quyền" }).closest("form")!,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Thử lại thao tác" }),
  );
  await waitFor(() => expect(api.recruiter).toHaveBeenCalledTimes(2));
  expect(api.recruiter.mock.calls[0][0]).toMatchObject({jobId:job.id,email:"recruiter@example.invalid",assignment:"SUPPORT",expectedPrimary:null});
  expect(api.recruiter.mock.calls[1][0]).toEqual(api.recruiter.mock.calls[0][0]);
  expect(api.recruiter.mock.calls[0][0].requestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(api.assign).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByText("Đã cập nhật phân công trên Job này.")).toBeTruthy();
});
it("requires explicit confirmation before revoking and clears roster on forbidden responses", async () => {
  api.list.mockResolvedValue({
    members: [
      {
        user_id: "u",
        email: "hm@example.invalid",
        role: "HIRING_MANAGER",
        assigned_at: "2026-11-17",
      },
    ],
  });
  const lost = vi.fn();
  render(<JobTeamAccess job={job} onAccessLost={lost} />);
  fireEvent.click(screen.getByRole("button", { name: /^Hiring Manager/ }));
  fireEvent.click(
    await screen.findByLabelText("Thao tác hm@example.invalid"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Thu hồi quyền" }));
  expect(api.remove).not.toHaveBeenCalled();
  api.remove.mockRejectedValueOnce(new ApiError("revoked", 403));
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận thu hồi" }));
  await screen.findByRole("alert");
  expect(lost).not.toHaveBeenCalled();
  expect(api.remove).toHaveBeenCalledWith(job.id, "u", "HIRING_MANAGER");
  expect(screen.queryByRole("cell", { name: "hm@example.invalid" })).toBeNull();
});
it("preserves per-job DH/CEO approver assignment in Team and Access without granting a team role", async () => {
  render(<JobTeamAccess job={{...job,status:"OPEN"}} onAccessLost={noop} />);
  await waitFor(() => expect(api.workflow).toHaveBeenCalledWith({action:"setup",job_id:job.id}));
  fireEvent.click(screen.getByRole("button", { name: "Quản lý người duyệt" }));
  fireEvent.change(screen.getByLabelText("Email người dùng"), {target:{value:"head@example.com"}});
  expect(screen.queryByLabelText("Vai trò trên Job")).toBeNull();
  fireEvent.click(screen.getByRole("button", {name:"Gán quyền"}));
  await waitFor(() => expect(api.workflow).toHaveBeenCalledWith({action:"grant_approver_email",job_id:job.id,email:"head@example.com",enabled:true}));
  expect(api.assign).not.toHaveBeenCalled();
});

it("classifies existing TAs explicitly and confirms replacement of the current primary", async () => {
 const members=[{user_id:"one",email:"primary@test.invalid",role:"TA_RECRUITER",ta_assignment:"PRIMARY"}, {user_id:"two",email:"support@test.invalid",role:"TA_RECRUITER",ta_assignment:"SUPPORT"}, {user_id:"three",email:"legacy@test.invalid",role:"TA_RECRUITER",ta_assignment:null}];
 api.list.mockResolvedValue({members});
 const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
 render(<JobTeamAccess job={job} onAccessLost={noop}/>);
 fireEvent.click(screen.getByRole("button", { name: /^Đội ngũ TA/ }));
 await screen.findByText("TA · Chưa phân loại");
 const supportRow=screen.getByRole("row",{name:/support@test.invalid/});
 const openActions=()=>fireEvent.click(supportRow.querySelector("summary")!);
 openActions();
 fireEvent.click(within(supportRow).getByRole("button",{name:"Đặt TA chính"}));
 expect(confirm).toHaveBeenCalled();expect(api.recruiter).not.toHaveBeenCalled();
 confirm.mockReturnValue(true);
 openActions();
 fireEvent.click(within(supportRow).getByRole("button",{name:"Đặt TA chính"}));
 await waitFor(()=>expect(api.recruiter).toHaveBeenCalledOnce());
 expect(api.recruiter.mock.calls[0][0]).toMatchObject({jobId:job.id,email:"support@test.invalid",assignment:"PRIMARY",expectedPrimary:"one"});
 confirm.mockRestore();
});


it("changes the selected team role without touching the Offer approver list", async () => {
  const member = { user_id: "reviewer", email: "reviewer@example.invalid", display_name: "Test Reviewer", role: "INTERVIEWER", assigned_at: "2026-11-17T00:00:00Z" };
  api.list.mockResolvedValue({ members: [member] });
  render(<JobTeamAccess job={job} onAccessLost={noop} />);
  fireEvent.click(await screen.findByLabelText("Thao tác reviewer@example.invalid"));
  fireEvent.click(screen.getByRole("button", { name: "Đổi vai trò" }));
  fireEvent.change(screen.getByLabelText("Vai trò trên Job"), { target: { value: "HIRING_MANAGER" } });
  api.list.mockResolvedValue({ members: [{ ...member, role: "HIRING_MANAGER" }] });
  fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
  await screen.findByText("Đã cập nhật phân công trên Job này.");
  expect(api.change).toHaveBeenCalledWith(job.id, member, "HIRING_MANAGER");
  expect(api.assign).not.toHaveBeenCalled();
  expect(api.remove).not.toHaveBeenCalled();
  expect(api.workflow).not.toHaveBeenCalled();
});


it("searches ATS accounts and keeps duplicate role, inactive and existing Primary TA assignments unavailable", async () => {
  const assigned = { user_id: "user-assigned", email: "assigned@example.invalid", display_name: "Assigned reviewer", is_active: true };
  api.users.mockResolvedValue({ users: [recruiter, inactive, assigned] });
  const existing = { ...assigned, assigned_at: "2026-11-17", role: "INTERVIEWER" };
  api.list.mockResolvedValue({
    members: [existing, { user_id: "current-primary", email: "ta@example.invalid", role: "TA_RECRUITER", ta_assignment: "PRIMARY" }],
  });
  render(<JobTeamAccess job={job} onAccessLost={noop}/>);
  expect(screen.queryByRole("searchbox", { name: "Tìm người dùng ATS" })).toBeNull();
  const modal = await openAddMember();
  const search = modal.getByRole("searchbox", { name: "Tìm người dùng ATS" });
  fireEvent.change(search, { target: { value: "not-found@example.invalid" } });
  expect(await modal.findByText("Email này chưa có tài khoản ATS.")).toBeTruthy();
  fireEvent.change(search, { target: { value: inactive.email } });
  const inactiveOption = await modal.findByRole<HTMLButtonElement>("button", { name: /Inactive user.*Vô hiệu hóa/ });
  expect(inactiveOption.disabled).toBe(true);
  await selectRecruiter(modal);
  fireEvent.click(modal.getByRole("radio", { name: "TA chính" }));
  expect(modal.getByRole("alert").textContent).toContain("Job đã có TA chính");
  expect(modal.getByRole<HTMLButtonElement>("button", { name: "Gán quyền" }).disabled).toBe(true);
  fireEvent.change(modal.getByRole("combobox", { name: "Vai trò trên Job" }), { target: { value: "INTERVIEWER" } });
  expect(modal.queryByRole("radio", { name: "TA chính" })).toBeNull();
  fireEvent.change(search, { target: { value: assigned.email } });
  fireEvent.click(await modal.findByRole("button", { name: /Assigned reviewer/ }));
  expect(modal.getByRole("alert").textContent).toContain("đã có trong đội ngũ");
  expect(modal.getByRole<HTMLButtonElement>("button", { name: "Gán quyền" }).disabled).toBe(true);
  fireEvent.keyDown(search, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(api.recruiter).not.toHaveBeenCalled();
  expect(api.assign).not.toHaveBeenCalled();
});

it("keeps the modal open while saving and reloads team members on success", async () => {
  let finish!: (value: { member: { added: boolean } }) => void;
  api.assign.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  render(<JobTeamAccess job={job} onAccessLost={noop}/>);
  const modal = await openAddMember();
  await selectRecruiter(modal);
  fireEvent.change(modal.getByRole("combobox", { name: "Vai trò trên Job" }), { target: { value: "INTERVIEWER" } });
  fireEvent.click(modal.getByRole("button", { name: "Gán quyền" }));
  expect(api.assign).toHaveBeenCalledWith(job.id, recruiter.email, "INTERVIEWER");
  expect(modal.getByRole<HTMLButtonElement>("button", { name: "Hủy" }).disabled).toBe(true);
  expect(modal.getByRole<HTMLButtonElement>("button", { name: "Đóng" }).disabled).toBe(true);
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  api.list.mockResolvedValue({ members: [{ ...recruiter, role: "INTERVIEWER", assigned_at: "2026-11-17" }] });
  await act(async () => { finish({ member: { added: true } }); });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(await screen.findByText(recruiter.display_name)).toBeTruthy();
  expect(screen.getByRole("button", { name: /^Người phỏng vấn\s*1$/ })).toBeTruthy();
});

it("assigns an Offer Approver from the modal through the existing separate grant action", async () => {
  render(<JobTeamAccess job={{ ...job, status: "OPEN" }} onAccessLost={noop}/>);
  const modal = await openAddMember();
  await selectRecruiter(modal);
  fireEvent.change(modal.getByRole("combobox", { name: "Vai trò trên Job" }), { target: { value: "OFFER_APPROVER" } });
  fireEvent.click(modal.getByRole("button", { name: "Gán quyền" }));
  api.workflow.mockImplementation(async ({ action }) => ({
    approvers: action === "setup" ? [
      { id: recruiter.user_id, display_name: null },
      { id: inactive.user_id, display_name: " " },
    ] : [],
  }));
  api.users.mockResolvedValue({ users: [recruiter, { ...inactive, display_name: null }] });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(api.workflow).toHaveBeenCalledWith({ action: "grant_approver_email", job_id: job.id, email: recruiter.email, enabled: true });
  const approvers = within(screen.getByRole("region", { name: "Người duyệt Offer · DH / CEO" }));
  expect(approvers.getByRole("cell", { name: `${recruiter.email}${recruiter.display_name}` })).toBeTruthy();
  expect(approvers.getByRole("cell", { name: inactive.email })).toBeTruthy();
  expect(api.assign).not.toHaveBeenCalled();
});

it("blocks job assignment when an active ATS account still has a pending access request", async () => {
  api.pendingRequests.mockResolvedValue([{ user_id: recruiter.user_id }]);
  render(<JobTeamAccess job={{ ...job, status: "OPEN" }} onAccessLost={noop} />);
  const modal = await openAddMember();
  await selectRecruiter(modal);
  expect(modal.getByText("Duyệt tài khoản trong ATS accounts trước khi gán Job.")).toBeTruthy();
  expect(modal.getByRole<HTMLButtonElement>("button", { name: "Gán quyền" }).disabled).toBe(true);
  expect(api.recruiter).not.toHaveBeenCalled();
  expect(api.assign).not.toHaveBeenCalled();
});
