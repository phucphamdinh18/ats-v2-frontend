import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import Home from "../components/bosch-home-dashboard";
import { LanguageProvider } from "../components/language";
import type { InterviewWorklistItem } from "../lib/interviews";
import type { WorkflowOffer } from "../lib/offer-approval";
const mock = vi.hoisted(() => ({
  interviews: vi.fn(),
  tasks: vi.fn(),
  offers: vi.fn(),
  recruiters: vi.fn(),
  overview: vi.fn(),
}));
vi.mock("../lib/admin-overview", async () => ({
  ...(await vi.importActual("../lib/admin-overview")),
  adminOverview: mock.overview,
}));
vi.mock("../lib/home-data", async () => ({
  ...(await vi.importActual("../lib/home-data")),
  allInterviews: mock.interviews,
  allMyTasks: mock.tasks,
  allHomeOffers: mock.offers,
}));
vi.mock("../lib/admin-jobs", () => ({listJobRecruiters: mock.recruiters}));
const noop = () => {};
function interview(n: number, status = "SCHEDULED") {
  const start = new Date();
  const vietnamToday = new Date(Date.now() + 7 * 60 * 60 * 1000);
  start.setUTCFullYear(vietnamToday.getUTCFullYear(), vietnamToday.getUTCMonth(), vietnamToday.getUTCDate());
  start.setUTCHours(3, n, 0, 0);
  return {
    id: `i-${n}`,
    application_id: "a",
    job_id: "j",
    job_title: "Engineer",
    job_code: "J",
    candidate_name: `Candidate ${n}`,
    interview_type: "INTERVIEW",
    status,
    starts_at: start.toISOString(),
    ends_at: new Date(start.getTime() + 3600000).toISOString(),
    timezone: "Asia/Ho_Chi_Minh",
    location: "HCMC",
    meeting_url: "https://teams.microsoft.com/example",
    can_manage: true,
    can_decide: true,
    is_participant: true,
    feedback_submitted: false,
    feedback_count: 0,
    participants: [{ id: "me", display_name: "Minh", role: "INTERVIEWER" }],
  } as InterviewWorklistItem;
}
function task(n: number) {
  return {
    id: `t${String(n).padStart(3, "0")}`,
    title: `Assigned task ${n}`,
    status: "OPEN",
    priority: "NORMAL",
    due_at: null,
    job_id: null,
    application_id: null,
    candidate_id: null,
    created_at: new Date().toISOString(),
    completed_at: null,
  };
}
beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-17T00:00:00Z"));
  mock.interviews.mockImplementation(async (status: string) =>
    status === "SCHEDULED"
      ? Array.from({ length: 12 }, (_, i) => interview(i))
      : [],
  );
  mock.tasks.mockResolvedValue(Array.from({ length: 14 }, (_, i) => task(i)));
  mock.offers.mockResolvedValue([]);
  mock.recruiters.mockResolvedValue([]);
  localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const props = {
  jobs: [],
  roles: ["INTERVIEWER"],
  userName: "Minh",
  userId: "me",
  onOpenJob: noop,
  onOpenJobs: noop,
  onOpenInterviews: noop,
  onAccessLost: noop,
};
it("keeps all today's interviews in a scroll region and exposes every assigned task through pages", async () => {
  render(<Home {...props} />);
  await screen.findAllByText("Assigned task 0");
  const agenda = screen.getByRole("region", {
    name: "Cuộn để xem tất cả lịch hôm nay",
  });
  expect(within(agenda).getAllByRole("button")).toHaveLength(12);
  expect(agenda.textContent).toContain("Minh");
  expect(agenda.textContent).toContain("10:00–11:00");
  expect(screen.queryByText("Assigned task 6")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Tiếp" }));
  expect(screen.getByText("Assigned task 6")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Tiếp" }));
  expect(screen.getByText("Assigned task 13")).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Tiếp" }).hasAttribute("disabled"),
  ).toBe(true);
});
it("does not replace failed data with a zero or an all-caught-up claim", async () => {
  mock.interviews.mockRejectedValue(new Error("offline"));
  mock.tasks.mockRejectedValue(new Error("offline"));
  render(<Home {...props} />);
  await screen.findByRole("alert");
  expect(screen.queryByText("Bạn đã xử lý hết việc cần chú ý.")).toBeNull();
  expect(
    screen.getByRole("region", { name: "Tóm tắt nhanh" }).textContent,
  ).toContain("—");
});
it("role-less assigned approver sees internal proposal counts and no candidate acceptance labels", async () => {
  mock.offers.mockResolvedValue([
    {
      id: "00000000-0000-4000-8000-000000000001",
      candidate_name: "Candidate proposal",
      job_title: "Engineer",
      status: "PENDING",
      approver_id: "me",
      can_approve: true,
    },
    {
      id: "other",
      status: "PENDING",
      approver_id: "other",
      can_approve: false,
    },
  ] as WorkflowOffer[]);
  mock.tasks.mockResolvedValue([]);
  render(<Home {...props} roles={[]} />);
  await screen.findAllByText("Duyệt đề xuất tuyển dụng");
  expect(
    screen.getByText("Chờ tôi duyệt").previousElementSibling?.textContent,
  ).toBe("1");
  expect(screen.queryByText("Accepted")).toBeNull();
  expect(screen.getAllByText("Candidate proposal · Engineer").length).toBeGreaterThan(0);
});
it("multi-role Home switches perspective without granting privileges or fabricating completed appointments", async () => {
  render(
    <LanguageProvider>
      <Home {...props} roles={["TA_RECRUITER", "INTERVIEWER"]} />
    </LanguageProvider>,
  );
  await screen.findAllByText("Assigned task 0");
  fireEvent.click(screen.getByRole("button", { name: "Người phỏng vấn" }));
  const agenda = screen.getByRole("region", {
    name: "Cuộn để xem tất cả lịch hôm nay",
  });
  expect(agenda.textContent).not.toContain("Hoàn tất");
  expect(agenda.textContent).toContain("Đã lên lịch");
});


it("shows the Job headcount instead of TA assignment in Home tasks", async () => {
 mock.tasks.mockResolvedValue([]);mock.interviews.mockResolvedValue([]);
 mock.recruiters.mockResolvedValue([{job_id:"j",user_id:"p",display_name:"Phuc",email:"p@test.invalid",ta_assignment:"PRIMARY"},{job_id:"j",user_id:"s",display_name:"Linh",email:"l@test.invalid",ta_assignment:"SUPPORT"}]);
 render(<Home {...props} roles={["TA_RECRUITER"]} jobs={[{id:"j",title:"Engineer",job_code:"J",status:"OPEN",headcount:3,metrics:{new_count:1} as never}]}/>);
 await screen.findByText("Số HC: 3");
 expect(screen.queryByText("Phuc (TA chính)")).toBeNull();
 expect(screen.queryByText("Linh (TA hỗ trợ)")).toBeNull();
});

it("filters the priority queue and renders only sourced Job attention fields", async () => {
 mock.tasks.mockResolvedValue([task(1)]);
 mock.interviews.mockImplementation(async (status: string) => status === "SCHEDULED" ? [interview(1)] : []);
 const job = {id:"job-attention",title:"Embedded Engineer",job_code:"EMB-1",status:"OPEN",priority:"HIGH" as const,headcount:3,metrics:{total_candidates:2,new_count:2,screening_count:0,interview_count:0,hired_count:0,rejected_count:0,source_summary:[]}};
 render(<Home {...props} roles={["TA_RECRUITER"]} jobs={[job]}/>);
 await screen.findAllByText("Xem 2 hồ sơ mới");
 expect(screen.getByRole("heading", {name:"Việc của tôi"})).toBeTruthy();
 expect(screen.getByRole("columnheader", {name:"HC còn lại"})).toBeTruthy();
 expect(screen.getByRole("columnheader", {name:"Lý do"})).toBeTruthy();
 expect(screen.getByText("Còn 3/3 HC cần tuyển")).toBeTruthy();
 expect(screen.queryByText(/SLA/)).toBeNull();
 expect(screen.queryByText("Open applications")).toBeNull();
 fireEvent.click(screen.getByRole("button", {name:"Đánh giá hồ sơ (1)"}));
 const queue = screen.getByRole("region", {name:"Việc của tôi"});
 expect(within(queue).getByText("Xem 2 hồ sơ mới")).toBeTruthy();
 expect(within(queue).queryByText("Assigned task 1")).toBeNull();
 const agenda = screen.getByRole("region", {name:"Cuộn để xem tất cả lịch hôm nay"});
 expect(within(agenda).getAllByRole("button")).toHaveLength(1);
});

it("shows a real empty state when the task queue and jobs needing attention are empty", async () => {
 mock.tasks.mockResolvedValue([]);
 mock.interviews.mockResolvedValue([]);
 render(<Home {...props} roles={["TA_RECRUITER"]} jobs={[]}/>);
 await screen.findByText("Bạn đã xử lý hết việc cần chú ý.");
 expect(screen.getByText("Hiện không có Job cần chú ý.")).toBeTruthy();
});

it("puts the most urgent task in the Next step card and groups the queue by due date", async () => {
 mock.interviews.mockResolvedValue([]);
 mock.tasks.mockResolvedValue([task(1)]);
 render(<Home {...props} roles={["TA_RECRUITER"]} jobs={[]}/>);
 const card = await screen.findByRole("region", {name:"Việc tiếp theo"});
 await within(card).findByText("Assigned task 1");
 const queue = screen.getByRole("region", {name:"Việc của tôi"});
 expect(within(queue).getAllByRole("heading", {level:3}).length).toBeGreaterThan(0);
 expect(screen.queryByText("Số HC: 1")).toBeNull();
});

it("keeps draft Jobs out of the hiring progress table and lists late onboard Jobs first", async () => {
 mock.tasks.mockResolvedValue([]); mock.interviews.mockResolvedValue([]);
 const m = {total_candidates:0,new_count:0,screening_count:0,interview_count:0,hired_count:0,rejected_count:0,source_summary:[]};
 render(<Home {...props} roles={["TA_RECRUITER"]} jobs={[
  {id:"d",title:"Draft Job",job_code:"D",status:"DRAFT",metrics:m},
  {id:"a",title:"Big Job",job_code:"A",status:"OPEN",headcount:5,metrics:m},
  {id:"b",title:"Late Job",job_code:"B",status:"OPEN",headcount:1,expected_onboard_date:"2020-01-01",metrics:m},
 ]}/>);
 const table = await screen.findByRole("table");
 const rows = within(table).getAllByRole("row").slice(1).map(r => r.textContent || "");
 expect(rows[0]).toContain("Late Job");
 expect(rows[1]).toContain("Big Job");
 expect(rows.join(" ")).not.toContain("Draft Job");
});

it("Admin Home shows organization numbers, Admin-only work and who to nudge, without approve buttons", async () => {
 mock.tasks.mockResolvedValue([]); mock.interviews.mockResolvedValue([]); mock.offers.mockResolvedValue([]);
 mock.overview.mockResolvedValue({
  generated_at:"2026-12-09T00:00:00Z", job_people:[], people:{}, tas:[], hms:[],
  totals:{jobs:1,gap:2,active:3,late_screen:2,interviews:0,offers:0,hired:0,days_to_hire:null},
  approvers:[{user_id:"ap",name:"Approver A",kind:"OFFER",decided:0,avg_wait_days:null,pending:1,oldest_pending_days:5}],
  nudges:[
   {holder_id:"ta",holder_name:"TA One",holder_role:"TA",kind:"SCREEN_LATE",job_id:"j",job_title:"Engineer",count:2,oldest_days:6},
   {holder_id:"ap",holder_name:"Approver A",holder_role:"APPROVER",kind:"OFFER_APPROVAL",job_id:"j",job_title:"Engineer",count:1,oldest_days:5},
  ],
  admin:{access_requests:2,access_oldest_days:1,no_primary_ta:[{job_id:"j",title:"Engineer",status:"OPEN",tas:2}],drafts_not_sent:[],failed_emails:0,failed_email_last:null},
 });
 const onOpenJob = vi.fn(), onOpenUsers = vi.fn();
 const job = {id:"j",title:"Engineer",job_code:"J",status:"OPEN",headcount:3,metrics:{total_candidates:3,new_count:2,screening_count:1,interview_count:0,hired_count:1,rejected_count:0,accepted_count:0,source_summary:[]}};
 render(<Home {...props} roles={["ADMIN"]} jobs={[job]} onOpenJob={onOpenJob} onOpenUsers={onOpenUsers}/>);
 await screen.findByText("2 yêu cầu cấp quyền ATS");
 expect(screen.getByText("Engineer chưa có TA chính")).toBeTruthy();
 const nudges = screen.getByRole("region", {name:"Cần nhắc ai"});
 expect(within(nudges).getByText("TA One")).toBeTruthy();
 expect(within(nudges).getByText("2 hồ sơ mới chưa sàng lọc · Engineer")).toBeTruthy();
 const tiles = screen.getByRole("region", {name:"Số liệu toàn tổ chức"});
 expect(within(tiles).getByText("HC còn thiếu").nextElementSibling?.textContent).toBe("2");
 expect(within(tiles).getByText("Việc đang trễ").nextElementSibling?.textContent).toBe("3");
 expect(screen.queryByRole("button", {name:/^Duyệt/})).toBeNull();
 fireEvent.click(screen.getByRole("button", {name:"Xem yêu cầu"}));
 expect(onOpenUsers).toHaveBeenCalled();
 fireEvent.click(within(nudges).getByText("2 hồ sơ mới chưa sàng lọc · Engineer"));
 expect(onOpenJob).toHaveBeenCalledWith(job);
});
