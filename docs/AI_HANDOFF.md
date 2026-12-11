# ATS V2 — Ghi chú bàn giao chung cho Claude và ChatGPT

**Cập nhật:** 10/12/2026
**Đọc file này trước khi sửa bất cứ thứ gì.** Thông tin dịch vụ chi tiết hơn (service map, secrets, workflow) xem thêm [CLAUDE_PROJECT_HANDOFF.md](CLAUDE_PROJECT_HANDOFF.md); nếu hai file mâu thuẫn về nhánh làm việc thì **file này đúng hơn**.

## 1. Quy tắc bắt buộc

1. **Chỉ một nhánh làm việc chung** cho cả Claude và ChatGPT: `preview/recruitment-report-dashboard-2026-12-06`. Luôn `git pull` trước khi sửa, commit nhỏ, push ngay để AI kia thấy. Nhánh cũ `preview/ats-unified-2026-11-25` đã được gộp vào (commit `7ae4db3`) và **không dùng nữa**.
2. **Không** push lên `main`, không merge, không deploy production, trừ khi Peter yêu cầu rõ ràng.
3. **Không** đổi schema, RLS, role, migration hay ý nghĩa các stage nếu Peter chưa đồng ý. Thay đổi giao diện không được động tới backend.
4. **Trang "Vị trí tuyển dụng / Job openings" là thiết kế của Peter.** Không đổi giao diện khi chưa hỏi. Bản chuẩn là commit `33ac1b8`:
   - Job Summary chỉ có: Total Jobs, Open, Draft, On Hold, Closed.
   - Bảng chỉ có cột: Job Opening, Department, Function, Status, Applications, Action.
   - Không có khối Recruitment overview, không Filled/Cancelled, không Interview/Offer/Hired.
   - Các file liên quan: `web/components/bosch-jobs-master.tsx`, `web/components/bosch-v2-jobs.module.css`.
5. **Chỉ giao diện sáng (light).** Đã khoá `color-scheme: only light` và `darkreader-lock` để trình duyệt không tự đổi sang tối. Không thêm dark mode.
6. Font hiện tại: **Roboto** (tự host qua `@fontsource-variable/roboto`, có bộ tiếng Việt), dự phòng Arial. Mọi CSS dùng `var(--ats-font-family)`, không ghi cứng Arial. Lý do (06/12): Arial đặt dấu hỏi lệch xa bên phải dấu mũ (ổ, ể), Peter thấy chữ bị lệch. Không dùng `next/font`.
7. Không commit secret (service_role key, OAuth secret, Script Properties/HMAC của Apps Script) hay dữ liệu ứng viên thật.
8. Peter viết tiếng Việt, trả lời bằng tiếng Việt.

## 2. Môi trường

| Thứ | Giá trị |
| --- | --- |
| Repo | `phucphamdinh18/ats-v2-frontend` (frontend Next.js static export trong `web/`) |
| Preview | <https://phucphamdinh18.github.io/ats-v2-frontend/preview/> |
| Production | <https://phucphamdinh18.github.io/ats-v2-frontend/> (không động vào) |
| Supabase TEST | `gizkwboagulytbmbkire` (Preview dùng project này) |
| Supabase PROD | `izchulqhmhqevfmuvqlx` (**không động vào** nếu Peter chưa yêu cầu) |

**Cách publish Preview:** chạy workflow GitHub Actions **"Publish isolated Google Calendar preview"** từ `main`, với input `preview_ref` = `preview/recruitment-report-dashboard-2026-12-06` (hoặc SHA đầy đủ của commit). Sau khi chạy, mở log kiểm tra đúng commit đã được checkout và build. Không dùng workflow production "Publish ATS Pages" để xem thử UI.

**Email trên TEST:** chỉ gửi được tới hộp thư test. Hàm DB `ats_private.is_preview_test_mailbox` cho phép `phuc.phamdinh18(+alias)@gmail.com`, `dinhphuc18101993(+alias)@gmail.com` và `nguyen.trong.nghia.81002119@gmail.com`. Apps Script Preview ("ATS V2 Offer Letter Preview") có biến `ATS_PREVIEW_RECIPIENT_PATTERN` phải **khớp** với danh sách này. Script đang chạy khác bản trong repo (`docs/offer-letter-apps-script/`), và nó nuốt lỗi (Executions vẫn báo Completed), nên kiểm tra kỹ khi gửi thất bại.

**Rollback:** các file SQL rollback được lưu ngoài repo, trong thư mục dự án `ats-fixes/rollback/` (Peter có). Bản migration đã chạy trên TEST nằm trong `docs/migrations/`.

## 3. Đã làm (05–06/12/2026)

### Kiểm tra tổng thể (audit) và sửa lỗi — 05/12
- Audit toàn bộ ATS V2. Lỗi lớn nhất: Edge Function `offers` cũ tạo offer v1 bỏ qua quy trình duyệt.
- **H1:** trên TEST đã chạy migration `retire_legacy_offer_create` và đổi Edge Function `offers` sang v3 chỉ-đọc. **H2** và các lỗi nhỏ đã sửa trên frontend (commit `58ed69c`, `d2fd34a`).
- Gửi Offer Letter: thêm xử lý lỗi rõ ràng; lần gửi thật thành công đầu tiên tới hộp thư test ngày 05/12.

### Email duyệt offer — 06/12
- Peter chọn: người duyệt nhận **cả** thông báo trong ATS **và** email.
- TEST migration `preview_approval_request_email` để Apps Script gửi email APPROVAL_REQUEST; UI hiển thị trạng thái email (commit `b0d5f4a`).

### Offer hết hạn tự động (M3) — 06/12
- TEST có pg_cron job `ats-expire-due-offers` chạy `expire_due_offers()` mỗi ngày 00:05 (giờ VN). File: `docs/migrations/20261206_schedule_expire_due_offers.sql`.

### Trường mới cho Job — 06/12 (chỉ trên TEST)
- Migration `job_report_fields_20261206` thêm vào `jobs`: `headcount` (mặc định 1), `section`, `talent_supply_model` (HIRING / INTERN_INTAKE / INTERNAL_MOBILITY / SUB_LEASING / INTERN_CONVERSION), `approved_date`, `closed_date`. Đã cập nhật RPC `admin_save_job_opening`, `admin_update_job_edit`, `admin_get_job_opening_editor`.
- Form tạo/sửa Job có các trường này (commit `efd39c9`).

### Báo cáo tuyển dụng dựa trên dữ liệu ATS — 08/12 (thay bản theo Excel)
- Peter (08/12): báo cáo **không theo Excel nữa**, dựa trên dữ liệu và logic ATS; phải trả lời "chuyện gì đang diễn ra / bằng chứng / làm gì tiếp", theo SCR + Pyramid, action title, IBCS. Mockup đã duyệt: https://claude.ai/artifact/PejfqLQH4hVqDqcqaq8kSn (v2).
- Code: `web/lib/recruitment-report.ts` (tính toán thuần, có test `web/tests/recruitment-report.test.tsx`), `web/components/recruitment-report.tsx` + `.module.css`. Tab `reports` render `RecruitmentReport`. Đã xoá `components/recruitment-dashboard.tsx`; `lib/recruitment-dashboard.ts` vẫn giữ vì trang Jobs còn dùng `excelStatus/durationDays/jobHeadcount`.
- 09/12 (Peter): báo cáo có bộ chọn kỳ **Năm (mặc định) | Quý | Tháng | Tuần**. Năm/Quý: biểu đồ theo tháng; Tháng/Tuần: theo tuần. So sánh với **cùng số ngày đã trôi qua của kỳ trước** (năm nay đến hôm nay vs cùng ngày năm trước). Không có dữ liệu kỳ trước thì ghi "Chưa có dữ liệu ATS", không tô xanh/đỏ. Giao diện kiểu Bosch: góc vuông, không bóng, nền xám #eff1f2, xanh Bosch cho tương tác, dải supergraphic.
- Nguồn: mỗi Job trong phạm vi (OPEN/ON_HOLD, hoặc mở/đóng từ đầu năm trước) gọi `ats_application_states` + `ats_job_activity` (chia đoạn ≤ 360 ngày vì RPC giới hạn 400 ngày; tối đa 4 Job song song). Tải một lần cho mọi kỳ. Đếm bằng `summarizeRange` (cùng logic `summarizeWeek` của Pipeline › Theo tuần; một ứng viên tính 1 lần mỗi chỉ số trong một khoảng).
- Quy tắc: HC đã lấp = Hired + offer ACCEPTED (Chờ onboard), tối đa Số HC. Thời gian tuyển = ngày HIRED − ngày duyệt Job. Phễu = số lượt bước sau ÷ bước trước. Lý do dừng gom theo reason; "lương/offer khác" = SALARY_MISMATCH, COMPENSATION, ACCEPTED_OTHER_OFFER, OFFER_DECLINED.
- Job rủi ro (chỉ Job OPEN còn HC): chờ feedback > 3 ngày; 14 ngày không có ứng viên mới; offer SENT hết hạn trong 3 ngày; có ứng viên ở Phỏng vấn mà không có lịch trong 7 ngày tới. Tiêu đề, SCR, tiêu đề từng biểu đồ và 3 việc tiếp theo được sinh tự động theo ngưỡng trong `recruitment-report.ts` (ứng viên mới giảm ≥ 20%, tỷ lệ bước giảm ≥ 10 điểm, lương/offer khác ≥ 30% lý do dừng).
- Màu theo IBCS: đậm = kỳ hiện tại, xám = kỳ so sánh, xanh/đỏ chỉ cho chênh lệch.

### Điều hướng và đóng menu — 09/12 (Peter yêu cầu)
- Mở một Job (từ danh sách, Home, tìm nhanh, Talent Pool) **luôn vào Pipeline › Hiring pipeline**, không nhớ tab cũ (Phỏng vấn, Hoạt động, Báo cáo tuần…). Riêng khi **F5/tải lại** đang ở trong một Job thì giữ nguyên tab (Offers, Phỏng vấn…) và ứng viên đang mở (`workspace.tsx` đặt `reloadJobId` → `restoreLastTab` / `restoreLastView`).
- Menu/popup đóng khi click ra ngoài hoặc nhấn Esc: dùng hook `web/lib/use-dismiss.ts` cho mọi popup mới. Đã áp dụng: chuông thông báo (thêm Esc), "＋ Thêm ứng viên" (Esc; click ngoài khi form còn trống), snapshot ứng viên (Esc), form Đổi lịch phỏng vấn (Esc), Hướng dẫn (Esc, tự đóng khi rời tab Job), hộp thoại Home và Thêm thành viên (click nền tối để đóng, trừ khi đã gõ nội dung hoặc đang lưu).

### Báo cáo tuyển dụng theo Excel — 06/12 (ĐÃ THAY bằng bản ATS ở trên)
- Menu **"Báo cáo tuyển dụng / Recruitment report"** (tab `reports`) giờ chỉ còn **một** báo cáo, dựng theo file Excel "2026 Weekly Recruitment Report" của Peter. Báo cáo cũ (`bosch-recruitment-report.tsx`) đã xoá (commit `0667173`).
- Code: `web/lib/recruitment-dashboard.ts` (tính số liệu), `web/components/recruitment-dashboard.tsx` + `.module.css` (giao diện), test `web/components/recruitment-dashboard.test.tsx`.
- Cách tính: 1 Job có `headcount` HC (mặc định 1). Đã tuyển = min(số hire, HC), hoặc đủ HC nếu Job FILLED. Job CLOSED/CANCELLED chưa đủ người → phần còn lại tính là huỷ. Job OPEN/ON_HOLD/PAUSED chưa đủ → còn phải tuyển. Ngày yêu cầu = `approved_date`, nếu trống thì `req_date`.
- Nội dung: bộ lọc (năm, Section, đơn vị, địa điểm, mô hình nguồn), KPI (HC yêu cầu/đã tuyển/huỷ/còn lại, tỉ lệ hoàn thành, thời gian đóng trung bình), tiến độ theo Section/Phòng ban, phễu ứng viên (Mới, Sàng lọc, Phỏng vấn, Offer, Hire), theo tháng, bảng HC còn lại theo Section × cấp bậc, theo địa điểm, theo mô hình nguồn, danh sách chỉ số còn thiếu so với Excel.


### Home kiểu SaaS — 06/12 (Peter chọn mockup "Kết hợp A + B")
- Mockup: https://claude.ai/artifact/7pHrVKK7eY7ASCVNMmtuaW. Chỉ sửa `web/components/bosch-home-dashboard.tsx` + `.module.css`, không đụng backend hay trang Job openings.
- Trên cùng có thẻ **"Việc tiếp theo"** (việc gấp nhất + nút hành động đỏ). Nút "Xử lý việc ưu tiên" ở header đã bỏ vì trùng.
- "Hàng đợi ưu tiên" đổi tên **"Việc của tôi"**, nhóm theo hạn: Quá hạn / Hôm nay / Trong 7 ngày tới / Sau này / Chưa có hạn. Không hiện "Chưa có hạn xử lý" và "Số HC: 1" ở từng dòng (Số HC chỉ hiện khi > 1). Chữ to hơn.
- Feedback đã gửi mở sẵn. Ô số liệu có dòng phụ (vd "1 trễ onboard · 2 bản nháp", "x sắp diễn ra").
- Bảng "Job cần chú ý" đổi thành **"Tiến độ tuyển dụng"**: không còn Job nháp/ưu tiên cao (đã có trong Việc của tôi); chỉ Job OPEN còn HC, trễ `expected_onboard_date` lên trước, rồi nhiều HC còn lại nhất. Cột "Ưu tiên" → **"Lý do"**, "Số HC" → "HC còn lại" (= headcount − hired_count).

### Phân biệt báo cáo tổng Job và phân tích từng Job — 06/12 (QUYẾT ĐỊNH)
- Peter cần **hai góc nhìn khác nhau**:
  1. **Recruitment report / dashboard toàn bộ Job**: tổng hợp tất cả Job mà người dùng được phép xem, phản ánh tình trạng tuyển dụng như file Excel, để Head/recruiter biết mỗi tuần có bao nhiêu hồ sơ, interview, offer và tình trạng từng Job.
  2. **Recruitment Analysis trong Job**: phân tích riêng cho Job đang mở. Không thay thế hoặc gộp mất báo cáo toàn công ty.
- Excel hiện được cập nhật thủ công; ATS cần lấy pipeline và hồ sơ thật để cập nhật số liệu tự động khi dữ liệu tuyển dụng thay đổi. Trước khi triển khai/chốt công thức, phải đọc workbook **“2026 Weekly Recruitment Report”** cùng các file Recruitment Report, Index và Guideline Peter đã cung cấp; đối chiếu công thức, điều kiện lọc, thời gian tính và cách loại trừ. Không suy ra công thức chỉ từ tên KPI.
- Dùng dữ liệu ATS thật và đúng quyền truy cập Job. Không tạo số mẫu, không tự thêm KPI nếu chưa có nguồn dữ liệu rõ ràng trong schema/API. Các trường report của Job hiện được ghi ở phần “Trường mới cho Job” phía trên.
- Thiết kế tham khảo dashboard FireGroup chỉ để gợi ý cấu trúc/khả năng đọc số; giao diện phải theo Bosch + Zoho. Không sao chép nhãn hiệu, số liệu mẫu hay màu sắc đặc trưng của mockup.
- **Không đặt báo cáo toàn Job vào trang Job openings.** Job openings phải giữ giao diện chuẩn của Peter tại commit `33ac1b8`: 5 ô Job Summary (Total Jobs, Open, Draft, On Hold, Closed) và bảng 6 cột (Job Opening, Department, Function, Status, Applications, Action). Không chèn Recruitment overview, Filled/Cancelled hoặc cột Interview/Offer/Hired vào trang này.
- Báo cáo toàn Job thuộc khu vực Reports/Recruitment report hoặc trang Dashboard riêng đã được Peter xác nhận. Khi làm báo cáo, giữ lại Recruitment Analysis theo từng Job và logic pipeline hiện có.
- **Bài học khi publish Preview:** workflow “Publish isolated Google Calendar preview” phải được chạy từ `main` với input `preview_ref=preview/recruitment-report-dashboard-2026-12-06`; không để giá trị mặc định của Calendar branch. Run #162 đã publish thành công commit `33ac1b8`. Sau mọi thay đổi của Claude/ChatGPT, kiểm tra diff trên `bosch-jobs-master.tsx` và log checkout SHA trong workflow; tên nhánh đúng không đảm bảo nội dung Job vẫn đúng nếu commit mới đã thay đổi nó.

### Đồng bộ báo cáo với file Excel + sửa Home — 06/12 (chiều)
- Home: không còn tự tải lại mỗi phút với màn hình "Đang tải". Chỉ âm thầm cập nhật khi quay lại tab, tối đa 5 phút/lần; nút Refresh vẫn tải ngay. Cột Priority queue có độ rộng cố định nên thẳng hàng giữa các dòng.
- TEST migration `job_excel_fields_20261206` (Peter duyệt): thêm vào `jobs` các cột theo sheet "2026 Recruitment Report": `hiring_group` (Group), `sr_drive_url` (SR link, **chỉ nhận link Google Drive**), `years_of_experience`, `expected_onboard_date`, `domain`, `skill_name`, `skill_classification`, `talent_scarcity`, `remarks`. Danh sách chọn lấy từ sheet Index. **Không có Planning GB** (Peter bỏ). RPC tạo/sửa Job đã cập nhật. File: `docs/migrations/20261206_job_excel_fields.sql`; rollback trong `ats-fixes/rollback/job_excel_fields_before_20261206.sql`. PROD cần chạy giống vậy.
- Form tạo/sửa Job có phần "Thông tin báo cáo tuyển dụng" (`web/components/job-excel-fields.tsx`, `web/lib/job-report-fields.ts`).
- Báo cáo tuyển dụng tính theo công thức Excel (`web/lib/recruitment-dashboard.ts`): STATUS (OPEN→Processing, ON_HOLD/PAUSED→On Hold, FILLED→Closed, CLOSED có người→Closed, còn lại→Cancelled); Duration (CD) = ngày đóng − ngày duyệt khi Closed/Cancelled, hôm nay − ngày duyệt khi Processing; #Recruited = offer được nhận (hoặc số hire nếu lớn hơn, tối đa Số HC); #Remaining = yêu cầu − đã tuyển − hủy; #Offered/accepted/refused lấy từ Offer (refused = DECLINED hoặc EXPIRED); OB Date Deviation = ngày OB của người mới − ngày OB dự kiến; cột kiểm tra #Offer − accepted − refused. Có bảng chi tiết theo Job, xuất CSV đúng thứ tự cột Excel, phân tích theo Domain/Skill classification/Khan hiếm/Group và danh sách kiểm tra dữ liệu theo sheet Guidelines.
- Còn thiếu so với Excel: cột HRL-TA Partner và Hiring Manager trong bảng (dữ liệu có trong Team của Job), shortlist TA/HM tách riêng, kênh tuyển người mới, HC được duyệt, chỉ tiêu và insight.

### Hiện thông tin Excel trên Job openings và Job detail — 06/12 (Peter yêu cầu)
- Peter yêu cầu cập nhật thông tin mới trên toàn ATS, nhất là Job và Job detail. Trang Job openings **giữ nguyên bố cục** (5 ô Summary, bảng 6 cột, panel bên phải), chỉ đổi **nội dung panel Tóm tắt Job**: bỏ SLA; thêm Section, Group, mô hình nguồn, Số HC, YoE, địa điểm, ngày duyệt, ngày OB dự kiến, link SR (Drive); khối "Hồ sơ kỹ năng" (Domain, Skill, phân loại, khan hiếm); "Trạng thái tuyển" có trạng thái báo cáo, ngày đóng, Duration, HC đã tuyển/còn lại; số liệu thêm Phỏng vấn/Offer/Đã tuyển và Remarks.
- Job detail (tab Chi tiết) có thêm Group, YoE, link SR, ngày OB dự kiến, khối "Hồ sơ kỹ năng" và "Trạng thái theo báo cáo".
- SLA không còn hiển thị ở đâu trong UI. `workspace.tsx` vẫn tải `job_sla_rules` (chỉ để tương thích dữ liệu).

### Danh sách chọn theo sheet Index + luật Guidelines — 06/12 (Peter yêu cầu)
- TEST migration `job_excel_index_lists_20261206`: thêm `jobs.target_level` (Intern, L49–L54, SL1, SL1+, SL2, SL2+) và `jobs.new_joiner_channel` (11 kênh trong sheet Index); `request_type` nhận thêm `INTERNSHIP` (Position Type = New Hire / Replacement / Internship). Ràng buộc DB: Intern Intake → target level Intern; Internal mobility → kênh Normal IJR hoặc Org re-assignment. Edge Function `admin-jobs` v11 nhận INTERNSHIP và giới hạn body 8 KB (bản cũ v10 lưu trong `ats-fixes/rollback/admin-jobs_v10_before_20261206.ts`). Rollback SQL: `ats-fixes/rollback/job_excel_index_lists_before_20261206.sql`. File: `docs/migrations/20261206_job_excel_index_lists.sql`.
- Level số (0–15) cũ vẫn giữ vì backend cần cho bộ ba level/group/season; UI và báo cáo ưu tiên Target level của Excel.
- Báo cáo: Job tuyển đủ HC thì STATUS = Closed (Remaining 0), kể cả khi Job trong ATS còn Open, và có cảnh báo "hãy đóng Job". Kiểm tra thêm Intern Intake/level Intern và Internal mobility/kênh tuyển. CSV có thêm Position Type và New Joiner_ Channel.
- Panel Job openings: khối Job-level Metrics chỉ còn Top source (Peter: pipeline đã hiện số liệu). Planning GB vẫn bỏ.

### Ô chọn theo Excel trong form Job — 06/12 (Peter yêu cầu)
- TEST migration `job_people_and_options_20261206`: bảng `job_field_options(field,value,sort)` (RLS: chỉ user ATS đang active được đọc) chứa danh sách gợi ý cho Section, Dept, Group, Location, Skill name, YoE, HRL-TA Partner, Hiring Manager, lấy từ sheet Index + giá trị đang dùng trong sheet 2026 Recruitment Report. **Dữ liệu seed (tên người, mã tổ chức) không đưa vào repo public**; file seed nằm trong thư mục dự án `ats-fixes/job_field_options_seed_20261206.sql`. Thêm cột `jobs.hrl_ta_partner`, `jobs.hiring_manager_name`.
- Form tạo/sửa Job: các ô trên là ô gõ có gợi ý (datalist), vẫn nhập giá trị mới được; Location mặc định HCM. Code: `web/lib/job-field-options.tsx`.
- Panel Job openings, Job detail và CSV báo cáo có HRL-TA Partner và Hiring Manager.

### Bỏ SLA khỏi giao diện — 06/12
- SLA đã bỏ khỏi Home, chi tiết Job, chi tiết hồ sơ, form Job. Dữ liệu `job_sla_rules` vẫn giữ. Ô "hiring season" bị ẩn và tự để "Normal Time" vì backend vẫn cần bộ ba level/group/season.
- Cập nhật 06/12 chiều: panel Job openings cũng đã bỏ SLA theo yêu cầu của Peter (xem mục trên).

### Gộp nhánh và giao diện — 06/12
- Gộp nhánh Claude (`ats-unified`) vào nhánh chung (commit `7ae4db3`).
- Font về Arial (commit `9317cbb`).
- Màn hình bị tối là do trình duyệt tự ép dark mode; đã khoá giao diện sáng (commit `d47ff91`, Preview run #171).

### Workflow Job: trường tự tính + phê duyệt Job — 07/12 (Peter duyệt "cả 3 giai đoạn")
- Tài liệu tư vấn: https://claude.ai/artifact/RK8NYhs1mfd2wjhSexYqJX. Nguyên tắc: Job chỉ nhập nội dung yêu cầu tuyển; số liệu khác lấy từ Pipeline, Offers, Team, trạng thái Job.
- TEST migration `docs/migrations/20261207_job_derived_fields_and_approval.sql` (rollback trong `ats-fixes/rollback/`):
  - Ngày duyệt tự ghi khi DRAFT→OPEN (nếu chưa có) hoặc khi phê duyệt; ngày đóng tự ghi khi CLOSED/CANCELLED, xoá khi mở lại.
  - `job_skill_catalog`: Skill name đã dùng trước đó tự điền Skill classification / Talent scarcity khi để trống.
  - `hiring_manager_name`, `hrl_ta_partner` đồng bộ từ Team (job_memberships); không có ai trong Team thì giữ tên cũ.
  - `new_joiner_channel` tự điền theo nguồn của hồ sơ HIRED (bảng map trong `ats_private.new_joiner_channel_for`; Internal mobility vẫn chọn tay).
  - RPC `ats_job_funnel()`: số hồ sơ đã từng qua Sơ loại / Phỏng vấn / Offer (theo application_events) → cột Shortlist/Phỏng vấn của báo cáo.
  - Job tự đóng (CLOSED, tự ghi ngày đóng) khi số hồ sơ HIRED đạt Số HC (Peter 07/12: trạng thái và ngày đóng là một). Ngày đóng trên Job chưa đóng bị xoá.
  - Job Đã đóng / Đã hủy vẫn sửa được (Peter 07/12): `docs/migrations/20261207_allow_edit_closed_jobs.sql` + menu Sửa Job không khoá theo trạng thái.
  - Form Sửa Job có dropdown Trạng thái (Bản nháp/Đang tuyển/Tạm dừng/Đã đóng/Đã hủy): `docs/migrations/20261207_job_edit_status.sql`. Form sắp lại theo nhóm Trạng thái, Vị trí, Yêu cầu, Chân dung, Tài liệu.
  - Sửa lỗi lọc Pipeline theo Đã tuyển/Từ chối ("Thông tin hồ sơ trong Job không hợp lệ"): `docs/migrations/20261207_list_applications_hired_filter.sql`.
  - Phê duyệt Job: bảng `job_approval_requests`, RPC `ats_list_job_approvers`, `ats_request_job_approval`, `ats_decide_job_approval`, `ats_list_job_approvals` (dùng auth.uid()). Người duyệt = Admin hoặc người có quyền duyệt Offer. Chưa có email cho bước này (chỉ trong ATS: Home + Job detail).
- UI: Job detail tab Chi tiết = `job-details-overview.tsx` (thẻ Trạng thái, HC, HM, HRL-TA, ngày duyệt, ngày OB; HM/HRL-TA đọc trực tiếp từ Nhóm & Quyền và bấm để mở tab đó; chỉ hiện trường có dữ liệu, nhắc "Còn thiếu N trường"). Peter 07/12: bỏ thẻ Offer và khối Nguồn ứng viên khỏi Job (nguồn thuộc về ứng viên được tuyển); `job-approval.tsx` (panel trên Job detail + hộp "Yêu cầu tuyển dụng chờ bạn duyệt" trên Home). Form tạo/sửa Job (Peter 07/12): bỏ HM/HRL-TA (gán ở Nhóm & Quyền), bỏ ngày duyệt/ngày đóng (tự ghi), kênh New Joiner chỉ hiện khi mô hình Internal mobility.
- Chưa làm: gộp Level số vào Target level và bỏ Hiring season (Edge Function `admin-jobs` vẫn bắt buộc level 0–15). PROD cần chạy cùng migration.

### 08/12 – Pipeline theo tuần + trạng thái ứng viên (Claude)
- Job detail: nút "Job actions" chỉ còn **Sửa Job**. "Mời phỏng vấn" chuyển vào menu **Thao tác** của ứng viên (snapshot), cùng Chuyển vòng, Loại ứng viên, Ứng viên rút, Mở lại hồ sơ (`candidate-actions-menu.tsx`).
- Pipeline có tab con **Tổng quan | Theo tuần** (`pipeline-weekly.tsx`); bỏ tab "Phân tích tuyển dụng" (phiên cũ mở lại vào Theo tuần).
- Bảng ứng viên: cột **Trạng thái** (Chờ sơ loại, Chờ feedback, Rớt PV vòng N, Ứng viên rút…) và chip **Đã dừng** theo lý do. Logic ở `web/lib/application-outcomes.ts`.
- Cần TEST migration `docs/migrations/20261208_application_outcomes_and_weekly.sql` (Peter tự chạy trong SQL Editor; rollback trong project files). Chưa chạy thì UI tự quay về hiển thị cũ, các thao tác Loại/Rút báo cần cập nhật DB.
- PROD cần cùng migration.

### 08/12 – 7 quy tắc nghiệp vụ để số liệu liên kết (Peter duyệt)
Database TEST: `docs/migrations/20261208_ats_logic_guards.sql` (chạy SAU `20261208_application_outcomes_and_weekly.sql`). Các chặn nằm ở trigger nên mọi đường (UI, Edge Function) đều theo.
1. **Offer cần phỏng vấn:** chỉ chuyển sang Offer khi vòng PV cuối đã diễn ra và không bị kết luận "Không đạt" (`INTERVIEW_REQUIRED_BEFORE_OFFER`, `INTERVIEW_NOT_PASSED`).
2. **Offer theo HC:** đã tuyển + đã nhận offer + offer đang chạy (chờ duyệt/đã duyệt/đã gửi) không vượt Số HC (`HEADCOUNT_FULL`). Kiểm tra khi gửi duyệt và khi gửi offer.
3. **Chỉ Job Đang tuyển mới thao tác:** Job Nháp, Tạm dừng, Đã đóng, Đã hủy thì khóa chuyển vòng, xếp lịch PV và offer (`JOB_NOT_OPEN`). Loại, rút, onboard và sửa Job vẫn được.
4. **Job đủ người:** Pipeline hiện banner "còn N ứng viên đang xử lý" + nút đóng tất cả với lý do "Vị trí đã tuyển đủ" (`ats_close_remaining_applications`).
5. **Job nháp phải được duyệt:** Nháp → Đang tuyển chỉ khi có yêu cầu duyệt APPROVED (`JOB_APPROVAL_REQUIRED`). Duyệt xong Job tự mở (có mã Job, ngày mở). Form tạo Job chỉ còn "Lưu nháp".
6. **Đã nhận offer = đã lấp chỗ:** trạng thái "Chờ onboard", tính vào HC đã tuyển ở Chi tiết Job. Ứng viên không đến thì đánh dấu "Ứng viên rút" để mở lại chỗ.
7. **Tăng HC mở lại Job:** Job đã đóng vì đủ người, tăng Số HC thì tự chuyển lại Đang tuyển.
Ba cách đếm Offer là có chủ đích: Pipeline = đang ở Offer, tab Offers = số đề xuất, Report = đã từng tới Offer.

### 09/12 – Quyền Admin trên Job (đã kiểm tra, không cần sửa DB)
- Admin (`app_users.is_admin = true`, ví dụ phuc.phamdinh18@gmail.com) thấy và thao tác được MỌI Job mà không cần được gán vào Job. Đã kiểm tra trên TEST bằng tài khoản Admin không có `job_memberships`: RLS `jobs_read`/`applications_read`/`candidates_read` có `ats_private.is_admin()`; các helper `can_manage_application_job`, `can_view_application_job`, `offer_manager`, `job_recruiting_read_allowed` đều cho ADMIN qua; `list_job_overview`, `ats_job_funnel`, `list_applications`, `get_application_detail`, `ats_application_states`, ghi chú, roster… đều trả dữ liệu cho cả 5 Job.
- Frontend: Admin không tải `job_memberships`, `canManageApplicationStages` trả true cho ADMIN.
- Cố ý vẫn theo người được chỉ định (không phải giới hạn xem Job): duyệt Job (`ats_decide_job_approval`: đúng người duyệt được chọn), duyệt Offer (`decide_offer_workflow`: đúng approver), chấm feedback phỏng vấn (người trong panel). Muốn Admin duyệt thay thì cần Peter quyết định.
- Khi thêm RPC mới có kiểm tra quyền theo Job: luôn cho ADMIN qua (dùng `ats_private.is_admin()` hoặc `can_manage_application_job`).

### 09/12 – Home và Báo cáo cho Admin (Peter duyệt mockup)
- Admin là tài khoản xem đủ số liệu cho Head và HR Manager. Mockup: https://claude.ai/artifact/WSqd6GWsKoKAKEYm5K8G6X.
- Hàm đọc mới `ats_admin_overview(p_from, p_to)` (chỉ Admin gọi được, không ghi gì): `docs/migrations/20261209_admin_overview.sql`. Peter chạy trên TEST; PROD cần chạy sau.
- Home, góc nhìn Admin (`components/admin-home.tsx`): 5 ô số toàn tổ chức, "Việc của tôi" (yêu cầu cấp quyền, Job chưa có TA chính, Draft chưa gửi duyệt, email Offer lỗi), "Cần nhắc ai" (hồ sơ mới > 3 ngày, vòng PV chưa có lịch > 3 ngày, feedback > 2 ngày, chờ duyệt > 3 ngày; gom theo người giữ việc), tiến độ HC theo Job, mục đang chờ duyệt. Admin KHÔNG duyệt thay (Peter chọn 09/12).
- Báo cáo: Peter 09/12 "Head cần tổng quan tuyển dụng của các department theo năm/quý/tháng và so sánh kỳ" → KHÔNG có bảng theo TA/HM, KHÔNG có thời gian chờ duyệt. Có bảng "Theo Department: kỳ này so với cùng kỳ trước" (`departmentCompare` trong `lib/recruitment-report.ts`, cùng cách đếm với báo cáo) cho mọi role, trong phạm vi Job họ được xem. Admin có nút Xuất PDF (CSS in trong `app/globals.css`). Bộ lọc Department lấy mọi BU có Job trong kỳ, kể cả Job đã đóng. Hàm `ats_admin_overview` giờ chỉ dùng cho Home Admin. Thêm bảng "Kênh tuyển dụng" (`sourceCompare`): ứng viên mới, tỷ trọng, hired theo nguồn ghi trên hồ sơ (`applications.source`, lấy từ sự kiện NEW), so với cùng kỳ trước. Bảng Department (IBCS, Peter duyệt 09/12): Hired Kỳ này / Kỳ trước / Δ, Ứng viên mới + Δ, Kế hoạch (HC duyệt trong kỳ, Hoàn thành = hired/HC duyệt), Offer (đã gửi, Nhận offer = nhận / đã trả lời), Nhu cầu còn lại (HC còn thiếu, Time to fill, Aging TB), dòng Tổng; tiêu đề là câu kết luận. Đã bỏ ô "HC theo đơn vị" (trùng). Kênh tuyển dụng: top 5 nguồn + "Khác / chưa ghi nguồn" (`topSources`). Đã bỏ bảng "Job cần xử lý tuần này" khỏi báo cáo (Peter 09/12): việc theo từng Job xem ở Home Admin "Cần nhắc ai"; ô Giải pháp trong SCR vẫn giữ. Ô "Lý do dừng" đã thay bằng bảng "Độ khan hiếm" (Peter 09/12, `scarcityCompare`): nhóm Job theo `jobs.talent_scarcity` (Niche, Common, "Chưa phân loại" cuối), cột Job, HC, Còn thiếu, Hired + Δ, Time to fill, Aging, cùng cách đếm với bảng Department; tiêu đề so time to fill Niche với Common. Dữ liệu lý do dừng vẫn dùng cho SCR/headline.

### 10/12 – Dashboard tuyển dụng thay "Báo cáo tuyển dụng" (Peter duyệt mockup)
- Mockup: https://claude.ai/artifact/7gCktMEe2dF1LPvjkxnvGL. Menu trái "Dashboard tuyển dụng" (tab `reports`) render `components/hiring-dashboard.tsx`; tính toán thuần ở `lib/hiring-dashboard.ts` (test `tests/hiring-dashboard.test.tsx`). Không cần SQL mới: dùng cùng dữ liệu `ats_application_states` + `ats_job_activity` và cách đếm của báo cáo.
- Phân vai: Home = việc cần làm (đã bỏ bảng "Tiến độ tuyển dụng" ở Home và "Tiến độ HC theo Job" ở Home Admin); Pipeline › Theo tuần = báo cáo tuần cho TA; Dashboard = tổng quan cho CEO / Section Head / HRM.
- Bộ lọc Tháng / Quý (mặc định) / Năm, Department, Section; so với cùng số ngày của kỳ trước. Tab "Chi tiết theo Department" giữ nguyên báo cáo cũ (`RecruitmentReport`: bảng Department, kênh tuyển, độ khan hiếm, PDF).
- Bố cục: ô Kết luận (SCR, sinh theo quy tắc; sau này AI viết lời, số vẫn do code tính), 4 KPI (HC Fill Rate = HC đã lấp/HC của Job đang sống trong kỳ, đã lấp = hired + nhận offer; Avg Time-to-Fill; Active Pipeline; Offer Accept Rate), Phễu (số ứng viên tới từng bước + % chuyển đổi), HC mở mới (theo ngày duyệt Job) vs Hired theo tháng, Job kẹt lâu nhất (Job OPEN còn HC, xếp theo số ngày không có sự kiện nào; "Kẹt ở" suy từ trạng thái: chờ feedback, chờ duyệt/gửi offer, chờ ứng viên trả lời, PV chưa có lịch, sơ loại, thiếu ứng viên; đỏ từ 14 ngày), Lý do dừng (tỷ trọng + Δ điểm).
- Vòng 2 (Peter 10/12): bỏ tab "Chi tiết theo Department" (đã xoá `components/recruitment-report.tsx`; `lib/recruitment-report.ts` vẫn dùng chung). What / Why / Next to hơn (17px, thẻ riêng). Thêm KPI "Số ngày để đóng Job" (ngày đóng − ngày duyệt, Job CLOSED/FILLED có người được tuyển, đóng trong kỳ) và bảng "Kênh tuyển dụng" (ứng viên mới, hired, Δ, hiệu quả = hired ÷ ứng viên mới, cần ≥ 3). Lý do dừng không tính "Vị trí đã tuyển đủ" và hồ sơ chưa ghi lý do; dưới 3 hồ sơ có lý do thì hiện ô số Bị loại / Rút / Đã đủ người / Chưa ghi lý do.
- AI viết + Sửa + Chốt: Edge Function `dashboard-ai` (TEST v1, mã `docs/edge-functions/dashboard-ai.ts`, cùng chuỗi model free như cv-match) nhận số liệu tổng hợp (không tên/CV ứng viên), chỉ Admin gọi, lưu `dashboard_narratives` theo khoá `dash:<kỳ>:<ngày bắt đầu>:<department>:<section>` + hash số liệu (cache 24 giờ). SQL `docs/migrations/20261210_dashboard_narratives.sql` (Peter chạy trên TEST; rollback trong project files): bảng + RPC `ats_get_dashboard_narrative`, `ats_save_dashboard_narrative`, `ats_lock_dashboard_narrative` (Admin). Chốt = đóng băng chữ đang hiện, AI không ghi đè; số liệu không bao giờ sửa tay. Chưa chạy SQL thì UI dùng lời theo quy tắc. PROD cần SQL + Edge fn.
- Highlight liên kết: rê chuột/bấm giữ một khối (KPI, bước phễu, Job, lý do dừng) thì các khối cùng tag sáng lên, khối khác mờ; tag = bước (new/screen/interview/offer/hire), `r:<lý do>`, `job:<id>`. Lý do dừng gắn bước theo `REASON_STAGE`.
- Chú thích (Peter 11/12: "ghi cho mọi người hiểu, kiểu SaaS"): `components/info-tip.tsx` = icon ⓘ, rê chuột/focus hiện "là gì + Cách tính", bấm để giữ, Esc/bấm ra ngoài đóng (useDismiss); popover position:fixed để không bị cắt trong bảng cuộn. Có ⓘ ở 5 KPI, tiêu đề phễu / xu hướng / Job kẹt / lý do dừng / kênh và các cột khó hiểu. Dải "Cách đọc" dưới bộ lọc giải thích ký hiệu (đậm/viền, ▲▼ xanh/đỏ, ±, điểm, —). Cột "Δ" ở bảng kênh đổi thành "± <kỳ so sánh>". Khi thêm chỉ số mới: luôn kèm InfoTip.
- Song ngữ (Peter 11/12: đổi VI/EN thì kết luận không đổi): `dashboard_narratives.ai` / `edited` giờ lưu `{vi, en}` (dòng cũ = 1 bản tiếng Việt, đọc bằng `bilingual()`/`pickText()`). Edge Function `dashboard-ai` v2 (TEST): AI viết cả 2 ngôn ngữ trong 1 lần, từ facts luôn dùng nhãn tiếng Việt (đổi ngôn ngữ không gọi lại AI); `mode: "translate"` dịch bản Admin sửa/chốt sang ngôn ngữ còn thiếu (chỉ thêm, không sửa bản gốc). Không cần SQL mới. Bản v1 để rollback: /mnt/project-files/ats-fixes/rollback/dashboard-ai_v1_20261210.ts.
- AI free, không Gemini cho CV matching (Peter 11/12: "matching CV bỏ qua gemini, chủ yếu để xài cho profile và dashboard"): cv-match v17 (TEST) — `evaluate` và `translate` (kết quả đánh giá) gọi runModels với NO_GEMINI, chỉ Groq → OpenRouter; `fill_profile` và dashboard-ai vẫn dùng cả Gemini. Rollback: /mnt/project-files/ats-fixes/rollback/cv-match_v16_before_nogemini_20261211.ts. Peter ưu tiên giữ AI free.
- 11/12 Báo "vị trí đã tuyển đủ" cho ứng viên (Peter: không thêm trạng thái, giữ nguyên đóng với lý do POSITION_FILLED; TA gửi email riêng, KHÁC email loại; nhắc nếu quá 7 ngày): SQL `docs/migrations/20261211_candidate_notice.sql` (= ats-fixes/candidate_notice_20261211.sql, rollback ats-fixes/rollback/rollback_candidate_notice_20261211.sql) thêm applications.candidate_notice_sent_at/_by + RPC ats_candidate_notices / ats_mark_candidate_notice. UI: `components/candidate-notice-bar.tsx` trong Pipeline của Job (soạn email VI/EN qua mailto, nhiều ứng viên → BCC; đánh dấu đã gửi; đỏ khi quá hạn), Home nhóm "Báo kết quả cho ứng viên" (hạn = ngày đóng + 7). Mẫu email ở `lib/candidate-notice.ts`. Chưa chạy SQL thì mọi thứ tự ẩn.

## 4. Nên làm tiếp

### Việc gần
1. Gửi thử thật một email duyệt offer (APPROVAL_REQUEST) trên TEST và kiểm tra hộp thư người duyệt.
2. Điền Số HC, Section, mô hình nguồn, ngày duyệt/đóng cho các Job trên TEST để báo cáo có số liệu đúng.
3. Peter test từng role (Admin, TA, Hiring Manager, Approver…) trên Preview, cả tiếng Việt và tiếng Anh, rồi ký duyệt trước khi lên production.
4. Báo cáo còn thiếu so với Excel (cần Peter đồng ý nếu đổi schema): HC được duyệt theo ngân sách, domain/skill/độ khan hiếm, offer bị từ chối, chỉ tiêu (target).

### Bảo mật TEST (Peter để sau)
- Chặn quyền anon trên các bảng `ats_*`.
- Kiểm tra admin bị vô hiệu hoá vẫn gọi được Edge Function interviews.
- Bỏ đường gửi lại qua Gmail không còn dùng (M5).

### Trước khi lên production
- Chạy trên PROD đúng các migration đã chạy trên TEST: `retire_legacy_offer_create`, `preview_approval_request_email`, `job_report_fields_20261206`, `job_excel_fields_20261206`, `job_excel_index_lists_20261206` (và Edge Function `admin-jobs` v11), `job_people_and_options_20261206` + seed, và pg_cron `expire_due_offers`.
- Trên PROD, người nhận email không được giới hạn vào hộp thư test.
- Đưa code từ nhánh Preview lên `main` theo từng đợt nhỏ, có kiểm tra.
- Chọn cách gửi email cho production: giữ Apps Script, Gmail API, hay mua domain + Resend (hướng Peter đang nghiêng tới khi có domain).
- **M1:** mã nguồn backend (phần lớn Edge Function, ~100 migration) không nằm trong repo này, có thể ở `ats-v2-independent`; cần gom về một chỗ.
- **M4** (theo audit) và **H3:** tách Preview sang domain riêng (hiện Preview và Production dùng chung origin github.io), ví dụ Vercel hoặc Cloudflare Pages.
- Đồng bộ code Apps Script trong repo với bản đang chạy (repo dùng `finish`, bản chạy thật dùng `finish_ats`).

## 5. Kiểm tra trước khi push

```bash
npm ci --prefix web
npm --prefix web test
npm --prefix web run typecheck
npm --prefix web run build
node --test tests/*.test.cjs
```

Lần chạy gần nhất (06/12): toàn bộ test web đạt, build OK.

### 08/12 – Xác nhận onboard được chọn ngày tương lai
- Trước đây `confirm_offer_onboarding` chỉ nhận ngày onboard <= hôm nay (GMT+7), nên TA không chốt được ngày onboard đã hẹn (ví dụ 04/01/2027) khi ứng viên vừa nhận offer.
- Nay cho chọn tối đa 365 ngày tới; ứng viên chuyển Hired ngay khi xác nhận, `actual_onboarding_date` = ngày đã chọn.
- SQL: docs/migrations/20261208_confirm_onboarding_future_date.sql (TEST). PROD cần chạy giống vậy.

### 09/12 – "Chờ feedback" phải tính cả feedback đã gửi
- Lỗi: `ats_job_activity` và `ats_application_states` chỉ xem `interview_decisions` (quyết định chính thức), bỏ qua `interview_feedback`. Buổi PV đã có feedback nhưng chưa có quyết định vẫn hiện "Chờ feedback" (Báo cáo tuần, Pipeline Theo tuần, chip trạng thái ứng viên, KPI "Chờ feedback quá 3 ngày" và Job rủi ro trong Recruitment report).
- Quy tắc chung (giống panel ứng viên và báo cáo feedback PV): có quyết định → dùng quyết định; không có quyết định nhưng có feedback → chỉ YES = Đạt, chỉ NO = Không đạt, cả hai = Ý kiến khác nhau (`detail = 'FEEDBACK'`, UI ghi "Đã có feedback · …"); không có cả hai và buổi đã kết thúc → Chờ feedback. `awaiting_feedback` chỉ đúng với ứng viên ACTIVE.
- UI dùng một hàm chung `interviewResult()` trong `web/lib/application-outcomes.ts`. KPI "Đã phỏng vấn" đếm ứng viên (mỗi người 1 lần), kèm số buổi.
- SQL: docs/migrations/20261209_interview_feedback_status.sql (TEST). PROD cần chạy giống vậy.

### 09/12 – Thêm ứng viên: lưu Nguồn, báo lỗi từng ô, tự điền từ PDF
- Lỗi 1: link CV là link THƯ MỤC Drive (`/drive/folders/...`) và ô "Tên tệp CV" bị dán link → Edge fn `candidates` trả lỗi chung "Thông tin Candidate hoặc liên kết CV không hợp lệ.".
- Lỗi 2 (TEST): Edge fn `candidates`/`applications` đã gửi `p_sub_source` nhưng `create_manual_candidate_application` và `create_application` không nhận tham số này → mọi lần thêm ứng viên lỗi 503; nguồn chưa bao giờ được lưu (applications.source = 'Manual Drive').
- Sửa: SQL docs/migrations/20261209_candidate_source_fix.sql (nhận `p_sub_source`, kiểm tra theo `hiring_source_catalog`, lưu source/sub_source/source_ownership; tách lỗi trùng thành CANDIDATE_DUPLICATE_EMAIL/PHONE/CV). Edge fn `candidates` v6 (TEST) trả `{ error, field }` để form tô đỏ đúng ô. PROD cần cả hai.
- Form "Thêm ứng viên": kiểm tra từng ô trước khi gửi; nhận link docs.google.com và tự đổi về `drive.google.com/file/d/<id>/view`.
- Tự điền từ CV (Peter chọn 09/12): chọn file PDF → `web/lib/cv-autofill.ts` đọc bằng pdf.js NGAY TRÊN TRÌNH DUYỆT (không tải lên, không AI), đoán họ tên, email, SĐT, chức danh, tên tệp. TA vẫn dán link Drive và chọn Nguồn. PDF scan (ảnh) không đọc được.
- Thêm nhiều CV (Peter 09/12): ô "Tự điền từ CV" nhận nhiều PDF (tối đa 20). Mỗi CV thành một thẻ để kiểm tra/sửa (`web/components/bulk-candidate-review.tsx`), có "Nguồn cho các thẻ chưa chọn", "Lưu ứng viên này" từng thẻ và "Lưu tất cả". Kiểm tra giống form đơn (`web/lib/candidate-form-rules.ts`) + báo trùng email/SĐT/link trong cùng danh sách. Mỗi thẻ một request_id riêng. Form "Thêm ứng viên" giữ nguyên khi danh sách ứng viên đang tải lại, để không mất các thẻ chưa lưu.

### 09/12 – Đánh giá % phù hợp CV–JD bằng AI (API free)
- Peter đồng ý (09/12): chỉ dùng API free, phải bảo mật thông tin ứng viên.
- Snapshot ứng viên > Tổng quan > "Phân tích độ phù hợp bằng AI" (`web/components/ai-match-panel.tsx`). Admin/TA phụ trách: dán JD 1 lần/Job (lưu `jobs.jd_text`), chọn CV PDF → đọc trên trình duyệt → `web/lib/cv-redact.ts` xoá tên, email, SĐT, link, địa chỉ, ngày sinh… → có nút "Xem nội dung sẽ gửi" → gửi. HM chỉ xem kết quả. Cột "Độ phù hợp" trong bảng Pipeline hiện %.
- Edge fn `cv-match` (TEST, mã nguồn docs/edge-functions/cv-match.ts): xoá thông tin cá nhân lần 2 (cùng code với cv-redact.ts, giữ đồng bộ), gọi Groq → Gemini → OpenRouter theo key có trong Secrets (GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY; tuỳ chọn *_MODEL). Hết lượt (429) thì tự chuyển. KHÔNG lưu/ghi log nội dung CV; chỉ lưu kết quả + sha256 để khỏi chấm lại khi CV và JD không đổi.
- SQL: docs/migrations/20261209_ai_cv_match.sql (bảng `application_ai_matches`, RLS bật, không cấp quyền trực tiếp; RPC chỉ service_role). PROD cần SQL + Edge fn + secrets.
- JD tự lấy từ SR link (hoặc JD link) của Job: Edge fn `cv-match` v3 action `import_sr_jd` tải Google Docs (txt), DOCX hoặc PDF từ Drive rồi lưu `jobs.jd_text`; panel tự gọi khi Job chưa có JD, và có nút "Lấy JD từ SR link". File phải chia sẻ "Bất kỳ ai có đường liên kết" (Người xem), nếu không sẽ báo và cho dán tay.
- CV từ link đã lưu (nút "Dùng CV đã lưu trong ATS"): Edge fn `cv-match` v4 action `drive_cv` lấy link mới nhất trong `candidate_drive_documents` (rồi `candidate_documents`), tải bằng tài khoản dịch vụ Google (secret `GOOGLE_SERVICE_ACCOUNT_JSON`, scope drive.readonly) nên file vẫn Restricted, chỉ cần chia sẻ thư mục CV (Người xem) cho email tài khoản dịch vụ. Server xoá thông tin cá nhân rồi trả chữ về để TA xem trước, sau đó mới gửi `evaluate`. CV scan/ảnh chưa đọc được (báo lỗi). SR link Restricted cũng đọc được qua tài khoản này.
- Đánh giá chi tiết cho HM (cv-match v6 trên TEST + SQL docs/migrations/20261209_ai_match_details.sql, cột `application_ai_matches.details` jsonb): AI chấm 5 tiêu chí với trọng số cố định (Kỹ năng 35, Kinh nghiệm 30, Lĩnh vực 15, Học vấn 10, Ngoại ngữ/khác 10), % = trung bình có trọng số do server tính, thiếu yêu cầu bắt buộc thì tối đa 69%. Kèm đối chiếu từng yêu cầu JD (Bắt buộc/Ưu tiên, Đáp ứng/Một phần/Thiếu/Chưa rõ + bằng chứng trong CV), khuyến nghị, câu hỏi phỏng vấn, điểm cần kiểm tra. UI: web/components/ai-match-details.tsx. Chưa chạy SQL thì vẫn lưu bản ngắn.
- AI match v3 (10/12, cv-match v7 trên TEST, rollback /mnt/project-files/ats-fixes/rollback/cv-match_v6_before_20261210.ts; PROD cần deploy giống): AI đóng vai Senior Technical Recruiter, chấm 100 điểm theo 5 tiêu chí Core skills 40 / Relevant experience 25 / Project complexity 15 / Seniority & ownership 10 / Domain & preferred 10; mức Strong ≥90, Good 80–89, Potential 65–79, Partial 50–64, Low <50 (cột verdict DB vẫn map STRONG/GOOD/PARTIAL/WEAK). details.version=3 gồm: tổng quan ứng viên, bảng điểm, JD vs CV (Exceed/Match/Partial/Need to clarify/Gap + bằng chứng), điểm mạnh, gap & rủi ro (Technical/Seniority/Domain/Missing evidence), vị trí khác phù hợp (gửi kèm tối đa 4 Job Open khác có JD), câu hỏi screening + mục đích, TA recommendation (5 lựa chọn), English summary 80–120 từ. Tiếng Việt dễ hiểu cho TA không chuyên, giữ thuật ngữ kỹ thuật tiếng Anh. Kết quả cũ (v2) vẫn hiển thị kiểu cũ; cache chỉ dùng lại kết quả v3.
- AI điền hồ sơ ứng viên (10/12, Peter: chỉ điền đúng ATS Profile, KHÔNG chấm điểm khi thêm ứng viên; cv-match v9 trên TEST, rollback ats-fixes/rollback/cv-match_v8_before_profilefill_20261210.ts): action `fill_profile` (prompt nhỏ PROFILE_SYSTEM, ~3–4K token/CV) trả current_title, current_company, total_experience_years, seniority (Intern…Manager), primary_role, location rồi ghi vào candidates. Sau khi thêm ứng viên (1 hoặc nhiều CV), web/lib/profile-fill.ts gửi CV đã xoá thông tin cá nhân, chỉ điền ô CÒN TRỐNG. Tab Hồ sơ có nút "Điền hồ sơ từ CV bằng AI" (Admin/TA của Job) đọc CV đã lưu trên Drive và GHI ĐÈ các ô đó (có hỏi xác nhận). Họ tên/email/SĐT vẫn đọc bằng pdf.js trên máy. Chấm điểm vẫn chạy tay trong tab Tổng quan; `evaluate` thành công cũng điền ô còn trống. Không cần SQL.
- Nhiều model AI free (10/12, cv-match v12 trên TEST, rollback ats-fixes/rollback/cv-match_v9_before_modelchain_20261210.ts): mỗi nhà cung cấp có danh sách model, model hết lượt (429) thì thử model kế tiếp (quota tính riêng từng model) rồi mới sang nhà cung cấp sau. Mặc định (cv-match v14, 10/12, sau khi Admin bấm "Kiểm tra kết nối AI": llama-3.3/4-scout/qwen3 và gemini-2.x trả 404 nên bỏ) Groq: gpt-oss-120b → gpt-oss-20b → kimi-k2-instruct-0905 → llama-4-maverick → llama-3.1-8b-instant; Gemini: 3-flash-preview → flash-latest → 3.1-flash-lite-preview → flash-lite-latest; OpenRouter: openrouter/free. Rollback v13 = bản git trước commit này.
- Điểm AI ổn định hơn (10/12, cv-match v15, rollback ats-fixes/rollback/cv-match_v14_before_stablescore_20261210.ts): Peter thấy % đổi mỗi lần chấm lại. Mỗi tiêu chí giờ chỉ được 0/20/40/60/80/100 theo mô tả mốc trong prompt (server làm tròn về mốc gần nhất), temperature 0 + seed 7, danh sách Job khác sắp theo tên. Vẫn có thể lệch nếu lần chấm khác do model khác chấm (fallback). Đổi bằng secret GROQ_MODELS / GEMINI_MODELS / OPENROUTER_MODELS (cách nhau dấu phẩy). Model không tồn tại (404) tự bỏ qua 1 giờ; model vừa 429 bỏ qua theo Retry-After (mặc định 2 phút). Dừng trước 130 giây. Secrets trên TEST (10/12): GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY.

- 10/12 (Peter) sửa UI: cột Chức năng ở Jobs xuống dòng sau dấu / (không đổi bố cục bảng); % AI ở pipeline bị 10px do rule global `td > strong` → class matchScore; menu Thao tác ứng viên dùng position:fixed bám theo nút (không bị Snapshot cắt); Snapshot ≥1201px sticky, cao bằng cửa sổ (dvh) để danh sách dài vẫn thấy và zoom giữ tỉ lệ.
- 10/12 Kết quả AI theo ngôn ngữ ATS (cv-match v16, rollback ats-fixes/rollback/cv-match_v15_before_translate_20261210.ts): details.lang = ngôn ngữ gốc; action `translate` dịch phần chữ (không gửi CV, chỉ kết quả đã ẩn danh) 1 lần rồi lưu vào details.translations[vi|en] (update thẳng application_ai_matches, không cần SQL). UI tự dịch khi đổi ngôn ngữ (lib/ai-match.ts localizeAiMatch). Chấm lại thì bản dịch cũ mất theo kết quả cũ.
- 11/12 (Peter) AI Match: không hiện lỗi thô khi không đọc được SR link / CV đã lưu trên Drive (file riêng tư, link sai…). Lỗi có `field` "jd"/"cv" từ cv-match giờ hiện 1 câu gợi ý ngắn màu xám (dán JD / chọn file PDF), không nêu chi tiết kỹ thuật hay email service account. Chỉ sửa web/components/ai-match-panel.tsx, Edge fn giữ nguyên.
- 10/12 Ghi chú ứng viên soạn kiểu Word (components/rich-note.tsx, Tiptap + text-style/highlight/list): lưu dạng `ats-note-html:v1\n<html>` đã lọc bằng DOMPurify, ghi chú cũ dạng chữ vẫn hiện như cũ. Chữ hiển thị tối đa 1000, lưu tối đa 10000. Edge fn `applications` v16 trên TEST nới giới hạn; cần SQL ats-fixes/rich_notes_20261210.sql (rollback trong ats-fixes/rollback) để DB nhận >1000 ký tự. Chưa có chèn ảnh (chưa có nơi lưu ảnh).


### Delete Job — 11/12/2026
- Peter chọn phương án 1: chỉ Admin hoặc TA được phân công đúng Job; Job có Application hoặc lịch sử nghiệp vụ được bảo vệ phải Close/Cancel. Xác nhận trước khi xóa vĩnh viễn; RPC kiểm tra auth.uid(), active, membership và FK; lưu snapshot Job/team trong ledger nội bộ. TEST migration `20261211_delete_empty_job.sql`; rollback chỉ gỡ RPC, không phục hồi bản ghi đã xóa. Chưa nghiệm thu UI.

### Candidate notification — 11/12/2026
- Reject + notification / POSITION_FILLED use one private queue `ats_private.rejection_mail`. Existing outcome values unchanged. `ats_rejection_mail_context` exposes status/due/sent to authorized TA/Admin only; bulk `ats_position_filled_targets` and `ats_close_position_filled_with_mail` use independently personalized emails, not BCC. Reopen cancels queued/failed; processing blocks reopen briefly and uncertain deliveries are never automatically retried. A worker heartbeat gates scheduling. TEST-only recipient allowlist, no production deployment. Claude owns adapting the seven-day Home/Pipeline reminder and removing mailto: use the current application rejection_request_id to join queue request_id; retain historical mail, don't use old notice flag as delivery proof. Existing candidate_notice migration not applied by this change. Worker: docs/offer-letter-apps-script/AtsCandidateNotification.gs (install one-minute trigger in existing Preview project), separate edge rejection-mail-dispatch. 
- (Claude, 11/12, Peter chọn "Làm tiếp theo kế hoạch") Nhắc 7 ngày đọc hàng đợi: `ats_candidate_notices` (SQL `20261211_candidate_notice_queue.sql`, rollback `.rollback.sql`) trả thêm `mail_status/mail_due_at/mail_sent_at/email_allowed`, join `rejection_mail.request_id = applications.rejection_request_id`. Đã báo = email SENT hoặc TA bấm "Đã báo cách khác" (gọi điện…; cờ `candidate_notice_sent_at` chỉ mang nghĩa này, không phải bằng chứng gửi email). QUEUED/PROCESSING = đã lên lịch, không nhắc. FAILED/UNCERTAIN/chưa có = còn phải báo. Mailto đã bỏ. Hồ sơ đã đóng POSITION_FILLED mà chưa có email: thanh Pipeline có "Gửi email" → `ats_queue_position_filled_mail` (cùng queue, worker heartbeat, allowlist TEST, lịch NOW/2/5/CUSTOM, mỗi ứng viên 1 email). FAILED → "Gửi lại" = `ats_retry_rejection_mail`. Menu Thao tác hiện trạng thái email bằng chữ (`mailStatusLabel`). Chưa trừ ngày lễ VN. Peter chọn (11/12) giao diện gọn: MỘT dải trên bảng ứng viên (gộp "Job đã đủ người · Đóng tất cả" với nhắc báo), chỉ hiện khi còn việc; bảng ứng viên không thêm chữ; xem lại + "Bỏ đánh dấu" ở tab Notes của hồ sơ bị loại có dòng "Thông báo ứng viên" (`notice-status-line.tsx`).
- (Claude, 11/12) "Từng được offer": ứng viên có offer ĐÃ DUYỆT kết thúc không tuyển (WITHDRAWN/DECLINED/EXPIRED) được gắn nhãn "Từng offer" cạnh tên ở Pipeline (mọi Job ứng viên xuất hiện) + dòng trong tab Notes. Peter: KHÔNG hiện lương/level (HM xem được). RPC đọc `ats_offer_history(job_id)` — SQL `20261212_offer_history.sql`. Ứng viên còn ACTIVE ở bước Offer mà offer đã rút: Status "Offer đã rút · Chờ quyết định".
