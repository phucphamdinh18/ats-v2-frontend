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
import Workspace from "../components/workspace";
import { LanguageProvider } from "../components/language";
const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  session: vi.fn(),
  oauth: vi.fn(),
  signOut: vi.fn(),
  review: vi.fn(),
  functionInvoke: vi.fn(),
  authCallback: null as
    null | ((event: string, session: { user: { id: string } } | null) => void),
}));
vi.mock("../lib/supabase", () => ({
  getClient: () => ({
    from: mocks.from,
    rpc: mocks.rpc,
    functions: { invoke: mocks.functionInvoke },
    auth: {
      getSession: mocks.session,
      signInWithOAuth: mocks.oauth,
      signOut: mocks.signOut,
      onAuthStateChange: (
        fn: (event: string, session: { user: { id: string } } | null) => void,
      ) => {
        mocks.authCallback = fn;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
  }),
  reviewCall: mocks.review,
  ApiError: class extends Error {},
}));
beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  mocks.review.mockResolvedValue({ drafts: [] });
  mocks.rpc.mockImplementation((name: string) => Promise.resolve({
    data: name === "ats_request_access" ? { status: "ACTIVE" } : [], error: null,
  }));
  mocks.functionInvoke.mockImplementation((_name: string, options: { body?: { action?: string } }) =>
    Promise.resolve({ data: options.body?.action === "overview"
      ? { jobs: [] }
      : { applications: [], limit: 25, offset: 0 }, error: null }));
  mocks.session.mockResolvedValue({
    data: {
      session: { user: { id: "synthetic", email: "qa@example.invalid" } },
    },
    error: null,
  });
});
it("sends a new account to the access request gate without loading Jobs", async () => {
  mocks.rpc.mockImplementation((name: string) => Promise.resolve({
    data: name === "ats_request_access" ? { status: "PENDING" } : [], error: null,
  }));
  scope(false, []);
  render(<Workspace />);
  await screen.findByText("Yêu cầu đã được gửi đến Admin ATS. Tải lại trang để kiểm tra sau khi được duyệt.");
  expect(mocks.from.mock.calls.some(([table]) => table === "jobs")).toBe(false);
});
afterEach(cleanup);
function scope(active: boolean, roles: string[], jobs: unknown[] = [], memberships: unknown[] = []) {
  mocks.from.mockImplementation((table: string) => {
    const result =
      table === "app_users"
        ? { data: { id: "synthetic", is_active: active }, error: null }
        : table === "user_roles"
          ? { data: roles.map((role) => ({ role })), error: null }
          : table === "jobs"
            ? { data: jobs, error: null }
            : table === "job_memberships"
              ? { data: memberships, error: null }
            : table === "job_sla_rules"
              ? { data: [], error: null }
              : table === "hiring_source_catalog"
                ? { data: [{ sub_source: "TEST ONLY", source: "TEST ONLY", source_ownership: "TEST ONLY" }], error: null }
                : { data: [], error: null };
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: () => Promise.resolve(result),
      order: () => query,
      limit: () => Promise.resolve(result),
      range: (start: number, end: number) => Promise.resolve({...result, data: Array.isArray(result.data) ? result.data.slice(start, end + 1) : result.data}),
      then: (resolve: (data: unknown) => unknown) =>
        Promise.resolve(result).then(resolve),
    };
    return query;
  });
}
it("keeps Interviews inside the scoped Job and never offers privileged Offer module", async () => {
  scope(true, ["HIRING_MANAGER"], [{ id: "job1", title: "Test Job", status: "OPEN", job_code: "TEST-1" }]);
  render(<Workspace />);
  await screen.findByRole("button", { name: "Mở pipeline Test Job" });
  expect(screen.queryByRole("button", { name: "Phỏng vấn" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Mở pipeline Test Job" }));
  fireEvent.click(await screen.findByRole("button", { name: "Phỏng vấn" }));
  expect(screen.getByRole("tab", { name: "Lịch nội bộ" })).toBeTruthy();
  expect(screen.getByRole("tab", { name: "Thư mời ứng viên" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Đề nghị tuyển dụng" })).toBeNull();
});

it("keeps Offer proposal access in Job details rather than duplicate sidebar entries", async () => {
  scope(true, ["TA_RECRUITER"], [{ id: "job1", title: "TA Job", status: "OPEN", job_code: "TA-1" }]);
  render(<Workspace />);
  await screen.findByRole("button", { name: "Mở pipeline TA Job" });
  expect(screen.queryByRole("button", { name: "Đề nghị tuyển dụng" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Duyệt đề xuất" })).toBeNull();
});

it("passes stage permission only when the TA membership matches the selected Job", async () => {
  scope(true, ["TA_RECRUITER"], [{ id: "job1", title: "Synthetic Engineer", status: "OPEN", job_code: "TEST-1" }], []);
  render(<Workspace />);
  await screen.findByRole("button", { name: "Mở pipeline Synthetic Engineer" });
  fireEvent.click(screen.getByRole("button", { name: "Mở pipeline Synthetic Engineer" }));
  expect(await screen.findByRole("status")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("có thể chuyển ứng viên giữa các vòng");
});
it("inactive profile cannot show role-restricted data even with a retained TA role", async () => {
  scope(false, ["TA_RECRUITER"]);
  render(<Workspace />);
  await screen.findByRole("heading", { name: "Tài khoản đang chờ kích hoạt" });
  expect(screen.queryByRole("button", { name: /Duyệt CV/ })).toBeNull();
  expect(mocks.from.mock.calls.some(([table]) => table === "jobs")).toBe(false);
});
it("HM sees scoped jobs and accurate loaded counts, without review entry", async () => {
  scope(
    true,
    ["HIRING_MANAGER"],
    [
      {
        id: "job1",
        title: "Synthetic Engineer",
        status: "OPEN",
        job_code: "TEST-1",
      },
    ],
  );
  render(<Workspace />);
  await screen.findByRole("button", { name: "Mở pipeline Synthetic Engineer" });
  expect(screen.queryByRole("button", { name: /Duyệt CV/ })).toBeNull();
  expect(screen.getByText(/1–1 \/ 1/)).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox", { name: "Tìm Job" }), {
    target: { value: "Unmatched" },
  });
  expect(screen.queryByText("Synthetic Engineer")).toBeNull();
});
it("opens Pipeline from Job Master and switches requisitions", async () => {
  scope(true, ["HIRING_MANAGER"], [
    { id: "job1", title: "First Job", status: "OPEN", job_code: "JOB-1" },
    { id: "job2", title: "Second Job", status: "DRAFT", job_code: "JOB-2" },
  ]);
  render(<Workspace />);
  fireEvent.click(await screen.findByRole("button", { name: "Mở pipeline First Job" }));
  await screen.findByRole("region", { name: "Tiến độ tuyển dụng First Job" });
  expect(screen.queryByRole("combobox", { name: "Chọn Job cho Hiring Pipeline" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Quay lại Bảng Master" }));
  fireEvent.click(await screen.findByRole("button", { name: "Mở pipeline Second Job" }));
  await screen.findByRole("region", { name: "Tiến độ tuyển dụng Second Job" });
  fireEvent.click(screen.getByRole("button", { name: "Quay lại Bảng Master" }));
  await screen.findByRole("button", { name: "Mở pipeline First Job" });
  expect(screen.getByRole("button", { name: "Mở pipeline Second Job" })).toBeTruthy();
});
it("logout removes already displayed private data immediately", async () => {
  scope(
    true,
    ["HIRING_MANAGER"],
    [{ id: "job1", title: "Synthetic Job", status: "DRAFT", job_code: null }],
  );
  mocks.signOut.mockImplementation(() => new Promise(() => {}));
  render(<Workspace />);
  await screen.findByRole("button", { name: "Mở pipeline Synthetic Job" });
  fireEvent.click(screen.getByRole("button", { name: "Đăng xuất" }));
  expect(screen.queryByText("Synthetic Job")).toBeNull();
});
it("Supabase SIGNED_OUT event clears displayed scoped data immediately", async () => {
  scope(
    true,
    ["TA_RECRUITER"],
    [{ id: "job1", title: "Scoped Job", status: "OPEN", job_code: "TEST-2" }],
  );
  render(<Workspace />);
  await screen.findByRole("button", { name: "Mở pipeline Scoped Job" });
  mocks.session.mockResolvedValue({ data: { session: null }, error: null });
  await act(async () => {
    mocks.authCallback?.("SIGNED_OUT", null);
  });
  await screen.findByRole("button", { name: "Đăng nhập bằng Google" });
  expect(screen.queryByRole("button", { name: /Mở pipeline Scoped Job/ })).toBeNull();
});

it("signed-out login starts only one OAuth request on repeated clicks", async () => {
  mocks.session.mockResolvedValue({ data: { session: null }, error: null });
  mocks.oauth.mockResolvedValue({ error: null });
  render(<Workspace />);
  const login = await screen.findByRole("button", {
    name: "Đăng nhập bằng Google",
  });
  fireEvent.click(login);
  fireEvent.click(login);
  await waitFor(() => expect(mocks.oauth).toHaveBeenCalledTimes(1));
  expect(mocks.oauth).toHaveBeenCalledWith({
    provider: "google",
    options: {
      redirectTo: window.location.origin + "/",
      queryParams: { prompt: "select_account" },
    },
  });
});

it("same-user auth refresh preserves the new Job form",async()=>{
 scope(true,["ADMIN"]);render(<Workspace/>);
 expect(screen.queryByRole("button",{name:"Để sau"})).toBeNull();
 fireEvent.click(await screen.findByRole("button",{name:"Thao tác Job"})); fireEvent.click(screen.getByRole("menuitem",{name:"Thêm Job"}));
 fireEvent.change(screen.getByLabelText("Tên vị trí"),{target:{value:"Unsaved role"}});
 const before=mocks.session.mock.calls.length;
 await act(async()=>{mocks.authCallback?.("SIGNED_IN",{user:{id:"synthetic"}});});
 await waitFor(()=>expect(mocks.session.mock.calls.length).toBeGreaterThan(before));
 expect((screen.getByLabelText("Tên vị trí") as HTMLInputElement).value).toBe("Unsaved role");
 expect(screen.queryByRole("button",{name:"JD tuyển dụng"})).toBeNull();
});
it("silent auth refresh removes Admin creation when roles are revoked",async()=>{
 scope(true,["ADMIN"]);render(<Workspace/>);fireEvent.click(await screen.findByRole("button",{name:"Thao tác Job"})); fireEvent.click(screen.getByRole("menuitem",{name:"Thêm Job"}));
 scope(false,[]);await act(async()=>{mocks.authCallback?.("TOKEN_REFRESHED",{user:{id:"synthetic"}});});
 await screen.findByRole("heading",{name:"Tài khoản đang chờ kích hoạt"});expect(screen.queryByLabelText("Tên vị trí")).toBeNull();
});
it("switches administration language without resetting its form or scope",async()=>{
 localStorage.clear();scope(true,["ADMIN"]);render(<LanguageProvider><Workspace/></LanguageProvider>);
 fireEvent.click(await screen.findByRole("button",{name:"Thao tác Job"})); fireEvent.click(screen.getByRole("menuitem",{name:"Thêm Job"}));fireEvent.change(screen.getByLabelText("Tên vị trí"),{target:{value:"Saved locally"}});
 const calls=mocks.session.mock.calls.length;fireEvent.change(screen.getByRole("combobox",{name:"Ngôn ngữ / Language"}),{target:{value:"en"}});
 expect(screen.getByRole("heading",{name:"Create Job"})).toBeTruthy();expect((screen.getByLabelText("Job title") as HTMLInputElement).value).toBe("Saved locally");expect(mocks.session.mock.calls.length).toBe(calls);localStorage.clear();
});
it("quick start opens actual open-job filtering, without creating any records", async () => {
  scope(
    true,
    ["HIRING_MANAGER"],
    [
      { id: "a", title: "Open role", status: "OPEN", job_code: "A" },
      { id: "b", title: "Draft role", status: "DRAFT", job_code: "B" },
    ],
  );
  render(<Workspace />);
  fireEvent.click(await screen.findByRole("button", { name: "Hiện hướng dẫn" }));
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Xem vị trí đang tuyển",
    }),
  );
  expect(screen.getByRole("button", { name: "Chọn Job Open role" })).toBeTruthy();
  expect(screen.queryByText("Draft role")).toBeNull();
  const openFilter = screen.getByRole("combobox", { name: "Trạng thái Job" });
  expect((openFilter as HTMLSelectElement).value).toBe("OPEN");
});


it("keeps the Jobs table heading and removes the repeated page heading and subtitle", async () => {
  scope(true, ["HIRING_MANAGER"], [
    { id: "job-bosch", title: "Bosch QA Job", status: "OPEN", job_code: "BOSCH-QA" },
  ]);
  render(<Workspace />);
  await screen.findByRole("button", { name: "Mở pipeline Bosch QA Job" });
  expect(screen.getByRole("heading", { name: /Vị trí tuyển dụng \(1\)/, level: 2 })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Vị trí tuyển dụng", level: 1 })).toBeNull();
  expect(screen.queryByText("Quản lý yêu cầu tuyển, mức ưu tiên và tiến độ theo từng Job.")).toBeNull();
  expect(screen.queryByRole("tab", { name: /1\.1 Bảng Master/ })).toBeNull();
  expect(screen.queryByRole("tab", { name: /1\.2 Hiring Pipeline/ })).toBeNull();
  expect(screen.queryByText("ATS Workspace", { selector: "h1" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Mở pipeline Bosch QA Job" }));
  expect(await screen.findByRole("region", { name: "Tiến độ tuyển dụng Bosch QA Job" })).toBeTruthy();
  expect(screen.queryByRole("tab", { name: /1\.1 Bảng Master/ })).toBeNull();
  expect(screen.queryByRole("tab", { name: /1\.2 Hiring Pipeline/ })).toBeNull();
});


it("Jobs Overview keeps the original table and requisition details in Job Snapshot", async () => {
  scope(true, ["HIRING_MANAGER"], [
    { id: "overview-1", title: "ATS Test Embedded", status: "OPEN", job_code: "ATS-101",
      business_unit: "EPC", function_group: "Tech/Product", request_type: "NEW", req_date: "2026-10-15",
      level: 52, priority: "HIGH", sla_target_workdays: 32,
      metrics: { total_candidates: 7, new_count: 4, screening_count: 2, interview_count: 1, hired_count: 0, rejected_count: 0,
        source_summary: [{ source: "Referral", sub_source: "Internal", source_ownership: "Company", count: 7 }] } },
    { id: "overview-2", title: "ATS Draft Role", status: "DRAFT", job_code: "ATS-102", priority: "LOW" },
  ]);
  render(<Workspace />);
  await screen.findByRole("button", { name: "Mở pipeline ATS Test Embedded" });
  expect(screen.getByRole("columnheader", { name: "Vị trí tuyển dụng" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Đơn vị" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Trạng thái" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Hồ sơ" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Thao tác" })).toBeTruthy();
  expect(screen.getAllByRole("columnheader")).toHaveLength(6);
  expect(screen.getByRole("columnheader", { name: "Chức năng" })).toBeTruthy();
  expect(screen.getAllByRole("row")[1].children[2].textContent).toBe("Tech/Product");
  expect(screen.queryByRole("columnheader", { name: "Loại Req / Ngày" })).toBeNull();
  expect(screen.queryByRole("columnheader", { name: "SLA mục tiêu" })).toBeNull();
  expect(screen.getByRole("complementary", { name: "Tóm tắt Job" })).toBeTruthy();
  expect(screen.getByText("Position Type").nextElementSibling?.textContent).toBe("New Hire");
  expect(screen.getByText("Ngày Req").nextElementSibling?.textContent).toBe("15/10/2026");
  expect(screen.getByText("Target level").nextElementSibling?.textContent).toBe("L52");
  expect(screen.getByText("Ưu tiên").nextElementSibling?.textContent).toBe("Cao");
  expect(screen.getAllByText("ATS-101").length).toBeGreaterThan(0);
  // Peter 2026-12-10: no source on Jobs (source belongs to candidates).
  expect(screen.queryByText("Nguồn chính")).toBeNull();
  expect(screen.queryByText("Referral")).toBeNull();
  // Snapshot shows the Excel report fields instead of SLA (Peter, 2026-12-06).
  const snapshot = screen.getByRole("complementary", { name: "Tóm tắt Job" });
  expect(snapshot.textContent).not.toContain("SLA");
  expect(within(snapshot).getByText("Hồ sơ kỹ năng")).toBeTruthy();
  expect(within(snapshot).getByText("Số HC")).toBeTruthy();
  // No Job-level metrics block; the hiring pipeline already shows the counts.
  expect(within(snapshot).queryByText("Phỏng vấn")).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Ưu tiên Job" }), { target: { value: "HIGH" } });
  expect(screen.queryByRole("button", { name: "Mở pipeline ATS Draft Role" })).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Ưu tiên Job" }), { target: { value: "ALL" } });
  fireEvent.click(screen.getByRole("button", { name: "Chọn Job ATS Draft Role" }));
  expect(screen.getByRole("complementary", { name: "Tóm tắt Job" }).textContent).toContain("ATS-102");
});


it("restores the last authorized workspace page after reload", async () => {
  scope(true, ["HIRING_MANAGER"], [
    { id: "restore-home", title: "Restore Home Job", status: "OPEN", job_code: "RESTORE-1" },
  ]);
  window.sessionStorage.setItem("ats-v2:last-workspace-tab:synthetic", "home");
  render(<Workspace />);
  expect(await screen.findByRole("heading", { name: /Xin chào/, level: 1 })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Home" }).getAttribute("aria-current")).toBe("page");
});

it("Home is a dedicated Bosch Dashboard, not a duplicate Jobs Master", async () => {
  scope(true, ["HIRING_MANAGER"], [
    { id: "home-job", title: "Home Test Job", status: "OPEN", job_code: "HOME-01", priority: "HIGH" },
  ]);
  mocks.functionInvoke.mockImplementation((_name: string, options: { body?: { action?: string } }) =>
    Promise.resolve({ data: options.body?.action === "overview" ? { jobs: [] }
      : options.body?.action === "worklist" ? { interviews: [] }
        : { applications: [], limit: 25, offset: 0 }, error: null }));
  render(<Workspace />);
  await screen.findByRole("button", { name: "Mở pipeline Home Test Job" });
  fireEvent.click(screen.getByRole("button", { name: "Home" }));
  expect(screen.getByRole("heading", { name: /Xin chào/, level: 1 })).toBeTruthy();
  expect((await screen.findAllByText("Job ưu tiên cao / khẩn cấp")).length).toBeGreaterThan(0);
  expect(screen.queryByRole("heading", { name: "Vị trí tuyển dụng", level: 1 })).toBeNull();
  expect(screen.getByRole("button", { name: "Home" }).getAttribute("aria-current")).toBe("page");
});
it("Home only shows actual authorized metrics, without fabricating Offer/SLA or appointments", async () => {
  scope(true, ["HIRING_MANAGER"], [
    { id: "home-a", title: "Authorized A", status: "OPEN", job_code: "AA", priority: "HIGH" },
    { id: "home-b", title: "Authorized B", status: "DRAFT", job_code: "BB" },
  ]);
  mocks.functionInvoke.mockImplementation((_name: string, options: { body?: { action?: string } }) =>
    Promise.resolve({ data: options.body?.action === "overview" ? { jobs: [] }
      : options.body?.action === "worklist" ? { interviews: [] }
        : { applications: [], limit: 25, offset: 0 }, error: null }));
  render(<Workspace />);
  fireEvent.click(await screen.findByRole("button", { name: "Home" }));
  await screen.findByRole("region", { name: "Tổng quan tuyển dụng" });
  const home = screen.getByRole("region", { name: "Tổng quan tuyển dụng" });
  expect(home.textContent).not.toContain("Offer chờ duyệt");
  expect(home.textContent).not.toContain("API");
  await screen.findByText("Hôm nay chưa có lịch phỏng vấn.");
  expect(home.textContent).not.toContain("Nguồn chính");
  expect(home.textContent).toContain("Authorized A");
  // Job progress left Home for Dashboard tuyển dụng (Peter, 2026-12-10).
  expect(screen.queryByRole("row", { name: /Authorized A/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Dashboard tuyển dụng" })).toBeTruthy();
});


it("Job Summary restores its five status counts and retains the authorized scope while filtering", async () => {
  const statuses = ["OPEN", "OPEN", "OPEN", "OPEN", "OPEN", "DRAFT", "DRAFT", "ON_HOLD", "CLOSED"];
  scope(true, ["HIRING_MANAGER"], statuses.map((status, index) => ({
    id: `summary-test-${index}`, title: `TEST Summary ${index}`, status, job_code: `TEST-SUM-${index}`,
  })));
  render(<Workspace />);
  const summary = await screen.findByRole("region", { name: "Tổng quan Job" });
  const expected = [["Tổng số Job", "9"], ["Đang tuyển", "5"], ["Bản nháp", "2"], ["Tạm dừng", "1"], ["Đã đóng", "1"]];
  for (const [label, count] of expected) {
    expect(within(summary).getByText(label).previousElementSibling?.textContent).toBe(count);
  }
  expect(within(summary).queryByText("Trạng thái khác")).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Trạng thái Job" }), { target: { value: "OPEN" } });
  expect(within(summary).getByText("Tổng số Job").previousElementSibling?.textContent).toBe("9");
  expect(within(summary).getByText("Đã đóng").previousElementSibling?.textContent).toBe("1");
});

it("an active role-less approver can open Home without gaining Admin or general Offer privileges", async () => {
  scope(true, [], []);
  mocks.functionInvoke.mockImplementation((name: string, options: {body?: {action?:string}}) => Promise.resolve({data:name==="offer-workflow"?{result:[]} : name==="tasks"?{tasks:[]} : options.body?.action==="worklist"?{interviews:[]} : {jobs:[]},error:null}));
  render(<Workspace/>);
  await screen.findByRole("heading",{name:/Xin chào/,level:1});
  expect(screen.queryByRole("button",{name:"Thao tác Job"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Đề nghị tuyển dụng"})).toBeNull();
  expect(screen.queryByRole("link",{name:"Duyệt đề xuất"})).toBeNull();
});

it("Add Job belongs to Job Openings and returns to the list without an Admin sidebar entry", async () => {
 scope(true,["ADMIN"]);render(<Workspace/>);
 fireEvent.click(await screen.findByRole("button",{name:"Thao tác Job"})); fireEvent.click(screen.getByRole("menuitem",{name:"Thêm Job"}));
 expect(screen.queryByRole("button",{name:"Quản trị Job"})).toBeNull();
 expect(screen.getByLabelText("Tên vị trí")).toBeTruthy();
 fireEvent.click(screen.getByRole("button",{name:"← Về danh sách Job"}));
 expect(screen.getByRole("button",{name:"Thao tác Job"})).toBeTruthy();
 expect(screen.queryByLabelText("Tên vị trí")).toBeNull();
});
