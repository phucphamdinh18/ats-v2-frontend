import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  within,
} from "@testing-library/react";
import { LanguageProvider } from "@/components/language";
import OfferApprovalWorkspace from "@/components/offer-approval-workspace";
import { ApiError } from "@/lib/supabase";
const mock = vi.hoisted(() => ({
  roles: [] as string[],
  active: true,
  api: vi.fn(),
  rounds: vi.fn(),
  feedback: vi.fn(),
  board: vi.fn(),
  authEvent: null as null | ((e: string) => void),
  session: true,
}));
const offerId = "1a447c1f-55eb-4546-89ee-4490dc98da6f",
  userId = "81360951-2970-430b-a06e-5d762a418753",
  jobId = "2a447c1f-55eb-4546-89ee-4490dc98da6f";
const fields = {
  level: "L6",
  department: "TEST Dept",
  function: "Engineering",
  salary: 60000000,
  currency: "VND",
  salary_period: "MONTH",
  start_date: "2026-12-01",
};
const proposal = (status = "PENDING") => ({
  id: offerId,
  application_id: offerId,
  candidate_name: "TEST Candidate",
  job_title: "TEST Job",
  job_id: jobId,
  status,
  version: 1,
  revision: 1,
  fields,
  snapshot: {
    ...fields,
    candidate_name: "TEST Candidate",
    candidate_email: "candidate@example.invalid",
    job_title: "TEST Job",
    job_id: jobId,
  },
  approver_id: userId,
  template_id: offerId,
  decision_note: null,
  created_at: "2026-11-16T00:00:00Z",
  sent_at: null,
  can_edit: status === "DRAFT",
  can_approve: status === "PENDING",
  deliveries: [],
  events: [],
});
vi.mock("@/lib/supabase", () => {
  class ApiError extends Error {
    constructor(
      message: string,
      public status?: number,
    ) {
      super(message);
    }
  }
  return {
    ApiError,
    getClient: () => ({
      auth: {
        getSession: async () => ({
          data: {
            session: mock.session
              ? { user: { id: userId, email: "approver@example.invalid" } }
              : null,
          },
          error: null,
        }),
        onAuthStateChange: (fn: (e: string) => void) => {
          mock.authEvent = fn;
          return { data: { subscription: { unsubscribe() {} } } };
        },
        signOut: async () => {
          mock.authEvent?.("SIGNED_OUT");
          return { error: null };
        },
        signInWithOAuth: vi.fn(),
      },
      from: (name: string) => {
        const data =
          name === "app_users"
            ? { is_active: mock.active }
            : name === "user_roles"
              ? mock.roles.map((role) => ({ role }))
              : [
                  {
                    id: jobId,
                    job_code: "TEST",
                    title: "TEST Job",
                    status: "OPEN",
                  },
                ];
        const query = {
          select: () => query,
          eq: () => query,
          order: () => query,
          limit: async () => ({ data, error: null }),
          maybeSingle: async () => ({ data, error: null }),
          then: (resolve: (x: unknown) => unknown) =>
            Promise.resolve({ data, error: null }).then(resolve),
        };
        return query;
      },
    }),
  };
});
vi.mock("@/lib/offer-approval", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  offerWorkflow: (body: unknown) => mock.api(body),
}));
vi.mock("@/lib/interviews", () => ({
  listInterviewWorklist: (...args: unknown[]) => mock.rounds(...args),
  listInterviewFeedback: (...args: unknown[]) => mock.feedback(...args),
}));
vi.mock("@/lib/applications", () => ({
  applicationDetail: async (_jobId: string, applicationId: string) => ({
    application: { application_id: applicationId, stage: "INTERVIEW" },
  }),
}));
vi.mock("@/lib/offers", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listOfferBoard: (job: string) => mock.board(job),
}));
function renderPage(embedded = false) {
  return render(
    <LanguageProvider>
      <OfferApprovalWorkspace
        embedded={embedded}
        scopedJob={
          embedded
            ? { id: jobId, job_code: "TEST", title: "TEST Job", status: "OPEN" }
            : undefined
        }
      />
    </LanguageProvider>,
  );
}
beforeEach(() => {
  localStorage.clear();
  mock.roles = [];
  mock.active = true;
  mock.session = true;
  mock.api.mockReset();
  mock.rounds.mockReset().mockResolvedValue([]);
  mock.feedback.mockReset().mockResolvedValue([]);
  mock.board.mockReset().mockResolvedValue({
    applications: [
      {
        offer_status: "READY",
        application: {
          application_id: offerId,
          candidate_name: "TEST Candidate",
          stage: "OFFER",
          status: "ACTIVE",
        },
      },
    ],
  });
  window.history.replaceState(null, "", "/offer-approval/?offer=" + offerId);
  mock.api.mockImplementation(async (body: { action: string }) =>
    body.action === "list" || body.action === "detail"
      ? [proposal()]
      : body.action === "setup"
        ? {
            approvers: [{ id: offerId, display_name: "TEST DH" }],
            templates: [{ id: offerId, name: "TEST Letter", version: 1 }],
          }
        : { offer_id: offerId },
  );
});
afterEach(cleanup);
describe("Offer approval workflow", () => {
  it.each(["PENDING", "APPROVED", "SENT", "ACCEPTED"])(
    "keeps approval requests in ATS only and never shows a queued approval email for status %s",
    async (status) => {
      mock.roles = ["ADMIN"];
      const proposalWithDeliveries = {
        ...proposal(status),
        deliveries: [
          {
            id: "approval-email",
            kind: "APPROVAL_REQUEST",
            state: "PENDING",
            drive_pdf_id: null,
          },
          {
            id: "candidate-letter",
            kind: "OFFER_LETTER",
            state: "SENT",
            drive_pdf_id: "test-letter-pdf",
          },
        ].slice(0, ["SENT", "ACCEPTED"].includes(status) ? 2 : 1),
      };
      mock.api.mockImplementation(async ({ action }) =>
        ["list", "detail"].includes(action)
          ? [proposalWithDeliveries]
          : { approvers: [], templates: [] },
      );

      renderPage();
      await screen.findByText("TEST Candidate", { selector: "h2" });

      expect(screen.queryByText("Email mời duyệt nội bộ")).toBeNull();
      expect(screen.queryByText("Đang chờ gửi email")).toBeNull();
      if (!["SENT", "ACCEPTED"].includes(status)) {
        expect(screen.queryByText(/Email và tài liệu/)).toBeNull();
      }
      if (["SENT", "ACCEPTED"].includes(status)) {
        expect(screen.getByRole("link", { name: "Mở Offer Letter trên Drive" })).toBeTruthy();
      }
    },
  );
  it("assigned approver without global role sees no recruiter/admin forms", async () => {
    renderPage();
    await screen.findByRole("button", { name: "Phê duyệt" });
    expect(
      screen.queryByRole("heading", { name: "Tạo Offer Proposal" }),
    ).toBeNull();
    expect(
      screen.queryByRole("heading", { name: "Admin: Người duyệt và mẫu thư" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Từ chối" }).hasAttribute("disabled"),
    ).toBe(true);
  });
  it("unknown approval outcome freezes and retries the same request ID", async () => {
    let attempts = 0,
      approved = false;
    mock.api.mockImplementation(async (body: { action: string }) => {
      if (body.action === "decide") {
        if (++attempts === 1) throw new ApiError("Network outcome unknown");
        approved = true;
        return { offer_id: offerId };
      }
      return [proposal(approved ? "APPROVED" : "PENDING")];
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Phê duyệt" }));
    const retry = await screen.findByRole("button", {
      name: "Thử lại đúng yêu cầu",
    });
    expect(
      screen
        .getByRole("button", { name: "Phê duyệt" })
        .hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(retry);
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Thử lại đúng yêu cầu" }),
      ).toBeNull(),
    );
    const writes = mock.api.mock.calls
      .map((x) => x[0])
      .filter((x) => x.action === "decide");
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(screen.queryByRole("cell", { name: "Ứng viên đồng ý" })).toBeNull();
    expect(screen.getAllByText("Đã duyệt nội bộ").length).toBeGreaterThan(0);
  });
  it("reject requires comment and submits only a rejection", async () => {
    renderPage();
    await screen.findByRole("button", { name: "Phê duyệt" });
    fireEvent.change(
      screen.getByRole("textbox", { name: "Nhận xét; bắt buộc khi từ chối" }),
      { target: { value: "Revise salary" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Từ chối" }));
    await waitFor(() =>
      expect(
        mock.api.mock.calls.some(
          (x) =>
            x[0].action === "decide" &&
            x[0].approve === false &&
            x[0].note === "Revise salary",
        ),
      ).toBe(true),
    );
  });
  it("keeps signed-in identity but clears offer data after a 403", async () => {
    mock.api.mockImplementation(async (body: { action: string }) => {
      if (body.action === "detail")
        throw new ApiError("OFFER_APPROVAL_REQUIRED", 403);
      return [proposal()];
    });
    renderPage();
    await screen.findByRole("alert");
    expect(screen.queryByText("TEST Candidate")).toBeNull();
  });
  it("refresh failure after save never offers to resubmit", async () => {
    let saved = false;
    mock.api.mockImplementation(async (body: { action: string }) => {
      if (body.action === "decide") {
        saved = true;
        return { offer_id: offerId };
      }
      if (saved) throw new ApiError("read unavailable", 503);
      return [proposal()];
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Phê duyệt" }));
    await screen.findByText(/Đã lưu, nhưng chưa tải lại được dữ liệu/);
    expect(
      screen.queryByRole("button", { name: "Thử lại đúng yêu cầu" }),
    ).toBeNull();
    expect(
      mock.api.mock.calls.filter((x) => x[0].action === "decide"),
    ).toHaveLength(1);
  });
  it.each([false, true])(
    "TA creates a draft in the approval workspace (embedded=%s)",
    async (embedded) => {
      mock.roles = ["TA_RECRUITER"];
      window.history.replaceState(null, "", "/offer-approval/");
      let saved = false;
      mock.api.mockImplementation(async (body: { action: string }) => {
        if (body.action === "draft") {
          saved = true;
          return { offer_id: offerId };
        }
        if (body.action === "setup")
          return {
            approvers: [{ id: offerId, display_name: "TEST DH" }],
            templates: [{ id: offerId, name: "TEST Letter", version: 1 }],
          };
        return saved ? [proposal("DRAFT")] : [];
      });
      renderPage(embedded);
      fireEvent.click(
        await screen.findByRole("button", { name: "Tạo đề xuất" }),
      );
      if (embedded) {
        expect(
          screen.queryByRole("heading", { name: "Chi tiết đề xuất" }),
        ).toBeNull();
        expect(screen.queryByRole("table")).toBeNull();
        expect(
          screen.getByRole("heading", { name: "Tạo Offer Proposal" }),
        ).toBeTruthy();
        fireEvent.click(
          screen.getByRole("button", { name: "Quay lại danh sách" }),
        );
        expect(
          screen.getByRole("heading", { name: "Chi tiết đề xuất" }),
        ).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Tạo đề xuất" }));
      }
      const candidate = await screen.findByRole("combobox", {
        name: "Ứng viên đang ở cột Offer",
      });
      await screen.findByRole("option", { name: "TEST Candidate" });
      fireEvent.change(candidate, { target: { value: offerId } });
      for (const [label, value] of [
        ["Level", "L6"],
        ["Bộ phận", "TEST Dept"],
        ["Function", "Engineering"],
        ["Mức lương", "60000000"],
        ["Ngày dự kiến onboard", "2026-12-01"],
      ])
        fireEvent.change(screen.getByLabelText(label), { target: { value } });
      if (embedded)
        expect(screen.getByRole("heading", { name: "Phê duyệt" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Lưu nháp" }));
      await waitFor(() =>
        expect(mock.api.mock.calls.some((x) => x[0].action === "draft")).toBe(
          true,
        ),
      );
      const body = mock.api.mock.calls
        .map((x) => x[0])
        .find((x) => x.action === "draft");
      expect(body.application_id).toBe(offerId);
      expect(body.fields).toMatchObject(fields);
      expect(body.fields).not.toHaveProperty("benefits");
      expect(body.fields).not.toHaveProperty("notes");
      expect(body.request_id).toMatch(/^[a-f0-9-]{36}$/);
      if (embedded) {
        await screen.findByRole("heading", { name: "Rà soát đề xuất Offer" });
        await screen.findByText("Chưa có feedback đã gửi.");
        expect(
          screen.queryByRole("heading", { name: "Tạo Offer Proposal" }),
        ).toBeNull();
        expect(screen.queryByRole("table")).toBeNull();
        fireEvent.click(
          screen.getByRole("button", { name: "Quay lại danh sách" }),
        );
        expect(
          screen.getByRole("heading", { name: "Chi tiết đề xuất" }),
        ).toBeTruthy();
      } else {
        await screen.findByRole("button", { name: "Rà soát đề xuất" });
      }
      expect(screen.queryByLabelText("Application UUID")).toBeNull();
    },
  );
  it("keeps candidates outside Offer out of the Job proposal form", async () => {
    mock.roles = ["TA_RECRUITER"];
    mock.board.mockResolvedValue({
      applications: [
        {
          offer_status: "READY",
          application: {
            application_id: offerId,
            candidate_name: "Still in Interview",
            stage: "INTERVIEW",
            status: "ACTIVE",
          },
        },
        ...Array.from({ length: 25 }, (_, index) => ({
          offer_status: "READY",
          application: {
            application_id: `candidate-${index}`,
            candidate_name: `Eligible candidate ${index}`,
            stage: "OFFER",
            status: "ACTIVE",
          },
        })),
        {
          offer_status: "READY",
          application: {
            application_id: userId,
            candidate_name: "Offer candidate",
            stage: "OFFER",
            status: "ACTIVE",
          },
        },
      ],
    });
    renderPage(true);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo đề xuất" }));
    expect(
      await screen.findByRole("option", { name: "Offer candidate" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("option", { name: "Still in Interview" }),
    ).toBeNull();
    expect(
      screen.getAllByRole("combobox", { name: "Ứng viên đang ở cột Offer" }),
    ).toHaveLength(1);
    expect(screen.queryByLabelText("Tìm ứng viên trong Job")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Trang ứng viên tiếp" }),
    ).toBeNull();
    expect(mock.board).toHaveBeenCalledWith(jobId);
    expect(
      (screen.getByRole("button", { name: "Lưu nháp" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("keeps the empty proposal layout compact and uses New proposal as the creation entry point", async () => {
    mock.roles = ["TA_RECRUITER"];
    mock.api.mockImplementation(async (body: { action: string }) =>
      body.action === "list" || body.action === "detail"
        ? []
        : { approvers: [], templates: [] },
    );
    renderPage(true);
    await screen.findByText("Job này chưa có Offer Proposal.");
    expect(screen.getAllByText("Đưa ứng viên vào cột Offer, rồi chọn Tạo đề xuất.").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "TEST Candidate" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tạo đề xuất" }));
    expect(
      await screen.findByRole("option", { name: "TEST Candidate" }),
    ).toBeTruthy();
    expect(screen.queryByText("History")).toBeNull();
    expect(
      mock.api.mock.calls.some(([command]) => command.action === "draft"),
    ).toBe(false);
  });

  it("logout removes the proposal and all write controls", async () => {
    renderPage();
    await screen.findByRole("button", { name: "Phê duyệt" });
    fireEvent.click(screen.getByRole("button", { name: "Đăng xuất" }));
    await screen.findByRole("button", { name: "Đăng nhập bằng Google" });
    expect(screen.queryByRole("button", { name: "Phê duyệt" })).toBeNull();
    expect(screen.queryByText("TEST Candidate")).toBeNull();
  });
});

it("embedded proposals use the parent Offers shell and retain approval controls", async () => {
  const view = render(
    <LanguageProvider>
      <OfferApprovalWorkspace embedded />
    </LanguageProvider>,
  );
  await screen.findByRole("button", { name: "Phê duyệt" });
  expect(view.container.querySelector("main")).toBeNull();
  expect(screen.queryByRole("link", { name: "Về ATS" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Đăng xuất" })).toBeNull();
  expect(screen.getByText("Bạn được chỉ định duyệt")).toBeTruthy();
  fireEvent.change(
    screen.getByRole("textbox", { name: "Tìm đề xuất trong trang" }),
    { target: { value: "no-match" } },
  );
  expect(screen.queryByRole("button", { name: "TEST Candidate" })).toBeNull();
  expect(screen.getByRole("button", { name: "Phê duyệt" })).toBeTruthy();
  expect(
    mock.api.mock.calls.filter((x) =>
      ["draft", "submit", "decide"].includes(x[0].action),
    ),
  ).toHaveLength(0);
});
it("recruiter explicitly opens the composer and retains unsaved fields after closing", async () => {
  mock.roles = ["TA_RECRUITER"];
  window.history.replaceState(null, "", "/offer-approval/");
  renderPage();
  const create = await screen.findByRole("button", {
    name: "Tạo đề xuất",
  });
  expect(screen.queryByRole("button", { name: "Lưu nháp" })).toBeNull();
  fireEvent.click(create);
  fireEvent.change(screen.getByLabelText("Level"), {
    target: { value: "L52" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Đóng form đề xuất" }));
  fireEvent.click(create);
  expect((screen.getByLabelText("Level") as HTMLInputElement).value).toBe(
    "L52",
  );
  expect(
    mock.api.mock.calls.filter((x) => x[0].action === "draft"),
  ).toHaveLength(0);
});

it("scopes every list page to the current Job and locks the draft Job", async () => {
  mock.roles = ["TA_RECRUITER"];
  window.history.replaceState(null, "", "/");
  render(
    <LanguageProvider>
      <OfferApprovalWorkspace
        embedded
        scopedJob={{
          id: jobId,
          title: "TEST Job",
          job_code: "TEST",
          status: "OPEN",
        }}
      />
    </LanguageProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Tạo đề xuất" }));
  expect(screen.queryByRole("combobox", { name: "Job" })).toBeNull();
  expect(
    mock.api.mock.calls
      .filter((x) => x[0].action === "list")
      .every((x) => x[0].job_id === jobId),
  ).toBe(true);
  expect(
    mock.api.mock.calls.some(
      (x) => x[0].action === "setup" && x[0].job_id === jobId,
    ),
  ).toBe(true);
});
it("does not display a proposal returned for a different Job", async () => {
  mock.api.mockImplementation(async (body: { action: string }) =>
    body.action === "list" ? [{ ...proposal(), job_id: "other-job" }] : [],
  );
  render(
    <LanguageProvider>
      <OfferApprovalWorkspace
        embedded
        scopedJob={{
          id: jobId,
          title: "TEST Job",
          job_code: "TEST",
          status: "OPEN",
        }}
      />
    </LanguageProvider>,
  );
  await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: "TEST Candidate" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Phê duyệt" })).toBeNull();
});

it("rejects a detail belonging to another Job even when its offer id is in a link", async () => {
  mock.api.mockImplementation(async (body: { action: string }) =>
    body.action === "detail"
      ? [
          {
            ...proposal(),
            job_id: "other-job",
            candidate_name: "Other private candidate",
            snapshot: null,
          },
        ]
      : [proposal()],
  );
  render(
    <LanguageProvider>
      <OfferApprovalWorkspace
        embedded
        scopedJob={{
          id: jobId,
          title: "TEST Job",
          job_code: "TEST",
          status: "OPEN",
        }}
      />
    </LanguageProvider>,
  );
  await screen.findByRole("alert");
  expect(screen.queryByText("Other private candidate")).toBeNull();
  expect(screen.queryByRole("button", { name: "Phê duyệt" })).toBeNull();
});

describe("Job Offer proposals and review", () => {
  it.each([
    ["PENDING", "Chờ duyệt"],
    ["APPROVED", "Đã duyệt"],
  ])(
    "shows the %s milestone and leaves the candidate letter and response unsent",
    async (status, milestone) => {
      mock.api.mockResolvedValue([proposal(status)]);
      renderPage(true);
      const plan = await screen.findByRole("list", {
        name: "Tiến trình đề xuất",
      });
      expect(
        within(plan)
          .getByText(milestone)
          .closest("li")
          ?.getAttribute("aria-current"),
      ).toBe("step");
      expect(screen.getAllByText("Chưa gửi")).toHaveLength(2);
    },
  );

  it("shows a failed Offer Letter delivery in the summary instead of Not sent", async () => {
    mock.api.mockResolvedValue([
      {
        ...proposal("APPROVED"),
        deliveries: [
          { id: "letter", kind: "OFFER_LETTER", state: "FAILED", drive_pdf_id: null },
        ],
      },
    ]);
    renderPage(true);
    await screen.findByRole("list", { name: "Tiến trình đề xuất" });
    const facts = screen.getByText("Offer Letter", { selector: "dt" }).closest("div");
    expect(within(facts as HTMLElement).getByText("Gửi thất bại")).toBeTruthy();
    expect(screen.getAllByText("Chưa gửi")).toHaveLength(1);
  });

  it("shows an accepted response and only shows Hired after actual onboarding is recorded", async () => {
    mock.api.mockResolvedValue([
      {
        ...proposal("ACCEPTED"),
        sent_at: "2026-12-03T08:00:00Z",
        actual_onboarding_date: "2026-12-04",
        deliveries: [
          {
            id: "letter",
            kind: "OFFER_LETTER",
            state: "SENT",
            drive_pdf_id: null,
          },
        ],
      },
    ]);
    renderPage(true);
    await screen.findByText("TEST Candidate", { selector: "h3" });
    expect(screen.getByText("Đã onboard · 2026-12-04 · Đã tuyển")).toBeTruthy();
    expect(screen.queryByText("History")).toBeNull();
    const plan = screen.getByRole("list", { name: "Tiến trình đề xuất" });
    expect(within(plan).getAllByRole("listitem").every((step) => step.getAttribute("data-done") === "true")).toBe(true);
  });

  it("rechecks the Pipeline Offer column for an existing draft", async () => {
    mock.roles = ["ADMIN"];
    const readyBoard = await mock.board();
    mock.board.mockResolvedValue({ applications: [] });
    mock.api.mockImplementation(async ({ action }) =>
      action === "setup"
        ? { approvers: [], templates: [] }
        : [proposal("DRAFT")],
    );
    renderPage(true);
    fireEvent.click(
      await screen.findByRole("button", { name: "Xem đánh giá" }),
    );
    await screen.findByText(/Hồ sơ hiện không có trong cột Offer/);
    expect(
      (screen.getByRole("button", { name: "Gửi duyệt" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    mock.board.mockResolvedValue(readyBoard);
    fireEvent.click(
      screen.getByRole("button", { name: "Kiểm tra lại cột Offer" }),
    );
    await screen.findByText(/Hồ sơ đã ở cột Offer/);
    expect(
      screen.queryByText(/Hồ sơ hiện không có trong cột Offer/),
    ).toBeNull();
  });

  it("reviews only submitted feedback in the current application, flags disagreement, and blocks incomplete submission", async () => {
    mock.roles = ["ADMIN"];
    const round = {
      id: "round1",
      application_id: offerId,
      job_id: jobId,
      status: "COMPLETED",
      round_number: 2,
      starts_at: "2026-11-25T03:00:00Z",
      participants: [
        { id: "author1", role: "HIRING_MANAGER" },
        { id: "author2", role: "INTERVIEWER" },
      ],
    };
    mock.rounds.mockResolvedValue([
      round,
      { ...round, id: "other-job-round", job_id: "other-job" },
    ]);
    mock.feedback.mockResolvedValue([
      {
        id: "f1",
        interview_id: round.id,
        interviewer_id: "author1",
        interviewer_name: "Reviewer A",
        score: 4,
        recommendation: "YES",
        summary:
          "ats-feedback-html:v1\n<ul><li><strong>Supports next step</strong></li></ul>",
        strengths: "Evidence from round two",
        submitted_at: round.starts_at,
      },
      {
        id: "f2",
        interview_id: round.id,
        interviewer_id: "author2",
        interviewer_name: "Reviewer B",
        score: 3,
        recommendation: "NO",
        concerns: "Concern from round two",
        summary: "Recommends stopping",
        submitted_at: round.starts_at,
      },
      {
        id: "draft-feedback",
        interview_id: round.id,
        interviewer_name: "Draft reviewer",
      },
      {
        id: "wrong-round",
        interview_id: "other-round",
        interviewer_name: "Wrong reviewer",
        submitted_at: round.starts_at,
      },
    ]);
    let persistedDecision: string | undefined;
    let revision = 1;
    let state = "DRAFT";
    mock.api.mockImplementation(async ({ action, fields: input }) => {
      if (action === "setup")
        return {
          approvers: [{ id: offerId, display_name: "TEST DH" }],
          templates: [],
        };
      if (action === "draft") {
        persistedDecision = input.team_decision;
        revision += 1;
        return { offer_id: offerId };
      }
      if (action === "submit") {
        state = "PENDING";
        return { offer_id: offerId };
      }
      return [
        {
          ...proposal(state),
          approver_id: state === "DRAFT" ? null : offerId,
          revision,
          fields: {
            ...fields,
            benefits: "Private benefits",
            team_decision: persistedDecision,
          },
        },
      ];
    });
    renderPage(true);
    const viewAssessment = await screen.findByRole("button", {
      name: "Xem đánh giá",
    });
    expect(screen.queryByText("Supports next step")).toBeNull();
    fireEvent.click(viewAssessment);
    const excerpt = await screen.findByText("Supports next step", {
      selector: "summary span",
    });
    expect(screen.queryByText(/ats-feedback-html/)).toBeNull();
    const roundDetails = excerpt.closest("details")!;
    const fullSummary = within(roundDetails).getByText("Supports next step", {
      selector: "li strong",
    });
    expect(fullSummary.closest("ul")).toBeTruthy();
    expect(fullSummary.closest("summary")).toBeNull();
    expect(
      screen.getByText("Recommends stopping", { selector: "summary span" }),
    ).toBeTruthy();
    expect(
      screen.getByText("Có cả đề xuất tiếp tục và đề xuất dừng."),
    ).toBeTruthy();
    expect(screen.getByText(/Hiring Manager · Vòng 2/)).toBeTruthy();
    expect(screen.queryByText("Draft reviewer")).toBeNull();
    expect(screen.queryByText("Wrong reviewer")).toBeNull();
    expect(screen.queryByText("Private benefits")).toBeNull();
    expect(mock.rounds).toHaveBeenCalledWith("COMPLETED", 25, 0, offerId);
    expect(mock.feedback).toHaveBeenCalledExactlyOnceWith(round.id);
    expect(
      (screen.getByRole("button", { name: "Gửi duyệt" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(await screen.findByText(/Chọn DH\/CEO được cấp quyền/)).toBeTruthy();
    expect(screen.getByText(/Hồ sơ đã ở cột Offer/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Người duyệt DH / CEO"), {
      target: { value: offerId },
    });
    expect(screen.getByText(/Lưu quyết định Tiếp tục làm offer/)).toBeTruthy();
    for (const [label, value] of [
      ["Tạm giữ", "HOLD"],
      ["Không tiếp tục", "DECLINE"],
    ]) {
      fireEvent.click(screen.getByRole("radio", { name: label }));
      fireEvent.click(screen.getByRole("button", { name: "Lưu nháp" }));
      await waitFor(() =>
        expect(
          (
            screen.getByRole("button", {
              name: "Lưu nháp",
            }) as HTMLButtonElement
          ).disabled,
        ).toBe(false),
      );
      expect(persistedDecision).toBe(value);
      expect(
        (screen.getByRole("button", { name: "Gửi duyệt" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
    }
    expect(
      mock.api.mock.calls.some(([command]) => command.action === "submit"),
    ).toBe(false);
    fireEvent.click(screen.getByRole("radio", { name: "Tiếp tục làm offer" }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu nháp" }));
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Gửi duyệt" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    expect(
      mock.api.mock.calls.some(
        ([command]) =>
          command.action === "draft" &&
          command.expected_revision === 3 &&
          command.fields.team_decision === "PROCEED" &&
          command.fields.benefits === "Private benefits",
      ),
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Gửi duyệt" }));
    await waitFor(() =>
      expect(
        mock.api.mock.calls.some(
          ([command]) =>
            command.action === "submit" &&
            command.expected_revision === 4 &&
            command.approver_id === offerId &&
            !("template_id" in command),
        ),
      ).toBe(true),
    );
    await screen.findByRole("heading", { name: "Phê duyệt" });
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Gửi duyệt" })).toBeNull(),
    );
  });
});

it("queues the selected letter only when TA confirms sending an approved proposal", async () => {
  mock.roles = ["TA_RECRUITER"];
  let queued = false;
  mock.api.mockImplementation(async ({ action }) => {
    if (action === "setup")
      return {
        approvers: [],
        templates: [{ id: offerId, name: "TEST Letter", version: 1 }],
      };
    if (action === "send_letter") {
      queued = true;
      return { offer_id: offerId };
    }
    return [
      {
        ...proposal("APPROVED"),
        deliveries: queued
          ? [{ id: userId, kind: "OFFER_LETTER", state: "PENDING" }]
          : [],
      },
    ];
  });
  const confirmation = vi
    .spyOn(window, "confirm")
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  try {
    renderPage(true);
    const send = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Gửi Offer Letter",
    });
    expect(send.disabled).toBe(true);
    await screen.findByRole("option", { name: "TEST Letter · v1" });
    fireEvent.change(screen.getByLabelText("Mẫu Offer Letter"), {
      target: { value: offerId },
    });
    fireEvent.click(send);
    expect(queued).toBe(false);
    fireEvent.click(send);
    await screen.findByText("Đã xếp Offer Letter vào hàng đợi gửi.");
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Gửi Offer Letter" }),
      ).toBeNull(),
    );
    expect(
      mock.api.mock.calls.filter(
        ([command]) => command.action === "send_letter",
      ),
    ).toHaveLength(1);
  } finally {
    confirmation.mockRestore();
  }
});

it("records acceptance separately before TA confirms the actual onboarding date", async () => {
  mock.roles = ["TA_RECRUITER"];
  let accepted = false;
  let onboarded = false;
  mock.api.mockImplementation(async ({ action }) => {
    if (action === "setup") return { approvers: [], templates: [] };
    if (action === "respond") {
      accepted = true;
      return { offer_id: offerId };
    }
    if (action === "confirm_onboarding") {
      onboarded = true;
      return { offer_id: offerId };
    }
    return [{
      ...proposal(accepted ? "ACCEPTED" : "SENT"),
      can_record_response: !accepted,
      can_confirm_onboarding: accepted && !onboarded,
      actual_onboarding_date: onboarded ? "2026-01-01" : null,
    }];
  });
  renderPage(true);
  const response = await screen.findByLabelText("Kết quả phản hồi");
  expect(screen.queryByLabelText("Ngày onboard thực tế")).toBeNull();
  fireEvent.change(response, { target: { value: "ACCEPTED" } });
  fireEvent.click(screen.getByRole("button", { name: "Lưu phản hồi" }));
  const date = await screen.findByLabelText("Ngày onboard thực tế");
  const onboard = screen.getByRole<HTMLButtonElement>("button", { name: "Xác nhận onboard và chuyển Hired" });
  expect(onboard.disabled).toBe(true);
  expect(onboarded).toBe(false);
  fireEvent.change(date, { target: { value: "2026-01-01" } });
  fireEvent.click(onboard);
  await screen.findByText("Đã onboard · 2026-01-01 · Hired");
  expect(mock.api).toHaveBeenCalledWith(expect.objectContaining({ action: "respond", accept: true }));
  expect(mock.api).toHaveBeenCalledWith(expect.objectContaining({
    action: "confirm_onboarding",
    actual_onboarding_date: "2026-01-01",
  }));
});
