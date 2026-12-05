"use client";

import { useMemo, useState } from "react";
import { BriefcaseBusiness, ChevronRight, FileText, RefreshCw, Search, UsersRound } from "lucide-react";
import type { Job } from "@/lib/policy";
import { useLanguage } from "./language";
import styles from "./bosch-recruitment-report.module.css";

type Props = {
  jobs: Job[];
  onRefresh: () => Promise<void>;
  onOpenJob: (job: Job) => void;
};

const dash = "—";
const count = (value: number) => new Intl.NumberFormat().format(value);

function statusText(status: string, en: boolean) {
  const names: Record<string, [string, string]> = {
    OPEN: ["Open", "Đang tuyển"], DRAFT: ["Draft", "Bản nháp"],
    ON_HOLD: ["On hold", "Tạm dừng"], PAUSED: ["On hold", "Tạm dừng"],
    CLOSED: ["Closed", "Đã đóng"], FILLED: ["Filled", "Đã tuyển đủ"],
    CANCELLED: ["Cancelled", "Đã hủy"],
  };
  return names[status]?.[en ? 0 : 1] || status;
}

function dateText(value: string | null | undefined, locale: string) {
  if (!value) return dash;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T00:00:00Z` : value);
  return Number.isNaN(date.getTime()) ? dash : new Intl.DateTimeFormat(locale, {
    day: "2-digit", month: "short", year: "numeric", timeZone: dateOnly ? "UTC" : undefined,
  }).format(date);
}

function aggregate(jobs: Job[], key: "total_candidates" | "new_count" | "screening_count" | "interview_count" | "offer_count" | "hired_count") {
  if (jobs.some((job) => job.metrics?.[key] == null)) return null;
  return jobs.reduce((total, job) => total + (job.metrics?.[key] || 0), 0);
}

export default function BoschRecruitmentReport({ jobs, onRefresh, onOpenJob }: Props) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [departmentFilter, setDepartmentFilter] = useState("ALL");
  const [refreshing, setRefreshing] = useState(false);
  const statuses = useMemo(() => [...new Set(jobs.map((job) => job.status === "PAUSED" ? "ON_HOLD" : job.status))].sort(), [jobs]);
  const departments = useMemo(() => [...new Set(jobs.map((job) => job.business_unit).filter((value): value is string => !!value))].sort(), [jobs]);
  const visible = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase(locale);
    return jobs.filter((job) => (statusFilter === "ALL" || job.status === statusFilter || (statusFilter === "ON_HOLD" && job.status === "PAUSED"))
      && (departmentFilter === "ALL" || job.business_unit === departmentFilter)
      && (!normalized || `${job.title} ${job.job_code || ""} ${job.business_unit || ""}`.toLocaleLowerCase(locale).includes(normalized)));
  }, [jobs, query, statusFilter, departmentFilter, locale]);

  const statusCards = [
    { label: en ? "Total jobs" : "Tổng số Job", value: count(jobs.length), key: "ALL", icon: BriefcaseBusiness },
    { label: en ? "Open" : "Đang tuyển", value: count(jobs.filter((job) => job.status === "OPEN").length), key: "OPEN", icon: BriefcaseBusiness },
    { label: en ? "Draft" : "Bản nháp", value: count(jobs.filter((job) => job.status === "DRAFT").length), key: "DRAFT", icon: FileText },
    { label: en ? "On hold" : "Tạm dừng", value: count(jobs.filter((job) => ["ON_HOLD", "PAUSED"].includes(job.status)).length), key: "ON_HOLD", icon: BriefcaseBusiness },
    { label: en ? "Closed" : "Đã đóng", value: count(jobs.filter((job) => job.status === "CLOSED").length), key: "CLOSED", icon: BriefcaseBusiness },
    { label: en ? "Filled" : "Đã tuyển đủ", value: count(jobs.filter((job) => job.status === "FILLED").length), key: "FILLED", icon: UsersRound },
    { label: en ? "Cancelled" : "Đã hủy", value: count(jobs.filter((job) => job.status === "CANCELLED").length), key: "CANCELLED", icon: FileText },
  ];
  const pipeline = [
    { label: en ? "Applications" : "Hồ sơ", key: "total_candidates" as const },
    { label: en ? "New" : "Mới", key: "new_count" as const },
    { label: en ? "Screening" : "Sàng lọc", key: "screening_count" as const },
    { label: en ? "Interview" : "Phỏng vấn", key: "interview_count" as const },
    { label: en ? "Offer" : "Offer", key: "offer_count" as const },
    { label: en ? "Hired" : "Đã tuyển", key: "hired_count" as const },
  ];
  const totals = Object.fromEntries(pipeline.map(({ key }) => [key, aggregate(jobs, key)])) as Record<typeof pipeline[number]["key"], number | null>;
  const sources = useMemo(() => {
    const bySource = new Map<string, number>();
    for (const job of jobs) for (const item of job.metrics?.source_summary || []) {
      const label = [item.source, item.sub_source].filter(Boolean).join(" · ") || (en ? "Unspecified" : "Chưa phân loại");
      bySource.set(label, (bySource.get(label) || 0) + Math.max(0, item.count || 0));
    }
    return [...bySource].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [jobs, en]);
  const totalSourced = sources.reduce((sum, source) => sum + source.value, 0);

  return <section className={styles.page} aria-label={en ? "Recruitment report" : "Báo cáo tuyển dụng"}>
    <header className={styles.pageHeader}>
      <div>
        <p className={styles.eyebrow}>{en ? "RECRUITMENT · ALL AUTHORIZED JOBS" : "TUYỂN DỤNG · TẤT CẢ JOB ĐƯỢC PHÂN QUYỀN"}</p>
        <h1>{en ? "Recruitment report" : "Báo cáo tuyển dụng"}</h1>
        <p className={styles.subtitle}>{en ? "Live overview of requisition status and the current candidate pipeline." : "Tổng quan realtime về trạng thái Job và pipeline ứng viên hiện tại."}</p>
      </div>
      <button className={styles.refresh} type="button" disabled={refreshing} onClick={async () => {
        setRefreshing(true);
        try { await onRefresh(); } finally { setRefreshing(false); }
      }}><RefreshCw size={15} aria-hidden="true"/>{refreshing ? (en ? "Updating…" : "Đang cập nhật…") : (en ? "Refresh data" : "Cập nhật số liệu")}</button>
    </header>

    <section className={styles.statusGrid} aria-label={en ? "Job status summary" : "Tổng hợp trạng thái Job"}>
      {statusCards.map(({ label, value, key, icon: Icon }) => <button key={label} className={`${styles.statusCard} ${statusFilter === key ? styles.statusSelected : ""}`} type="button" aria-pressed={statusFilter === key} onClick={() => setStatusFilter(statusFilter === key && key !== "ALL" ? "ALL" : key)}>
        <span className={styles.statusIcon}><Icon size={18}/></span><span className={styles.statusValue}>{value}</span><span className={styles.statusLabel}>{label}</span><ChevronRight size={16} className={styles.statusArrow}/>
      </button>)}
    </section>

    <section className={styles.panel} aria-label={en ? "Current candidate pipeline" : "Pipeline ứng viên hiện tại"}>
      <div className={styles.panelHeading}><div><h2>{en ? "Current pipeline" : "Pipeline hiện tại"}</h2><p>{en ? "Current application stage counts across your authorized jobs." : "Số hồ sơ hiện ở từng bước trên các Job bạn được phân quyền."}</p></div><span className={styles.live}><i/> {en ? "Live ATS data" : "Dữ liệu ATS hiện tại"}</span></div>
      <div className={styles.pipelineGrid}>{pipeline.map(({ label, key }) => <div className={styles.pipelineCell} key={key}><span>{label}</span><strong>{totals[key] == null ? dash : count(totals[key]!)}</strong></div>)}</div>
    </section>

    <section className={styles.panel} aria-label={en ? "Job report" : "Báo cáo theo Job"}>
      <div className={styles.panelHeading}><div><h2>{en ? "Jobs & hiring status" : "Danh sách Job & tình trạng tuyển dụng"}</h2><p>{en ? `${visible.length} of ${jobs.length} authorized jobs` : `${visible.length}/${jobs.length} Job được phân quyền`}</p></div>
        <div className={styles.filters}>
          <label className={styles.search}><Search size={15} aria-hidden="true"/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={en ? "Search job or ID" : "Tìm tên Job hoặc mã"} aria-label={en ? "Search jobs" : "Tìm Job"}/></label>
          <select value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)} aria-label={en ? "Filter by department" : "Lọc theo đơn vị"}><option value="ALL">{en ? "All departments" : "Tất cả đơn vị"}</option>{departments.map((department) => <option key={department}>{department}</option>)}</select>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label={en ? "Filter by job status" : "Lọc theo trạng thái Job"}><option value="ALL">{en ? "All statuses" : "Tất cả trạng thái"}</option>{statuses.map((status) => <option key={status} value={status}>{statusText(status, en)}</option>)}</select>
        </div>
      </div>
      {visible.length ? <div className={styles.tableWrap}><table className={styles.table}><thead><tr>
        <th>{en ? "Job" : "Job"}</th><th>{en ? "Department" : "Đơn vị"}</th><th>{en ? "Req date" : "Ngày Req"}</th><th>{en ? "Status" : "Trạng thái"}</th><th>{en ? "Applications" : "Hồ sơ"}</th><th>{en ? "Interview" : "Phỏng vấn"}</th><th>Offer</th><th>{en ? "Hired" : "Đã tuyển"}</th><th>{en ? "Priority" : "Ưu tiên"}</th><th>{en ? "Action" : "Thao tác"}</th>
      </tr></thead><tbody>{visible.map((job) => <tr key={job.id}>
        <td><strong>{job.title}</strong><small>{job.job_code || dash}</small></td><td>{job.business_unit || dash}</td><td>{dateText(job.req_date, locale)}</td><td><span className={`${styles.statusBadge} ${job.status === "OPEN" ? styles.open : ""}`}>{statusText(job.status, en)}</span></td><td>{job.metrics?.total_candidates ?? dash}</td><td>{job.metrics?.interview_count ?? dash}</td><td>{job.metrics?.offer_count ?? dash}</td><td>{job.metrics?.hired_count ?? dash}</td><td>{job.priority ? (en ? job.priority : ({ CRITICAL: "Khẩn cấp", HIGH: "Cao", NORMAL: "Bình thường", LOW: "Thấp" } as Record<string, string>)[job.priority]) : dash}</td><td><button className={styles.openJob} type="button" onClick={() => onOpenJob(job)}>{en ? "Open job" : "Mở Job"}<ChevronRight size={14}/></button></td>
      </tr>)}</tbody></table></div> : <div className={styles.empty}><FileText size={24}/><strong>{en ? "No jobs match these filters" : "Không có Job phù hợp với bộ lọc"}</strong><span>{en ? "Change the search or filters to view the report." : "Thay đổi từ khóa hoặc bộ lọc để xem báo cáo."}</span></div>}
    </section>

    <section className={styles.panel} aria-label={en ? "Application source summary" : "Tổng hợp nguồn ứng viên"}>
      <div className={styles.panelHeading}><div><h2>{en ? "Application sources" : "Nguồn hồ sơ ứng tuyển"}</h2><p>{en ? "Current applications grouped by source; this is not an accepted-offer ranking." : "Hồ sơ hiện tại theo nguồn; đây không phải xếp hạng theo Offer accepted."}</p></div><span className={styles.sourceTotal}><UsersRound size={16}/>{count(totalSourced)} {en ? "tagged applications" : "hồ sơ có nguồn"}</span></div>
      {sources.length ? <div className={styles.sourceList}>{sources.slice(0, 8).map((source) => <div className={styles.sourceRow} key={source.name}><span className={styles.sourceName}>{source.name}</span><span className={styles.sourceBar}><i style={{ width: `${Math.max(2, Math.round(source.value / Math.max(1, sources[0].value) * 100))}%` }}/></span><strong>{count(source.value)}</strong><small>{totalSourced ? `${Math.round(source.value / totalSourced * 100)}%` : "—"}</small></div>)}</div> : <div className={styles.empty}><span>{en ? "No source data is available for these jobs." : "Chưa có dữ liệu nguồn cho các Job này."}</span></div>}
    </section>

    <p className={styles.dataNote}>{en
      ? "Counts are current pipeline snapshots, not weekly activity totals. The Excel report also calculates requested/recruited headcount, cancellations, accepted/rejected offers, time-to-fill and aging from historical fields; those fields are not currently available in ATS for a reliable all-job calculation. Offer values remain unavailable when the existing role permissions hide them."
      : "Các số hồ sơ là ảnh chụp pipeline hiện tại, không phải số phát sinh theo tuần. Excel còn tính HC yêu cầu/đã tuyển, hủy, Offer accepted/rejected, time-to-fill và aging từ dữ liệu lịch sử; ATS hiện chưa có đủ trường để tính các chỉ số đó chính xác cho toàn bộ Job. Offer giữ trạng thái chưa khả dụng nếu quyền hiện tại không cho phép xem."}</p>
  </section>;
}
