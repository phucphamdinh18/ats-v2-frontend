"use client";
import { readViewState, writeViewState } from "@/lib/view-state";

import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import type { Job } from "@/lib/policy";
import { useLanguage } from "./language";
import styles from "./bosch-v2-jobs.module.css";
import JobActionsMenu from "./job-actions-menu";
import { durationDays, excelStatus } from "@/lib/recruitment-dashboard";
import { talentSupplyLabel } from "@/lib/talent-supply";
import { positionTypeLabel } from "@/lib/job-report-fields";
import { jobFilled, jobPriorityLabel, jobStatusLabel, useJobTeamNames } from "@/lib/job-facts";

type Props = {
  onCreate?: () => void;
  onEdit?: (job: Job) => void;
  onDelete?: (job: Job) => void;
  canDelete?: (job: Job) => boolean;
  deleting?: boolean;
  jobs: Job[];
  allJobs: Job[];
  selectedJobId?: string | null;
  query: string;
  onQuery: (query: string) => void;
  status: string;
  onStatus: (status: string) => void;
  onSelect: (job: Job) => void;
  onOpen: (job: Job) => void;
};
const PAGE_SIZE = 10;
const dash = "—";
const factValue = (value: string | number) => <span className={value === dash ? styles.placeholder : undefined}>{value}</span>;
function sourceOf(job: Job) {
  const sources = job.metrics?.source_summary || [];
  const total = sources.reduce((sum, item) => sum + Math.max(0, item.count || 0), 0);
  if (!total) return dash;
  return [...sources].sort((a, b) => b.count - a.count)[0]?.source || dash;
}
function reqDate(value: string | null | undefined, en: boolean) {
  if (!value) return dash;
  // YYYY-MM-DD is a date-only value; do not parse in the browser's timezone.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-");
    return en ? `${d}/${m}/${y}` : `${d}/${m}/${y}`;
  }
  return value;
}
function priorityLabel(value: Job["priority"], en: boolean) {
  return jobPriorityLabel(value, en) || dash;
}
function requestLabel(value: Job["request_type"]) {
  return positionTypeLabel(value) || dash;
}

export default function BoschJobsMaster({
  jobs, allJobs, selectedJobId, query, onQuery, status, onStatus, onSelect, onOpen, onCreate, onEdit, onDelete, canDelete, deleting,
}: Props) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const [priority, setPriority] = useState(() => readViewState("ats-v2:jobs-priority-filter", "ALL"));
  const [page, setPage] = useState(() => readViewState("ats-v2:jobs-list-page", 0));
  const [snapshotId, setSnapshotId] = useState<string | null>(null);
  useEffect(() => { writeViewState("ats-v2:jobs-list-page", page); }, [page]);

  useEffect(() => { writeViewState("ats-v2:jobs-priority-filter", priority); }, [priority]);

  const labels = en ? {
    title: "Job Openings",
    overview: "Job Overview", summary: "Job Summary", total: "Total Jobs", open: "Open", draft: "Draft", onHold: "On Hold", closed: "Closed",
    search: "Search Job ID / position", allStatuses: "All Statuses", allPriorities: "All Priorities",
    job: "Job Opening", unit: "Department", req: "Req Type / Date", level: "Level / Priority",
    status: "Status", volume: "Applications", action: "Action",
    noMatch: "No Jobs match these filters.", clear: "Clear filters", select: "Select Job",
    snapshot: "Job Snapshot", requisition: "Requisition Information", progress: "Hiring Status",
    metrics: "Job-level Metrics", department: "Department", function: "Function", requestType: "Position Type",
    reqDate: "Req Date", priority: "Priority", applications: "Applications",
    topSource: "Top source", target: "Configured target", openDetail: "Open Job Detail",
    notAvailable: "Not available", source: "Source", levelLabel: "Level", candidate: "Candidates",
    section: "Section", group: "Group", model: "Talent supply model", headcount: "Headcount", yoe: "Experience (years)", location: "Location", approved: "Approved date", closedDate: "Closed date", expectedOb: "Expected OB date", srLink: "SR link", openDrive: "Open Google Drive", skills: "Skill profile", domain: "Domain", skill: "Skill", skillClass: "Skill classification", scarcity: "Talent scarcity", reportStatus: "Report status", duration: "Duration (CD)", days: "days", recruited: "Headcount filled", interview: "Interview", offer: "Offer", hired: "Hired", remarks: "Remarks", channel: "New Joiner channel",
  } : {
    title: "Vị trí tuyển dụng",
    overview: "Tổng quan Job", summary: "Tổng quan Job", total: "Tổng số Job", open: "Đang tuyển", draft: "Bản nháp", onHold: "Tạm dừng", closed: "Đã đóng",
    search: "Tìm mã hoặc tên Job", allStatuses: "Tất cả trạng thái", allPriorities: "Tất cả ưu tiên",
    job: "Vị trí tuyển dụng", unit: "Đơn vị", req: "Loại Req / Ngày", level: "Level / Ưu tiên",
    status: "Trạng thái", volume: "Hồ sơ", action: "Thao tác",
    noMatch: "Không tìm thấy Job phù hợp.", clear: "Xóa bộ lọc", select: "Chọn Job",
    snapshot: "Tóm tắt Job", requisition: "Thông tin yêu cầu tuyển", progress: "Trạng thái tuyển",
    metrics: "Số liệu theo Job", department: "Đơn vị", function: "Chức năng", requestType: "Position Type",
    reqDate: "Ngày Req", priority: "Ưu tiên", applications: "Hồ sơ",
    topSource: "Nguồn chính", target: "Mục tiêu cấu hình", openDetail: "Mở chi tiết Job",
    notAvailable: "Chưa có dữ liệu", source: "Nguồn", levelLabel: "Level", candidate: "Ứng viên",
    section: "Section", group: "Group", model: "Mô hình nguồn", headcount: "Số HC", yoe: "Kinh nghiệm (năm)", location: "Địa điểm", approved: "Ngày duyệt", closedDate: "Ngày đóng", expectedOb: "Ngày OB dự kiến", srLink: "Link SR", openDrive: "Mở Google Drive", skills: "Hồ sơ kỹ năng", domain: "Domain", skill: "Kỹ năng", skillClass: "Phân loại kỹ năng", scarcity: "Độ khan hiếm", reportStatus: "Trạng thái báo cáo", duration: "Duration (CD)", days: "ngày", recruited: "HC đã tuyển", interview: "Phỏng vấn", offer: "Offer", hired: "Đã tuyển", remarks: "Ghi chú", channel: "Kênh tuyển người mới",
  };

  const statusOptions = ["ALL", "OPEN", "DRAFT", ...allJobs.map((job) => job.status)]
    .filter((value, index, values) => values.indexOf(value) === index);
  const priorityOptions = ["ALL", "CRITICAL", "HIGH", "NORMAL", "LOW"];
  const visible = useMemo(
    () => jobs.filter((job) => priority === "ALL" || job.priority === priority),
    [jobs, priority],
  );
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const rows = visible.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const selected = allJobs.find((job) => job.id === snapshotId)
    || allJobs.find((job) => job.id === selectedJobId) || visible[0] || null;
  // Same rules as Job detail (Peter 2026-12-10): HM/HRL-TA from Team & Access, HC filled = hired + accepted offers.
  const snapshotFill = selected ? jobFilled(selected) : { hc: 1, filled: 0, remaining: 0, accepted: 0 };
  const snapshotPeople = useJobTeamNames(selected ?? null);
  const snapshotDuration = selected ? durationDays(selected, new Date().toISOString().slice(0, 10)) : null;
  const openCount = allJobs.filter((job) => job.status === "OPEN").length;
  const draftCount = allJobs.filter((job) => job.status === "DRAFT").length;
  const onHoldCount = allJobs.filter((job) => job.status === "ON_HOLD").length;
  const closedCount = allJobs.filter((job) => job.status === "CLOSED").length;
  const summary = [
    [labels.total, allJobs.length, "ALL"], [labels.open, openCount, "OPEN"],
    [labels.draft, draftCount, "DRAFT"], [labels.onHold, onHoldCount, "ON_HOLD"],
    [labels.closed, closedCount, "CLOSED"],
  ] as const;
  const chooseStatus = (nextStatus: string) => {
    onStatus(nextStatus !== "ALL" && status === nextStatus ? "ALL" : nextStatus);
    setPage(0);
  };
  const choose = (job: Job) => { setSnapshotId(job.id); onSelect(job); };
  const clear = () => { onQuery(""); onStatus("ALL"); setPriority("ALL"); setPage(0); };

  return <section className={styles.root} aria-label={labels.title}>
    <header className={styles.heading}>
      <div className={styles.crumb}><strong>Jobs</strong></div>
      <div className={styles.tabs}>
        <span className={styles.tabActive}>{labels.overview}</span>
        <JobActionsMenu job={selected} onCreate={onCreate} onEdit={onEdit} onDelete={selected && canDelete?.(selected) ? onDelete : undefined} deleting={deleting} en={en}/>
      </div>
    </header>
    <div className={styles.workspace}>
      <div className={styles.stack}>
        <section className={styles.panel} aria-label={labels.summary}>
          <div className={styles.panelHead}><h2>{labels.summary}</h2><span className={styles.count}>{en ? "Authorized Jobs" : "Job được phân quyền"}</span></div>
          <div className={styles.summary}>
            {summary.map(([label, count, filterStatus]) => <button key={label} type="button"
              aria-label={en ? `Filter jobs by ${label}` : `Lọc Job theo ${label}`}
              aria-pressed={status === filterStatus}
              className={`${styles.metric} ${status === filterStatus ? styles.metricActive : ""}`}
              onClick={() => chooseStatus(filterStatus)}>
              <strong>{count}</strong><span>{label}</span>
            </button>)}
          </div>
        </section>
        <section className={`${styles.panel} ${styles.jobsPanel}`}>
          <div className={styles.panelHead}>
            <h2>{labels.title} <span className={styles.count}>({visible.length})</span></h2>
            <div className={styles.controls}>
              <label className={styles.search}><Search size={16} aria-hidden="true"/>
                <input value={query} onChange={(event) => { onQuery(event.target.value); setPage(0); }}
                  aria-label={en ? "Search Job" : "Tìm Job"} placeholder={labels.search}/></label>
              <select className={styles.select} aria-label={en ? "Job status" : "Trạng thái Job"}
                value={status} onChange={(event) => { onStatus(event.target.value); setPage(0); }}>
                {statusOptions.map((value) => <option key={value} value={value}>
                  {value === "ALL" ? labels.allStatuses : value === "OPEN" ? labels.open : value === "DRAFT" ? labels.draft : value}
                </option>)}
              </select>
              <select className={styles.select} aria-label={en ? "Job priority" : "Ưu tiên Job"}
                value={priority} onChange={(event) => { setPriority(event.target.value); setPage(0); }}>
                {priorityOptions.map((value) => <option key={value} value={value}>
                  {value === "ALL" ? labels.allPriorities : priorityLabel(value as Job["priority"], en)}
                </option>)}
              </select>
            </div>
          </div>
          <div className={styles.tableScroll}>
            <table className={`${styles.table} ${en ? "" : styles.vietnamese}`}>
              <colgroup><col style={{ width: "30%" }}/><col style={{ width: "15%" }}/><col style={{ width: "13%" }}/><col style={{ width: "12%" }}/><col style={{ width: "17%" }}/><col style={{ width: "13%" }}/></colgroup>
              <thead><tr>
                <th scope="col">{labels.job}</th><th scope="col">{labels.unit}</th><th scope="col">{labels.function}</th>
                <th scope="col">{labels.status}</th><th scope="col">{labels.volume}</th>
                <th scope="col">{labels.action}</th>
              </tr></thead>
              <tbody>{rows.map((job) => <tr key={job.id} className={selected?.id === job.id ? styles.selected : undefined}>
                <td><div className={styles.jobCell}>
                  <button type="button" className={styles.jobName} title={job.title} aria-label={`Chọn Job ${job.title}`}
                    onClick={() => choose(job)}>{job.title}</button>
                  <span className={styles.jobCode}>{job.job_code || dash}</span></div></td>
                <td><div className={styles.departmentCell}><b className={job.business_unit ? styles.department : styles.departmentEmpty}>{job.business_unit || dash}</b></div></td>
                <td><div className={styles.departmentCell} title={job.function_group || undefined}>{job.function_group ? job.function_group.split("/").map((part, i) => <span key={i}>{i ? <>/<wbr/></> : null}{part}</span>) : dash}</div></td>
                <td><span className={`${styles.state} ${job.status === "OPEN" ? styles.open : job.status === "DRAFT" ? styles.draft : ""}`}>{job.status === "OPEN" ? labels.open : job.status === "DRAFT" ? labels.draft : job.status}</span></td>
                <td><div className={styles.applicationCell}><div><b>{job.metrics?.total_candidates ?? dash}</b> {labels.applications}</div></div></td>
                <td><button className={styles.action} type="button"
                  aria-label={en ? `Open pipeline for ${job.title}` : `Mở pipeline ${job.title}`}
                  onClick={() => onOpen(job)}>{en ? "View detail" : "Chi tiết"} <ChevronRight size={14}/></button></td>
              </tr>)}</tbody>
            </table>
            {!visible.length && <div className={styles.empty}><p>{labels.noMatch}</p>
              <button className={styles.clear} onClick={clear} type="button">{labels.clear}</button></div>}
          </div>
          <footer className={styles.footer}>
            <span>{visible.length ? `${currentPage * PAGE_SIZE + 1}–${Math.min((currentPage + 1) * PAGE_SIZE, visible.length)} / ${visible.length}` : "0"} {en ? "Jobs" : "Job"}</span>
            <div className={styles.pagination}>
              <button type="button" disabled={currentPage === 0} onClick={() => setPage(Math.max(0, currentPage - 1))}>{en ? "Previous" : "Trước"}</button>
              <span>{currentPage + 1} / {pages}</span>
              <button type="button" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>{en ? "Next" : "Sau"}</button>
            </div>
          </footer>
        </section>
      </div>
      <aside className={`${styles.panel} ${styles.snapshot}`} aria-label={labels.snapshot}>
        <div className={styles.snapshotInner}>
        {selected ? <>
          <div className={styles.snapshotHead}><h2>{selected.title}</h2><p>{selected.job_code || dash}</p></div>
          <div className={styles.snapshotSection}><h3>{labels.requisition}</h3>
            <dl className={styles.facts}>
              <dt>HRL-TA Partner</dt><dd>{factValue(snapshotPeople.loading ? "…" : snapshotPeople.ta || dash)}</dd>
              <dt>Hiring Manager</dt><dd>{factValue(snapshotPeople.loading ? "…" : snapshotPeople.hm || dash)}</dd>
              <dt>{labels.section}</dt><dd>{factValue(selected.section || dash)}</dd>
              <dt>{labels.department}</dt><dd>{factValue(selected.business_unit || dash)}</dd>
              <dt>{labels.group}</dt><dd>{factValue(selected.hiring_group || dash)}</dd>
              <dt>{labels.function}</dt><dd>{factValue(selected.function_group || dash)}</dd>
              <dt>{labels.model}</dt><dd>{factValue(talentSupplyLabel(selected.talent_supply_model) || dash)}</dd>
              <dt>{labels.requestType}</dt><dd>{factValue(requestLabel(selected.request_type))}</dd>
              <dt>{labels.headcount}</dt><dd>{factValue(selected.headcount ?? dash)}</dd>
              <dt>Target level</dt><dd>{factValue(selected.target_level || (selected.level == null ? dash : `L${selected.level}`))}</dd>
              <dt>{labels.yoe}</dt><dd>{factValue(selected.years_of_experience || dash)}</dd>
              <dt>{labels.location}</dt><dd>{factValue(selected.location || dash)}</dd>
              <dt>{labels.reqDate}</dt><dd>{factValue(reqDate(selected.req_date, en))}</dd>
              <dt>{labels.approved}</dt><dd>{factValue(reqDate(selected.approved_date, en))}</dd>
              <dt>{labels.expectedOb}</dt><dd>{factValue(reqDate(selected.expected_onboard_date, en))}</dd>
              <dt>{labels.priority}</dt><dd>{factValue(priorityLabel(selected.priority, en))}</dd>
              <dt>{labels.srLink}</dt><dd>{selected.sr_drive_url
                ? <a href={selected.sr_drive_url} target="_blank" rel="noreferrer noopener">{labels.openDrive}</a> : factValue(dash)}</dd>
            </dl>
          </div>
          <div className={styles.snapshotSection}><h3>{labels.skills}</h3>
            <dl className={styles.facts}>
              <dt>{labels.domain}</dt><dd>{factValue(selected.domain || dash)}</dd>
              <dt>{labels.skill}</dt><dd>{factValue(selected.skill_name || dash)}</dd>
              <dt>{labels.skillClass}</dt><dd>{factValue(selected.skill_classification || dash)}</dd>
              <dt>{labels.scarcity}</dt><dd>{factValue(selected.talent_scarcity || dash)}</dd>
            </dl>
          </div>
          <div className={styles.snapshotSection}><h3>{labels.progress}</h3>
            <dl className={styles.facts}>
              <dt>{labels.status}</dt><dd>{factValue(jobStatusLabel(selected.status, en))}</dd>
              <dt>{labels.reportStatus}</dt><dd>{factValue(excelStatus(selected) || dash)}</dd>
              <dt>{labels.closedDate}</dt><dd>{factValue(reqDate(selected.closed_date, en))}</dd>
              <dt>{labels.duration}</dt><dd>{factValue(snapshotDuration == null ? dash : `${snapshotDuration} ${labels.days}`)}</dd>
              <dt>{labels.channel}</dt><dd>{factValue(selected.new_joiner_channel || dash)}</dd>
              <dt>{labels.recruited}</dt><dd>{factValue(selected.status === "DRAFT" ? dash : `${snapshotFill.filled} / ${snapshotFill.hc}`)}</dd>
            </dl>
          </div>
          {/* Peter 2026-12-10: source belongs to candidates, not to a Job, so the Job shows no "Top source". */}
          <div className={styles.snapshotSection}>
            {selected.remarks && <dl className={styles.facts}><dt>{labels.remarks}</dt><dd>{selected.remarks}</dd></dl>}
            <button className={styles.primary} type="button" onClick={() => onOpen(selected)}>{labels.openDetail} <ChevronRight size={14}/></button>
          </div>
        </> : <div className={styles.empty}>{en ? "No Job selected" : "Chưa chọn Job"}</div>}
        </div>
      </aside>
    </div>
    <p className={styles.note}>{en
      ? "Job fields follow the Excel recruitment report. Counts and source data come from authorized Job metrics; unavailable fields show —."
      : "Thông tin Job theo file Excel báo cáo tuyển dụng. Chỉ số lấy từ dữ liệu Job được phân quyền; trường thiếu hiển thị —."}</p>
  </section>;
}
