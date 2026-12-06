# Bosch ATS V2 — Project handoff for Claude

**Updated:** 5 December 2026  
> **Mới nhất (06/12/2026):** đọc [AI_HANDOFF.md](AI_HANDOFF.md) trước. Nhánh làm việc chung hiện tại là `preview/recruitment-report-dashboard-2026-12-06`; `preview/ats-unified-2026-11-25` đã gộp vào và không dùng nữa.

**Purpose:** Give an AI coding assistant the project map, operating rules, service references, and current workflows before it changes ATS V2.

## 1. Source of truth and current release

- **Repository:** [`phucphamdinh18/ats-v2-frontend`](https://github.com/phucphamdinh18/ats-v2-frontend)
- **Active review branch:** `preview/ats-unified-2026-11-25`
- **ATS Preview:** <https://phucphamdinh18.github.io/ats-v2-frontend/preview/>
- **Production root:** <https://phucphamdinh18.github.io/ats-v2-frontend/>
- **Latest Preview publish observed:** GitHub Actions workflow `Publish isolated Google Calendar preview`, run **#151**, succeeded. Preview source commit was `5b59639a7b822ab3e9c1920c8a3725f2e8115e51`; CI reported 21 passing test files and 184 passing tests.
- The Preview publish workflow is dispatched from `main`, with `preview_ref` set to the review branch. It keeps the already published production site at the root and builds the selected branch under `/preview/` against the test Supabase project. Do not run the production publish workflow to review a UI change.
- Current review branch includes the weekly-only Interview feedback period selector. Recruitment Analysis still supports both weekly and monthly periods.

**Authority order:** actual code on the target branch → deployed workflow/build record → live Supabase schema, RLS and Edge Functions → current docs in `docs/` → screenshots and chat history. If sources conflict, report the mismatch and verify before changing behavior.

## 2. What the system is

ATS V2 is Bosch's recruiting workspace. The maintained frontend is a Next.js App Router app with static export, React, strict TypeScript, and Supabase JS. GitHub Pages serves the production root and isolated Preview path. Supabase provides Postgres, Auth, RLS and Edge Functions. Google Calendar OAuth supports availability checks and interview events. Google Apps Script is used by the Preview Offer Letter delivery worker.

The browser uses only the Supabase **publishable** key and the signed-in user's JWT. Backend permissions and RLS are authoritative; hiding a button in the UI is not authorization.

## 3. Service map and what access to give

| Service | Reference | Safe starting access for Claude |
| --- | --- | --- |
| GitHub source | Repository above; review branch `preview/ats-unified-2026-11-25` | Repository read access first. If code edits are requested, work on the review branch; do not push to `main` or merge without an explicit request. |
| Supabase Preview/Test | Project ref `gizkwboagulytbmbkire`; <https://supabase.com/dashboard/project/gizkwboagulytbmbkire> | Test project only. Start read-only. Do not give production or organization-owner access. |
| Supabase production | Project ref `izchulqhmhqevfmuvqlx`; <https://supabase.com/dashboard/project/izchulqhmhqevfmuvqlx> | No access needed for routine Preview work. Use production only for an explicitly authorized production task. |
| Google Cloud / OAuth | Console: <https://console.cloud.google.com/>. The screenshot identifies the test project as **ATS Interview Calendar Test**. | Viewer access to the test project is sufficient for inspecting OAuth consent, redirect URIs, APIs and the test-user list. Do not share OAuth client secrets. |
| Offer Letter Apps Script | Existing user-owned Preview mail project; source in `docs/offer-letter-apps-script/` | Share the script project only if code review/editing is needed. Do not paste Script Properties or HMAC secrets into Claude. |
| Project documentation | This file and the dated files under `docs/` in the repository | Give Claude the repository docs; use the latest applicable file, not an old exported copy. |

Google Auth Platform showed the calendar test app in **Testing** mode with 5 test users at the time of the screenshot. An account must be in the OAuth test audience to authorize while the app is in Testing. This is separate from an ATS access request and separate from being assigned to a Job.

## 4. Data and secrets

Frontend build variables are `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_BASE_PATH`, and `NEXT_PUBLIC_AUTH_REDIRECT_URL`. See `web/.env.example` and the relevant GitHub workflow for the environment mapping. Never put credentials in this handoff.

Never share with Claude or commit:

- Supabase `service_role` / secret keys, database passwords, personal access tokens, or GitHub secrets.
- Google OAuth client secret, access/refresh tokens, Apps Script `ATS_OFFER_MAIL_SECRET`, Drive folder IDs if the folder is restricted, or `ATS_GOOGLE_TOKEN_ENCRYPTION_KEY`.
- Real candidate CVs, private candidate details, offer compensation, or credentials. Use synthetic test records and recipient mailboxes.

The OAuth/worker source expects server-side settings including `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_REDIRECT_URI`, `ATS_GOOGLE_TOKEN_ENCRYPTION_KEY`, `ATS_GOOGLE_CALENDAR_RETURN_URL`, `ATS_ALLOWED_ORIGINS`, `ATS_OFFER_MAIL_SECRET`, and `ATS_OFFER_ARCHIVE_FOLDER_ID`. These are names for configuration only; their values belong in Supabase secrets or Apps Script Script Properties, never browser code or docs.

## 5. Access and role model

1. A person signs in with Google. If ATS access is not active, the person submits an **Access Request**.
2. Admin approves the account-level request. This activates ATS account access; it does not assign the user to a Job.
3. Admin assigns the user to each Job and role in Team & Access. A job assignment must not be treated as approval of a still-pending account request.
4. Google Calendar consent is a separate connection, requested when calendar features require it. A valid saved connection should be reused; re-consent is needed only when the token/scopes are invalid or revoked.

Roles used by the product: Admin, TA Recruiter, Hiring Manager, Interviewer, and explicitly assigned DH/CEO Offer Approver. A person's title alone never grants Offer approval rights. Team & Access displays actual account names and emails from ATS data; role visibility and edit actions remain governed by existing permissions.

## 6. Main recruiting workflows

### Pipeline and interviews

- Hiring stages are New → Screening → Interview → Offer → Hired, with Rejected tracked separately. Confirm persisted stage semantics in the current API before changing them; the Offer lane is tied to the Offer workflow and must not be implemented by silently rewriting `applications.stage`.
- The same Job owns the candidate application, interview schedule, feedback, and Offer Proposal. Enforce Job scope in backend APIs/RLS as well as the UI.
- Booking requires a valid Google Calendar connection and the organizer's event-creation permission. Calendar sharing/Free-Busy visibility by itself does not prove permission to create events. The ATS should ask for consent once per valid connection, not on every booking.
- Hired candidates are not eligible for new interview bookings. Existing rounds and submitted feedback remain available as history.
- Calendar availability shows busy time and ATS appointments, not private Google event details.

### Feedback and recruitment analysis

- Interview feedback is collected per completed interview round and remains visible after a candidate is Hired.
- Interview feedback report is weekly. Recruitment Analysis retains weekly/monthly selection.
- Do not infer candidate acceptance from an email reply unless the ATS has an implemented, verified response-capture path. Record the response in the ATS using the supported workflow.

### Offer Proposal and Offer Letter

1. Candidate must belong to the selected Job and be in that Job's Offer lane before a proposal can be created.
2. TA creates/saves a draft and records the hiring-team decision. Saving a draft, submitting for approval, or approving must not silently move the application to another stage.
3. The assigned DH/CEO approver reviews the proposal. Only an approved proposal can proceed to Offer Letter delivery.
4. TA selects an Offer Letter template; approved proposal values should populate matching template fields so compensation and onboarding details are not re-entered by hand.
5. ATS marks the letter Sent only after the configured delivery worker reports success. Candidate response and actual Hired/Onboarded status are distinct states; acceptance does not mean the person has started work.
6. Proposal history belongs in Activity. Do not duplicate History in Proposal details. Keep displayed statuses consistent with the actual workflow.

The Apps Script bridge is machine-only and relies on HMAC verification, a time window and nonce protection. Keep those checks enabled; do not replace them with a public unauthenticated mail endpoint.

## 7. Home and Team & Access UI boundaries

- Home uses real ATS KPIs, priority tasks and accessible jobs. Do not fabricate metrics or broaden a user's visible Job scope.
- **Today’s interviews** is an existing component whose UI, data, empty state and behavior are intentionally preserved when adjusting the rest of Home.
- Team & Access groups actual assigned people into Hiring team, TA team, and Offer approvers; show each person's email and role. Count team members separately from Offer Approvers to avoid double-counting.
- Admin keeps existing assignment controls/modal. TA, Hiring Manager, Interviewer and Offer Approver must not gain new assignment powers through a UI change.

## 8. Code map and commands

- Frontend: `web/`
- Main UI: `web/app/`, `web/components/`
- Supabase client/API adapters: `web/lib/`
- Frontend tests: `web/tests/`
- Workflow/deployment controls: `.github/workflows/`
- Project-specific Edge Function source snapshots and SQL proposals: `docs/` (for example `docs/google-calendar-oauth-edge/`, `docs/offer-workflow-edge/`, `docs/offer-mail-dispatch-edge/`, `docs/migrations/`). These files are not proof that a migration or function is already deployed; verify the target Supabase project first.
- Offer mail worker: `docs/offer-letter-apps-script/`

From repository root:

```sh
npm ci --prefix web
npm --prefix web run dev
npm --prefix web test
npm --prefix web run typecheck
npm --prefix web run build
```

Use Node 24 as in CI. Tests/builds use the project scripts and test environment; do not point local experiments at production by copying production credentials.

## 9. Change rules — do and avoid

1. Before editing, confirm `pwd`, repository, current branch, clean/dirty state, target page and relevant API/RLS. Work only on the ATS V2 repo and the named Preview branch unless the user requests otherwise.
2. Keep changes to the requested page/feature. Reuse existing components, state, API contracts and permissions. Explain any necessary cross-layer change before making it.
3. Do not change schema, RLS, Edge Functions, OAuth scopes, role permissions, stage semantics or production data for a UI-only request.
4. Do not create demo records in the real app. Use existing synthetic/test fixtures only.
5. Do not send candidate emails, approve offers, invite collaborators, alter access, deploy to production, or run a database migration unless the task explicitly requests that action.
6. For a Preview release, use the Preview workflow and set `preview_ref` to `preview/ats-unified-2026-11-25`; verify the run used that source ref and succeeded. A successful workflow from `main` alone does not prove the Preview branch was published.
7. Report changed files, branch/commit, validation, Preview status, limitations and rollback path. Do not claim a live behavior was verified if only mocked tests/build passed.

## 10. Useful project docs

- `docs/single-frontend-release.md` — current single-root production release and rollback rules.
- `docs/offers-proposals-ui-2026-11-17.md` — Offer Proposal UI decisions.
- `docs/offer-letter-apps-script/README.md` — Offer Letter worker setup and rollback.
- `docs/pipeline-counts.md` and `docs/migrations/20261205_job_offer_pipeline_counts.sql` — pipeline count behavior and migration source.
- `docs/home-role-workflow-2026-11-17.md` — Home task and role behavior.
- `docs/team-directory-include-member-emails.sql` — team email display support proposal/source; verify deployment before relying on it.

## 11. Job Details and Recruitment Analysis

- In the Preview UI, `Job Details & Analysis` is one tab. It combines the authorized Job record fields with the existing ATS Recruitment Analysis report. The previous saved `analysis` tab value migrates to this combined view.
- The ATS database/API remains the source of truth for candidate and interview metrics. The workbook `2026 Weekly Recruitment Report.xlsx` is a manually maintained reporting artifact; use its `Index` as a field glossary and `Guidelines` as business rules, never copy workbook counts into ATS or present them as live data.
- The existing ATS report provides weekly/monthly new CV, screened, interviewed, passed/failed/mixed/awaiting feedback, offer-proposal, feedback count and average score metrics. The report computes candidate counts from ATS records by period; refresh/fetch behavior is through the existing report API. Do not describe this UI as push-based streaming.
- Workbook rules for a future requisition-level dashboard: Closed => Remaining HC 0 and Recruited HC 1; Cancelled => Remaining HC 0 and Cancelled HC 1; Processing => Remaining HC 1. Duration is Closed Date minus Approved Date for Closed/Cancelled, and current date minus Approved Date while Processing. Offer validation must satisfy Offered = Accepted + Refused. Onboarding deviation = actual join date minus expected join date, blank for Processing/Cancelled.
- Do not derive these requisition/headcount measures until ATS has authoritative source fields for requested HC, approved/closed dates, expected/actual onboarding, talent-supply model, and the other required Index dimensions. Current Job Details/API does not expose all of them. Any future data capture requires an explicit schema/API/RLS design review; avoid duplicate counting where one requisition covers multiple headcount/position IDs.
- Current analysis visibility stays limited to the existing Admin/TA permission check. Combining the tab must not broaden access to Recruitment Analysis or change pipeline stages.

**When in doubt:** inspect first, preserve existing data and access boundaries, and ask for only the missing information needed to safely complete the requested change.
