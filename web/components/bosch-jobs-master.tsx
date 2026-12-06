"use client";
import { readViewState, writeViewState } from "@/lib/view-state";

import { useEffect, useMemo, useState } from "react";
import { ChevronRight, RefreshCw, Search } from "lucide-react";
import { talentSupplyLabel } from "@/lib/talent-supply";
import type { Job } from "@/lib/policy";
import { useLanguage } from "./language";
import styles from "./bosch-v2-jobs.module.css";
import JobActionsMenu from "./job-actions-menu";

type Props = {
  onCreate?: () => void;
  onEdit?: (job: Job) => void;
  jobs: Job[];
  allJobs: Job[];
  onRefresh?: () => Promise<void>;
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
  if (!value) return dash;
  const vi: Record<string, string> = { CRITICAL: "Khẩn cấp", HIGH: "Cao", NORMAL: "Bình thường", LOW: "Thấp" };
  return en ? value : (vi[value] || value);
}
function requestLabel(value: Job["request_type"], en: boolean) {
  if (!value) return dash;
  return value === "NEW" ? (en ? "New HC" : "Tuyển mới") : (en ? "Replacement" : "Thay thế");
}
function jobStateLabel(value: string, en: boolean) {
  const labels: Record<string, [string, string]> = {
    OPEN: ["Open", "Đang tuyển"], DRAFT: ["Draft", "Bản nháp"],
    ON_HOLD: ["On hold", "Tạm dừng"], PAUSED: ["On hold", "Tạm dừng"],
    CLOSED: ["Closed", "Đã đóng"], FILLED: ["Filled", "Đã tuyển đủ"],
    CANCELLED: ["Cancelled", "Đã hủy"],
  };
  return labels[value]?.[en ? 0 : 1] || value;
}

export default function BoschJobsMaster({
  jobs, allJobs, onRefresh, selectedJobId, query, onQuery, status, onStatus, onSelect, onOpen, onCreate, onEdit,
}: Props) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const [priority, setPriority] = useState(() => readViewState("ats-v2:jobs-priority-filter", "ALL"));
  const [page, setPage] = useState(() => readViewState("ats-v2:jobs-list-page", 0));
  const [snapshotId, setSnapshotId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => { writeViewState("ats-v2:jobs-list-page", page); }, [page]);

  useEffect(() => { writeViewState("ats-v2:jobs-priority-filter", priority); }, [priority]);

  const labels = en ? {
    title: "Job Openings",
    overview: "Job Overview", summary: "Job Summary", total: "Total Jobs", open: "Open", draft: "Draft", onHold: "On Hold", closed: "Closed", filled: "Filled", cancelled: "Cancelled",
    search: "Search Job ID / position", allStatuses: "All Statuses", allPriorities: "All Priorities",
    job: "Job Opening", unit: "Department", req: "Req Type / Date", level: "Level / Priority",
    status: "Status", volume: "Applications", action: "Action",
    noMatch: "No Jobs match these filters.", clear: "Clear filters", select: "Select Job",
    snapshot: "Job Snapshot", requisition: "Requisition Information", progress: "Hiring Status",
    metrics: "Job-level Metrics", department: "Department", function: "Function", requestType: "Request type",
    reqDate: "Req Date", priority: "Priority", applications: "Applications",
    topSource: "Top source", target: "Configured target", openDetail: "Open Job Detail",
    notAvailable: "Not available", source: "Source", levelLabel: "Level", candidate: "Candidates",
  } : {
    title: "Vị trí tuyển dụng",
    overview: "Tổng quan Job", summary: "Job theo trạng thái", total: "Tổng số Job", open: "Đang tuyển", draft: "Bản nháp", onHold: "Tạm dừng", closed: "Đã đóng", filled: "Đã tuyển đủ", cancelled: "Đã hủy",
    search: "Tìm mã hoặc tên Job", allStatuses: "Tất cả trạng thái", allPriorities: "Tất cả ưu tiên",
    job: "Vị trí tuyển dụng", unit: "Đơn vị", req: "Loại Req / Ngày", level: "Level / Ưu tiên",
    status: "Trạng thái", volume: "Hồ sơ", action: "Thao tác",
    noMatch: "Không tìm thấy Job phù hợp.", clear: "Xóa bộ lọc", select: "Chọn Job",
    snapshot: "Tóm tắt Job", requisition: "Thông tin yêu cầu tuyển", progress: "Trạng thái tuyển",
    metrics: "Số liệu theo Job", department: "Đơn vị", function: "Chức năng", requestType: "Loại yêu cầu",
    reqDate: "Ngày Req", priority: "Ưu tiên", applications: "Hồ sơ",
    topSource: "Nguồn chính", target: "Mục tiêu cấu hình", openDetail: "Mở chi tiết Job",
    notAvailable: "Chưa có dữ liệu", source: "Nguồn", levelLabel: "Level", candidate: "Ứng viên",
  };

  const statusOptions = ["ALL", "OPEN", "DRAFT", "ON_HOLD", "CLOSED", "FILLED", "CANCELLED", ...allJobs.map((job) => job.status)]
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
  const openCount = allJobs.filter((job) => job.status === "OPEN").length;
  const draftCount = allJobs.filter((job) => job.status === "DRAFT").length;
  const onHoldCount = allJobs.filter((job) => job.status === "ON_HOLD" || job.status === "PAUSED").length;
  const closedCount = allJobs.filter((job) => job.status === "CLOSED").length;
  const filledCount = allJobs.filter((job) => job.status === "FILLED").length;
  const cancelledCount = allJobs.filter((job) => job.status === "CANCELLED").length;
  const summary = [
    [labels.total, allJobs.length, "ALL"], [labels.open, openCount, "OPEN"],
    [labels.draft, draftCount, "DRAFT"], [labels.onHold, onHoldCount, "ON_HOLD"],
    [labels.closed, closedCount, "CLOSED"], [labels.filled, filledCount, "FILLED"],
    [labels.cancelled, cancelledCount, "CANCELLED"],
  ] as const;
  // Overview metrics use the same authorized, per-job API snapshot as each Job row.
  // Keep unknown metrics unknown instead of treating a missing/forbidden API result as zero.
  const sumMetric = (key: "total_candidates" | "interview_count" | "offer_count" | "hired_count") => {
    if (!allJobs.length) return 0;
    if (allJobs.some((job) => job.metrics?.[key] == null)) return dash;
    return allJobs.reduce((sum, job) => sum + (job.metrics?.[key] || 0), 0);
  };
  const funnelSummary = [
    [en ? "Applications" : "Hồ sơ ứng tuyển", sumMetric("total_candidates")],
    [en ? "In interview" : "Đang ở vòng Interview", sumMetric("interview_count")],
    [en ? "In offer" : "Đang ở vòng Offer", sumMetric("offer_count")],
    [en ? "Hired" : "Đã tuyển", sumMetric("hired_count")],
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
        <JobActionsMenu job={selected} onCreate={onCreate} onEdit={onEdit} en={en}/>
      </div>
    </header>
    <section className={styles.panel} aria-label={en ? "Recruitment totals across authorized jobs" : "Tổng số liệu tuyển dụng của các Job được phân quyền"}>
      <div className={styles.panelHead}><div><h2>{en ? "Recruitment overview" : "Tổng quan tuyển dụng"}</h2>
        <span className={styles.count}>{en ? "Current pipeline by Job" : "Số ứng viên hiện ở từng bước pipeline"}</span></div>
        {onRefresh && <button className={styles.action} type="button" disabled={refreshing} onClick={async () => {
          setRefreshing(true);
          try { await onRefresh(); } finally { setRefreshing(false); }
        }}><RefreshCw size={14} aria-hidden="true"/>{refreshing ? (en ? "Refreshing…" : "Đang cập nhật…") : (en ? "Refresh data" : "Cập nhật số liệu")}</button>}
      </div>
      <div className={`${styles.summary} ${styles.funnelSummary}`}>
        {funnelSummary.map(([label, count]) => <div className={styles.funnelMetric} key={label}>
          <strong>{count}</strong><span>{label}</span>
        </div>)}
      </div>
    </section>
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
                  {value === "ALL" ? labels.allStatuses : jobStateLabel(value, en)}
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
              <colgroup><col style={{ width: "24%" }}/><col style={{ width: "13%" }}/><col style={{ width: "11%" }}/><col style={{ width: "11%" }}/><col style={{ width: "13%" }}/><col style={{ width: "16%" }}/><col style={{ width: "12%" }}/></colgroup>
              <thead><tr>
                <th scope="col">{labels.job}</th><th scope="col">{labels.unit}</th><th scope="col">{labels.function}</th>
                <th scope="col">{labels.status}</th><th scope="col">{labels.volume}</th>
                <th scope="col">{en ? "Interview / Offer / Hired" : "Interview / Offer / Đã tuyển"}</th>
                <th scope="col">{labels.action}</th>
              </tr></thead>
              <tbody>{rows.map((job) => <tr key={job.id} className={selected?.id === job.id ? styles.selected : undefined}>
                <td><div className={styles.jobCell}>
                  <button type="button" className={styles.jobName} title={job.title} aria-label={`Chọn Job ${job.title}`}
                    onClick={() => choose(job)}>{job.title}</button>
                  <span className={styles.jobCode}>{job.job_code || dash}</span></div></td>
                <td><div className={styles.departmentCell}><b className={job.business_unit ? styles.department : styles.departmentEmpty}>{job.business_unit || dash}</b></div></td>
                <td><div className={styles.departmentCell}>{job.function_group || dash}</div></td>
                <td><span className={`${styles.state} ${job.status === "OPEN" ? styles.open : job.status === "DRAFT" ? styles.draft : ""}`}>{jobStateLabel(job.status, en)}</span></td>
                <td><div className={styles.applicationCell}><div><b>{job.metrics?.total_candidates ?? dash}</b> {labels.applications}</div>
                  <div className={styles.dim} title={sourceOf(job)}>{sourceOf(job)}</div></div></td>
                <td><div className={styles.applicationCell}>
                  <b>{job.metrics?.interview_count ?? dash}</b> / <b>{job.metrics?.offer_count ?? dash}</b> / <b>{job.metrics?.hired_count ?? dash}</b>
                </div></td>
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
              <dt>Section</dt><dd>{factValue(selected.section || dash)}</dd>
              <dt>{labels.department}</dt><dd>{factValue(selected.business_unit || dash)}</dd>
              <dt>{labels.function}</dt><dd>{factValue(selected.function_group || dash)}</dd>
              <dt>{labels.requestType}</dt><dd>{factValue(requestLabel(selected.request_type, en))}</dd>
              <dt>{labels.reqDate}</dt><dd>{factValue(reqDate(selected.req_date, en))}</dd>
              <dt>{labels.levelLabel}</dt><dd>{factValue(selected.level == null ? dash : `L${selected.level}`)}</dd>
              <dt>{labels.priority}</dt><dd>{factValue(priorityLabel(selected.priority, en))}</dd>
            </dl>
          </div>
          <div className={styles.snapshotSection}><h3>{labels.progress}</h3>
            <dl className={styles.facts}>
              <dt>{labels.status}</dt><dd>{factValue(selected.status)}</dd>
              <dt>{en ? "Headcount" : "Số HC"}</dt><dd>{factValue(selected.headcount ?? dash)}</dd>
              <dt>{en ? "Talent supply model" : "Mô hình nguồn"}</dt><dd>{factValue(talentSupplyLabel(selected.talent_supply_model) || dash)}</dd>
              <dt>{en ? "Approved date" : "Ngày duyệt"}</dt><dd>{factValue(reqDate(selected.approved_date ?? null, en))}</dd>
              <dt>{en ? "Closed date" : "Ngày đóng"}</dt><dd>{factValue(reqDate(selected.closed_date ?? null, en))}</dd>
            </dl>
          </div>
          <div className={styles.snapshotSection}><h3>{labels.metrics}</h3>
            <dl className={styles.facts}>
              <dt>{labels.applications}</dt><dd>{factValue(selected.metrics?.total_candidates ?? dash)}</dd>
              <dt>{labels.topSource}</dt><dd>{factValue(sourceOf(selected))}</dd>
            </dl>
            <button className={styles.primary} type="button" onClick={() => onOpen(selected)}>{labels.openDetail} <ChevronRight size={14}/></button>
          </div>
        </> : <div className={styles.empty}>{en ? "No Job selected" : "Chưa chọn Job"}</div>}
        </div>
      </aside>
    </div>
    <p className={styles.note}>{en
      ? "Job counts cover your authorized scope. Application, Interview, Offer and Hired cards show current pipeline stages, not weekly activity totals; refresh to load the latest ATS data. Offer totals may be unavailable for roles without Offer access."
      : "Số Job theo phạm vi bạn được phân quyền. Các thẻ Hồ sơ, Interview, Offer và Đã tuyển là số ứng viên hiện ở pipeline, không phải tổng phát sinh theo tuần; bấm Cập nhật số liệu để lấy dữ liệu ATS mới nhất. Offer có thể không hiển thị với vai trò không được xem Offer."}</p>
  </section>;
}
