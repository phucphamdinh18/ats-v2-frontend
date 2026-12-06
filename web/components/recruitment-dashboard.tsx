"use client";

import { useMemo, useState, type ChangeEvent } from "react";
import { RefreshCw } from "lucide-react";
import type { Job } from "@/lib/policy";
import {
  ALL, UNSET, fillRate, filterOptions, groupBy, locationKey, remainingPivot, requestedJobs,
  requestsByMonth, summarize, unitKey, type DashboardFilters, type DashboardRow,
} from "@/lib/recruitment-dashboard";
import { useLanguage } from "./language";
import styles from "./recruitment-dashboard.module.css";

const dash = "—";

function text(en: boolean) {
  return en ? {
    crumb: "Reports", title: "Recruitment dashboard",
    subtitle: "Live from ATS Jobs you are authorized to see. Draft Jobs are not counted.",
    year: "Request year", unit: "Department", location: "Location", all: "All", unset: "Not set", noYear: "No request date",
    refresh: "Refresh data", refreshing: "Refreshing…",
    requested: "Requested HC", recruited: "Recruited HC", remaining: "Remaining HC", cancelled: "Cancelled HC", fill: "Fill rate",
    onHold: (n: number) => `${n} on hold`, fillHint: "Recruited ÷ (requested − cancelled)",
    funnel: "Candidate funnel", funnelHint: "Candidates currently at each pipeline step",
    applications: "Applications", interview: "Interview", offer: "Offer", hired: "Hired",
    byUnit: "Hiring progress by department", byUnitHint: "Like the “MS-Hiring progress” sheet",
    byLocation: "Status by location", byLocationHint: "Like the “Hanoi recruitment status” sheet",
    pivot: "Remaining HC by department and level", pivotHint: "Open and on-hold Jobs without a hire",
    monthly: "Requested HC by month", monthlyHint: (year: string) => year === ALL ? "Request date, all years" : `Request date, ${year}`,
    total: "Total", none: "No Jobs match these filters.", noRemaining: "No remaining HC.",
    hcNote: "ATS has no headcount field yet, so each Job counts as 1 HC.",
    gapsTitle: "In the Excel report but not yet in ATS",
    gapsBody: "These need new Job fields before the dashboard can show them. Nothing has been added yet.",
    gaps: [
      "Headcount per Job (Total HCs) and Approved HC",
      "Section vs. Department (ATS has one Department field)",
      "Talent supply model: Hiring, Intern Intake, Internal Mobility, Sub-leasing",
      "Approved date, closed date and time-to-fill",
      "Domain, skill, skill classification and talent scarcity",
      "Offer refused, shortlisted by TA/HM, joiner channel and onboarding deviation",
      "Monthly targets, Q4 demand cost estimates and weekly insight notes",
    ],
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  } : {
    crumb: "Báo cáo", title: "Dashboard tuyển dụng",
    subtitle: "Số liệu trực tiếp từ các Job bạn được phân quyền. Không tính Job bản nháp.",
    year: "Năm yêu cầu", unit: "Đơn vị", location: "Địa điểm", all: "Tất cả", unset: "Chưa có", noYear: "Chưa có ngày yêu cầu",
    refresh: "Cập nhật số liệu", refreshing: "Đang cập nhật…",
    requested: "HC yêu cầu", recruited: "HC đã tuyển", remaining: "HC còn lại", cancelled: "HC đã hủy", fill: "Tỷ lệ hoàn thành",
    onHold: (n: number) => `${n} tạm dừng`, fillHint: "Đã tuyển ÷ (yêu cầu − đã hủy)",
    funnel: "Phễu ứng viên", funnelHint: "Số ứng viên hiện ở từng bước pipeline",
    applications: "Hồ sơ", interview: "Phỏng vấn", offer: "Offer", hired: "Đã tuyển",
    byUnit: "Tiến độ tuyển dụng theo đơn vị", byUnitHint: "Tương tự sheet “MS-Hiring progress”",
    byLocation: "Tình trạng theo địa điểm", byLocationHint: "Tương tự sheet “Hanoi recruitment status”",
    pivot: "HC còn lại theo đơn vị và level", pivotHint: "Job đang tuyển hoặc tạm dừng, chưa có người được tuyển",
    monthly: "HC yêu cầu theo tháng", monthlyHint: (year: string) => year === ALL ? "Theo ngày yêu cầu, mọi năm" : `Theo ngày yêu cầu, năm ${year}`,
    total: "Tổng", none: "Không có Job nào khớp bộ lọc.", noRemaining: "Không còn HC cần tuyển.",
    hcNote: "ATS chưa có trường số lượng HC, nên mỗi Job được tính là 1 HC.",
    gapsTitle: "Có trong file Excel nhưng ATS chưa có dữ liệu",
    gapsBody: "Cần thêm trường cho Job thì dashboard mới hiển thị được. Hiện chưa thêm gì.",
    gaps: [
      "Số HC của mỗi Job (Total HCs) và HC được duyệt (Approved HC)",
      "Tách Section và Dept (ATS chỉ có một trường Đơn vị)",
      "Mô hình nguồn: Hiring, Intern Intake, Internal Mobility, Sub-leasing",
      "Ngày duyệt, ngày đóng và thời gian tuyển (Duration)",
      "Domain, kỹ năng, phân loại kỹ năng và độ khan hiếm",
      "Offer bị từ chối, shortlist bởi TA/HM, kênh tuyển và lệch ngày onboard",
      "Chỉ tiêu theo tháng, chi phí dự kiến Q4 và ghi chú insight hằng tuần",
    ],
    months: ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "T9", "T10", "T11", "T12"],
  };
}

function num(value: number | null) { return value == null ? dash : value.toLocaleString(); }

export default function RecruitmentDashboard({ jobs, onRefresh }: { jobs: Job[]; onRefresh?: () => Promise<unknown> | void }) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const t = text(en);
  const [filters, setFilters] = useState<DashboardFilters>({ location: ALL, unit: ALL, year: ALL });
  const [refreshing, setRefreshing] = useState(false);
  const options = useMemo(() => filterOptions(jobs), [jobs]);
  const scoped = useMemo(() => requestedJobs(jobs, filters), [jobs, filters]);
  const total = useMemo(() => summarize(scoped), [scoped]);
  const byUnit = useMemo(() => groupBy(scoped, unitKey), [scoped]);
  const byLocation = useMemo(() => groupBy(scoped, locationKey), [scoped]);
  const pivot = useMemo(() => remainingPivot(scoped), [scoped]);
  const months = useMemo(() => requestsByMonth(scoped), [scoped]);
  const monthMax = Math.max(1, ...months);
  const rate = fillRate(total);
  const label = (key: string) => key === UNSET ? t.unset : key;
  const set = (key: keyof DashboardFilters) => (event: ChangeEvent<HTMLSelectElement>) =>
    setFilters((current) => ({ ...current, [key]: event.target.value }));

  const funnel: [string, number | null][] = [
    [t.applications, total.applications], [t.interview, total.interview], [t.offer, total.offer], [t.hired, total.hired],
  ];
  const funnelMax = Math.max(1, ...funnel.map(([, value]) => value ?? 0));

  const progressRow = (row: DashboardRow, isTotal = false) => {
    const rowRate = fillRate(row);
    return <tr key={row.key} className={isTotal ? styles.totalRow : undefined}>
      <th scope="row">{isTotal ? t.total : label(row.key)}</th>
      <td>{row.requested}</td><td>{num(row.applications)}</td><td>{num(row.interview)}</td><td>{num(row.offer)}</td>
      <td>{row.recruited}</td><td>{row.cancelled}</td><td className={row.remaining ? styles.attention : undefined}>{row.remaining}</td>
      <td>{rowRate == null ? dash : `${rowRate}%`}</td>
    </tr>;
  };

  return <section className={styles.root} aria-label={t.title}>
    <header className={styles.heading}>
      <div className={styles.crumb}>{t.crumb}</div>
      <div className={styles.titleRow}>
        <div><h1>{t.title}</h1><p className={styles.muted}>{t.subtitle}</p></div>
        {onRefresh && <button className={styles.action} type="button" disabled={refreshing} onClick={async () => {
          setRefreshing(true);
          try { await onRefresh(); } finally { setRefreshing(false); }
        }}><RefreshCw size={14} aria-hidden="true"/>{refreshing ? t.refreshing : t.refresh}</button>}
      </div>
      <div className={styles.filters}>
        <label><span>{t.year}</span><select value={filters.year} onChange={set("year")}>
          <option value={ALL}>{t.all}</option>
          {options.years.map((value) => <option key={value} value={value}>{value === UNSET ? t.noYear : value}</option>)}
        </select></label>
        <label><span>{t.unit}</span><select value={filters.unit} onChange={set("unit")}>
          <option value={ALL}>{t.all}</option>
          {options.units.map((value) => <option key={value} value={value}>{label(value)}</option>)}
        </select></label>
        <label><span>{t.location}</span><select value={filters.location} onChange={set("location")}>
          <option value={ALL}>{t.all}</option>
          {options.locations.map((value) => <option key={value} value={value}>{label(value)}</option>)}
        </select></label>
      </div>
    </header>

    <div className={styles.kpis}>
      <div className={styles.kpi}><span>{t.requested}</span><strong>{total.requested}</strong></div>
      <div className={styles.kpi}><span>{t.recruited}</span><strong>{total.recruited}</strong></div>
      <div className={styles.kpi}><span>{t.remaining}</span><strong>{total.remaining}</strong>
        {total.onHold > 0 && <small>{t.onHold(total.onHold)}</small>}</div>
      <div className={styles.kpi}><span>{t.cancelled}</span><strong>{total.cancelled}</strong></div>
      <div className={styles.kpi}><span>{t.fill}</span><strong>{rate == null ? dash : `${rate}%`}</strong><small>{t.fillHint}</small></div>
    </div>
    <p className={styles.note}>{t.hcNote}</p>

    {!scoped.length ? <p className={styles.empty}>{t.none}</p> : <>
      <section className={styles.panel} aria-label={t.byUnit}>
        <div className={styles.panelHead}><h2>{t.byUnit}</h2><span>{t.byUnitHint}</span></div>
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead><tr>
              <th scope="col">{t.unit}</th><th scope="col">{t.requested}</th><th scope="col">{t.applications}</th>
              <th scope="col">{t.interview}</th><th scope="col">{t.offer}</th><th scope="col">{t.recruited}</th>
              <th scope="col">{t.cancelled}</th><th scope="col">{t.remaining}</th><th scope="col">{t.fill}</th>
            </tr></thead>
            <tbody>{byUnit.map((row) => progressRow(row))}</tbody>
            <tfoot>{progressRow(total, true)}</tfoot>
          </table>
        </div>
      </section>

      <div className={styles.grid}>
        <section className={styles.panel} aria-label={t.funnel}>
          <div className={styles.panelHead}><h2>{t.funnel}</h2><span>{t.funnelHint}</span></div>
          <ul className={styles.bars}>
            {funnel.map(([name, value]) => <li key={name}>
              <span className={styles.barLabel}>{name}</span>
              <span className={styles.barTrack}><span className={styles.barFill} style={{ width: `${((value ?? 0) / funnelMax) * 100}%` }}/></span>
              <b>{num(value)}</b>
            </li>)}
          </ul>
        </section>
        <section className={styles.panel} aria-label={t.monthly}>
          <div className={styles.panelHead}><h2>{t.monthly}</h2><span>{t.monthlyHint(filters.year)}</span></div>
          <div className={styles.columns} role="img" aria-label={months.map((value, index) => `${t.months[index]}: ${value}`).join(", ")}>
            {months.map((value, index) => <div key={index} className={styles.column}>
              <b>{value || ""}</b>
              <span className={styles.columnBar} style={{ height: `${(value / monthMax) * 100}%` }}/>
              <small>{t.months[index]}</small>
            </div>)}
          </div>
        </section>
      </div>

      <div className={styles.grid}>
        <section className={styles.panel} aria-label={t.pivot}>
          <div className={styles.panelHead}><h2>{t.pivot}</h2><span>{t.pivotHint}</span></div>
          {!pivot.rows.length ? <p className={styles.empty}>{t.noRemaining}</p> : <div className={styles.scroll}>
            <table className={styles.table}>
              <thead><tr><th scope="col">{t.unit}</th>
                {pivot.levels.map((level) => <th key={level} scope="col">{level === UNSET ? t.unset : level}</th>)}
                <th scope="col">{t.total}</th></tr></thead>
              <tbody>{pivot.rows.map((row) => <tr key={row.unit}><th scope="row">{label(row.unit)}</th>
                {row.cells.map((value, index) => <td key={pivot.levels[index]}>{value || ""}</td>)}
                <td><b>{row.total}</b></td></tr>)}</tbody>
            </table>
          </div>}
        </section>
        <section className={styles.panel} aria-label={t.byLocation}>
          <div className={styles.panelHead}><h2>{t.byLocation}</h2><span>{t.byLocationHint}</span></div>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead><tr><th scope="col">{t.location}</th><th scope="col">{t.requested}</th><th scope="col">{t.recruited}</th>
                <th scope="col">{t.cancelled}</th><th scope="col">{t.remaining}</th></tr></thead>
              <tbody>{byLocation.map((row) => <tr key={row.key}><th scope="row">{label(row.key)}</th>
                <td>{row.requested}</td><td>{row.recruited}</td><td>{row.cancelled}</td>
                <td className={row.remaining ? styles.attention : undefined}>{row.remaining}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      </div>
    </>}

    <section className={`${styles.panel} ${styles.gaps}`} aria-label={t.gapsTitle}>
      <div className={styles.panelHead}><h2>{t.gapsTitle}</h2><span>{t.gapsBody}</span></div>
      <ul>{t.gaps.map((item) => <li key={item}>{item}</li>)}</ul>
    </section>
  </section>;
}
