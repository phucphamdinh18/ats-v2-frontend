import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import BoschJobDetail from "../components/bosch-job-detail";
import type { Job } from "../lib/policy";
import { LanguageProvider, useLanguage } from "../components/language";
const { listRecruitingTeam, offerWorkflow } = vi.hoisted(() => ({ listRecruitingTeam: vi.fn(), offerWorkflow: vi.fn() }));
vi.mock("../lib/offer-approval", async (original) => ({
 ...await original<typeof import("../lib/offer-approval")>(), offerWorkflow,
}));
vi.mock("../lib/admin-jobs", async (original) => ({
 ...await original<typeof import("../lib/admin-jobs")>(), listRecruitingTeam,
}));
afterEach(() => {
 cleanup();
 sessionStorage.clear();
 localStorage.removeItem("ats.locale");
 listRecruitingTeam.mockReset();
 offerWorkflow.mockReset();
});
const job = {id:"job-1", job_code:"JOB-1001", title:"Senior Embedded Software Engineer (EPC)", status:"OPEN", location:"Ho Chi Minh City",business_unit:"EPC – Embedded Systems",req_date:"2026-10-10"};
const next = {id:"job-2",job_code:"JOB-1002",title:"Software Tester",status:"DRAFT"};
it("shows the reference Job ID layout and navigates with actual Job data",()=>{
 const onBack=vi.fn(),onSelectJob=vi.fn(),onModule=vi.fn();
 render(<BoschJobDetail job={job} onBack={onBack} onModule={onModule} canViewOffers canAdmin><div>Pipeline Fixture</div></BoschJobDetail>);
 expect(screen.getByRole("heading",{name:"Senior Embedded Software Engineer (EPC)"})).toBeTruthy();
 expect(screen.getByText("EPC – Embedded Systems")).toBeTruthy();
 expect(screen.getByText("Pipeline Fixture")).toBeTruthy();
 expect(screen.getByRole("navigation",{name:"Các tab của Job"})).toBeTruthy();
 expect(screen.getByText("Đang tuyển")).toBeTruthy();
 fireEvent.click(screen.getByRole("button",{name:"Quay lại Bảng Master"}));
 expect(onBack).toHaveBeenCalledTimes(1);
 expect(screen.queryByRole("combobox",{name:"Chọn Job cho Hiring Pipeline"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Phỏng vấn"}));
 expect(screen.getByRole("tab",{name:"Lịch nội bộ"}).getAttribute("aria-selected")).toBe("true");
 expect(screen.getByRole("heading",{name:"Lập lịch phỏng vấn"})).toBeTruthy();
 expect(screen.getByRole("heading",{name:"Đặt lịch phỏng vấn"})).toBeTruthy();
 expect(screen.queryByRole("button",{name:/Mở lịch phỏng vấn|Full interview worklist/})).toBeNull();
 fireEvent.click(screen.getByRole("tab",{name:"Thư mời ứng viên"}));
 expect(screen.getByRole("tab",{name:"Thư mời ứng viên"}).getAttribute("aria-selected")).toBe("true");
 expect(screen.getByRole("tabpanel",{name:"Thư mời ứng viên"})).toBeTruthy();
 fireEvent.click(screen.getByRole("tab",{name:"Feedback"}));
 expect(screen.getByRole("tab",{name:"Feedback"}).getAttribute("aria-selected")).toBe("true");
 expect(screen.getByRole("tabpanel",{name:"Feedback"})).toBeTruthy();
 const interviewViews = screen.getByRole("tablist", { name: "Các chế độ phỏng vấn" });
 expect(within(interviewViews).getAllByRole("tab").map((item) => item.textContent))
   .toEqual(["Lịch nội bộ", "Thư mời ứng viên", "Feedback"]);
 const sections = screen.getByRole("navigation", { name: "Các tab của Job" });
 const detailsTab = within(sections).getByRole("button", { name: "Chi tiết Job" });
 expect(within(sections).getAllByRole("button").map((item) => item.textContent)).toEqual([
   "Pipeline", "Chi tiết Job", "Phỏng vấn", "Offers", "Nhóm & Quyền", "Hoạt động",
 ]);
 fireEvent.click(detailsTab);
 expect(detailsTab.getAttribute("aria-current")).toBe("page");
 expect(screen.getByRole("heading", { name: "Chi tiết Job" })).toBeTruthy();
 expect(screen.queryByRole("heading", { name: "Recruitment Analysis" })).toBeNull();
 fireEvent.click(within(sections).getByRole("button", { name: "Pipeline" }));
 fireEvent.click(screen.getByRole("tab", { name: "Báo cáo tuần" }));
 expect(screen.getByRole("region", { name: "Hoạt động theo tuần" })).toBeTruthy();
 expect(screen.queryByRole("tablist", { name: "Các chế độ phỏng vấn" })).toBeNull();
 fireEvent.click(screen.getByRole("tab", { name: "Hiring pipeline" }));
 fireEvent.click(within(sections).getByRole("button", { name: "Phỏng vấn" }));
 expect(screen.getByRole("tabpanel", { name: "Feedback" })).toBeTruthy();
 fireEvent.click(screen.getByRole("tab",{name:"Lịch nội bộ"}));
 expect(screen.getByRole("tab",{name:"Lịch nội bộ"}).getAttribute("aria-selected")).toBe("true");
 expect(onModule).not.toHaveBeenCalled();
});
it("hides unauthorized Offer navigation on Job Detail",()=>{
 render(<BoschJobDetail job={job} onBack={vi.fn()} onModule={vi.fn()} canViewOffers={false} canAdmin={false}><span>Work</span></BoschJobDetail>);
 expect(screen.queryByRole("button",{name:"Offers"})).toBeNull();
});


it("Job Details shows requisition metadata from the weekly report fields and no SLA", () => {
 const rich: Job = {...job, level:52, function_group:"Tech/Product", request_type:"REPLACEMENT", replacement_for:"Previous engineer", hiring_season:"Normal Time", priority:"HIGH", headcount:3, section:"MS/ESB", talent_supply_model:"INTERNAL_MOBILITY", approved_date:"2026-11-02"};
 render(<BoschJobDetail job={rich} onBack={vi.fn()} onModule={vi.fn()} canViewOffers={false} canAdmin={false}><span>Pipeline</span></BoschJobDetail>);
 fireEvent.click(screen.getByRole("button",{name:"Chi tiết Job"}));
 const detail=screen.getByRole("region",{name:"Chi tiết Job"});
 expect(detail.textContent).toContain("Previous engineer");
 expect(detail.textContent).toContain("Internal Mobility");
 expect(detail.textContent).toContain("MS/ESB");
 expect(detail.textContent).toContain("L52");
 expect(detail.textContent).not.toContain("SLA");
 expect(detail.textContent).not.toContain("On time");
});
it("returns to Pipeline when the session used the removed Sourcing tab", () => {
 sessionStorage.setItem("ats-v2:job-detail-tab:job-1", JSON.stringify("sourcing"));
 render(<BoschJobDetail job={job} onBack={vi.fn()} canViewOffers={false} canAdmin={false}><span>Pipeline fixture</span></BoschJobDetail>);
 expect(screen.getByRole("button", { name: "Pipeline" }).getAttribute("aria-current")).toBe("page");
 expect(screen.getByText("Pipeline fixture")).toBeTruthy();
 expect(screen.queryByRole("button", { name: "Nguồn tuyển" })).toBeNull();
});

it("after F5 (restoreLastTab) reopens the tab that was in use", () => {
 sessionStorage.setItem("ats-v2:job-detail-tab:job-1", JSON.stringify("activity"));
 render(<BoschJobDetail job={job} onBack={vi.fn()} canViewOffers={false} canAdmin={false} canManageApplications restoreLastTab><span>Pipeline fixture</span></BoschJobDetail>);
 expect(screen.getByRole("button", { name: "Hoạt động" }).getAttribute("aria-current")).toBe("page");
});
it("always reopens a Job on Pipeline › Hiring pipeline, whatever tab was used last", () => {
 sessionStorage.setItem("ats-v2:job-detail-tab:job-1", JSON.stringify("activity"));
 sessionStorage.setItem("ats-v2:job-pipeline-view:job-1", JSON.stringify("weekly"));
 const first = render(<BoschJobDetail job={job} onBack={vi.fn()} canViewOffers={false} canAdmin={false} canManageApplications><span>Pipeline fixture</span></BoschJobDetail>);
 fireEvent.click(screen.getByRole("button", { name: "Hoạt động" }));
 first.unmount();
 render(<BoschJobDetail job={job} onBack={vi.fn()} canViewOffers={false} canAdmin={false} canManageApplications><span>Pipeline fixture</span></BoschJobDetail>);
 expect(screen.getByRole("button", { name: "Pipeline" }).getAttribute("aria-current")).toBe("page");
 expect(screen.getByRole("tab", { name: "Hiring pipeline" }).getAttribute("aria-selected")).toBe("true");
 expect(screen.getByText("Pipeline fixture")).toBeTruthy();
});
it.each(["HIRING_MANAGER", "INTERVIEWER", "OFFER_APPROVER"])("shows %s the recruiting roster while keeping Analysis data restricted", async (role) => {
 sessionStorage.setItem("ats-v2:job-detail-tab:job-1", JSON.stringify("analysis"));
 listRecruitingTeam.mockResolvedValue({ members: [
   { user_id: "team-1", display_name: "Test Recruiter", email: "recruiter@example.test", role: "TA_RECRUITER", ta_assignment: "PRIMARY" },
   { user_id: "team-2", display_name: "Test Reviewer", email: "reviewer@example.test", role: "INTERVIEWER" },
   { user_id: "team-3", display_name: "Test Approver", email: "approver@example.test", role: "OFFER_APPROVER" },
 ] });
 render(<BoschJobDetail job={job} onBack={vi.fn()} onModule={vi.fn()}
   canViewOffers={false} canManageApplications={false} roles={[role]} canAdmin={false}><span>Pipeline</span></BoschJobDetail>);
 expect(screen.getByRole("button",{name:"Pipeline"}).getAttribute("aria-current")).toBe("page");
 expect(screen.getByRole("button",{name:"Hoạt động"})).toBeTruthy();
 expect(screen.queryByRole("button",{name:"Offers"})).toBeNull();
 const detailsTab = screen.getByRole("button", { name: "Chi tiết Job" });
 fireEvent.click(detailsTab);
 expect(screen.getByText("Yêu cầu tuyển dụng")).toBeTruthy();
 expect(screen.queryByRole("heading", { name: "Phân tích tuyển dụng" })).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Nhóm & Quyền"}));
 const roster = within(await screen.findByRole("region", { name: "Team & Access" }));
 const hiringTeam = within(roster.getByRole("region", { name: "Hiring team" }));
 expect(await hiringTeam.findByText("Test Reviewer")).toBeTruthy();
 expect(hiringTeam.getByText("Interviewer")).toBeTruthy();
 expect(roster.getByText("Test Approver")).toBeTruthy();
 expect(hiringTeam.getByText("reviewer@example.test")).toBeTruthy();
 expect(roster.getByText("approver@example.test")).toBeTruthy();
 expect(roster.queryByRole("button", { name: "Thêm thành viên" })).toBeNull();
 expect(screen.queryByRole("button", { name: "Thao tác Job" })).toBeNull();
 const team = within(roster.getByRole("region", { name: "Đội ngũ TA" }));
 expect(team.getByText("Test Recruiter")).toBeTruthy();
 expect(team.getByText("recruiter@example.test")).toBeTruthy();
 expect(team.getByText("TA chính")).toBeTruthy();
 expect(listRecruitingTeam).toHaveBeenCalledWith(job.id);
 expect(screen.queryByRole("button",{name:"Quản lý phân quyền"})).toBeNull();
 expect(team.queryByRole("button")).toBeNull();
});


function EnglishToggle() {
 const { setLocale } = useLanguage();
 return <button type="button" onClick={() => setLocale("en")}>Switch English</button>;
}
it("switches Job Detail metadata, tabs and permission labels from VI to EN", () => {
 render(<LanguageProvider><EnglishToggle/><BoschJobDetail job={job}
   onBack={vi.fn()} onModule={vi.fn()} canViewOffers={false} canAdmin={false}>
   <span>Pipeline fixture</span>
 </BoschJobDetail></LanguageProvider>);
 expect(screen.getByRole("button", { name: "Chi tiết Job" })).toBeTruthy();
 fireEvent.click(screen.getByRole("button", { name: "Switch English" }));
 expect(screen.getByRole("button", { name: "Job Details" })).toBeTruthy();
 expect(screen.queryByRole("button", { name: "Recruitment Analysis" })).toBeNull();
 expect(screen.queryByRole("button", { name: "Sourcing" })).toBeNull();
 expect(screen.getByText("Open")).toBeTruthy();
 fireEvent.click(screen.getByRole("button", { name: "Job Details" }));
 expect(screen.getByText("Hiring request")).toBeTruthy();
 expect(screen.getByRole("region", { name: "Job Details" })).toBeTruthy();
});

it("opens the selected version's authorized Offer history in Job Activity", async () => {
 const proposal = {
   id: "offer-2", job_id: job.id, candidate_name: "Test candidate", version: 2,
   events: [{ type: "APPROVED", actor_name: "Test approver", at: "2026-12-04T10:00:00Z" }],
 };
 offerWorkflow.mockResolvedValueOnce([proposal, { ...proposal, id: "outside", job_id: next.id, candidate_name: "Other Job candidate" }]);
 offerWorkflow.mockResolvedValueOnce([proposal]);
 render(<BoschJobDetail job={job} onBack={vi.fn()} canViewOffers canAdmin><span>Work</span></BoschJobDetail>);
 fireEvent.click(screen.getByRole("button", { name: "Hoạt động" }));
 fireEvent.click(screen.getByRole("button", { name: "Đề xuất Offer" }));
 const offer = await screen.findByRole("button", { name: "Test candidate · v2" });
 expect(screen.queryByText("Other Job candidate")).toBeNull();
 expect(offerWorkflow).toHaveBeenCalledWith({ action: "list", job_id: job.id, limit: 25, offset: 0 });
 fireEvent.click(offer);
 expect(await screen.findByText("APPROVED")).toBeTruthy();
 expect(screen.getByText("Test approver")).toBeTruthy();
 expect(screen.getByText(/GMT\+7/)).toBeTruthy();
 expect(offerWorkflow).toHaveBeenLastCalledWith({ action: "detail", offer_id: proposal.id });
});

it("keeps Offer activity hidden for users without Offer access", () => {
 render(<BoschJobDetail job={job} onBack={vi.fn()} canViewOffers={false} canAdmin={false}><span>Work</span></BoschJobDetail>);
 fireEvent.click(screen.getByRole("button", { name: "Hoạt động" }));
 expect(screen.queryByRole("button", { name: "Đề xuất Offer" })).toBeNull();
 expect(offerWorkflow).not.toHaveBeenCalled();
});
