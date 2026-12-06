"use client";

import { useMemo, useState, type ChangeEvent } from "react";
import { RefreshCw } from "lucide-react";
import type { Job } from "@/lib/policy";
import {
  ALL, UNSET, averageDuration, emptyFilters, fillRate, filterOptions, groupBy, locationKey, modelKey, modelOrder,
  remainingPivot, requestedJobs, requestsByMonth, sectionKey, summarize, unitKey, type DashboardFilters, type DashboardRow,
} from "@/lib/recruitment-dashboard";
import { talentSupplyLabel } from "@/lib/talent-supply";
import { useLanguage } from "./language";
import styles from "./recruitment-dashboard.module.css";

const dash = "—";

function text(en: boolean) {
  return en ? {
    crumb: "Recruitment · all authorized Jobs", title: "Recruitment report",
    subtitle: "Live from ATS Jobs you are authorized to see. Draft Jobs are not counted.",
    year: "Approved year", section: "Section", unit: "Dept.", location: "Location", model: "Talent supply model", all: "All", unset: "Not set", noYear: "No date",
    refresh: "Refresh data", refreshing: "Refreshing…",
    requested: "Requested HC", recruited: "Recruited HC", remaining: "Remaining HC", cancelled: "Cancelled HC", fill: "Fill rate",
    onHold: (n: number) => `${n} on hold`, fillHint: "Recruited ÷ (requested − cancelled)",
    duration: "Avg. time to close", durationValue: (d: number) => `${d} days`, durationHint: (n: number) => `Approved → closed date, ${n} Jobs`, durationNone: "Needs approved and closed dates",
    funnel: "Candidate funnel", funnelHint: "Candidates currently at each pipeline step",
    applications: "Applications", newCount: "New", screening: "Screening", interview: "Interview", offer: "Offer", hired: "Hired",
    byUnit: "Hiring progress by department", byUnitHint: "Like the “MS-Hiring progress” sheet",
    byLocation: "Status by location", byLocationHint: "Like the “Hanoi recruitment status” sheet",
    pivot: "Remaining HC by section and level", pivotHint: "Open and on-hold Jobs; Dept. when Section is empty",
    byModel: "Hiring status by talent supply model", byModelHint: "Like the “2026 Hiring Status” sheet",
    monthly: "Requested HC by month", monthlyHint: (year: string) => year === ALL ? "Approved date (or request date), all years" : `Approved date (or request date), ${year}`,
    total: "Total", none: "No Jobs match these filters.", noRemaining: "No remaining HC.",
    hcNote: "HC uses each Job's Headcount field. Recruited = hires (capped at headcount) or the full headcount for Filled Jobs; Closed or Cancelled Jobs count their unfilled HC as cancelled.",
    gapsTitle: "In the Excel report but not yet in ATS",
    gapsBody: "These still need new data before the report can show them.",
    gaps: [
      "Approved HC separate from requested HC",
      "Domain, skill, skill classification and talent scarcity",
      "Offer refused, shortlisted by TA/HM, joiner channel and onboarding deviation",
      "Monthly targets, Q4 demand cost estimates and weekly insight notes",
    ],
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  } : {
    crumb: "Tuyển dụng · tất cả Job được phân quyền", title: "Báo cáo tuyển dụng",
    subtitle: "Số liệu trực tiếp từ các Job bạn được phân quyền. Không tính Job bản nháp.",
    year: "Năm duyệt", section: "Section", unit: "Dept", location: "Địa điểm", model: "Mô hình nguồn", all: "Tất cả", unset: "Chưa có", noYear: "Chưa có ngày",
    refresh: "Cập nhật số liệu", refreshing: "Đang cập nhật…",
    requested: "HC yêu cầu", recruited: "HC đã tuyển", remaining: "HC còn lại", cancelled: "HC đã hủy", fill: "Tỷ lệ hoàn thành",
    onHold: (n: number) => `${n} tạm dừng`, fillHint: "Đã tuyển ÷ (yêu cầu − đã hủy)",
    duration: "Thời gian tuyển TB", durationValue: (d: number) => `${d} ngày`, durationHint: (n: number) => `Từ ngày duyệt đến ngày đóng, ${n} Job`, durationNone: "Cần ngày duyệt và ngày đóng",
    funnel: "Phễu ứng viên", funnelHint: "Số ứng viên hiện ở từng bước pipeline",
    applications: "Hồ sơ", newCount: "Mới", screening: "Sàng lọc", interview: "Phỏng vấn", offer: "Offer", hired: "Đã tuyển",
    byUnit: "Tiến độ tuyển dụng theo đơn vị", byUnitHint: "Tương tự sheet “MS-Hiring progress”",
    byLocation: "Tình trạng theo địa điểm", byLocationHint: "Tương tự sheet “Hanoi recruitment status”",
    pivot: "HC còn lại theo Section và level", pivotHint: "Job đang tuyển hoặc tạm dừng; dùng Dept khi chưa có Section",
    byModel: "Tình trạng tuyển theo mô hình nguồn", byModelHint: "Tương tự sheet “2026 Hiring Status”",
    monthly: "HC yêu cầu theo tháng", monthlyHint: (year: string) => year === ALL ? "Theo ngày duyệt (hoặc ngày yêu cầu), mọi năm" : `Theo ngày duyệt (hoặc ngày yêu cầu), năm ${year}`,
    total: "Tổng", none: "Không có Job nào khớp bộ lọc.", noRemaining: "Không còn HC cần tuyển.",
    hcNote: "HC lấy từ trường Số HC của Job. Đã tuyển = số người được tuyển (tối đa bằng Số HC), hoặc đủ Số HC nếu Job đã tuyển đủ; Job đã đóng hoặc đã hủy tính phần HC chưa tuyển là đã hủy.",
    gapsTitle: "Có trong file Excel nhưng ATS chưa có dữ liệu",
    gapsBody: "Các mục này vẫn cần thêm dữ liệu thì báo cáo mới hiển thị được.",
    gaps: [
      "HC được duyệt (Approved HC) tách riêng với HC yêu cầu",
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
  const [filters, setFilters] = useState<DashboardFilters>(emptyFilters);
  const [refreshing, setRefreshing] = useState(false);
  const options = useMemo(() => filterOptions(jobs), [jobs]);
  const scoped = useMemo(() => requestedJobs(jobs, filters), [jobs, filters]);
  const total = useMemo(() => summarize(scoped), [scoped]);
  const byUnit = useMemo(() => groupBy(scoped, unitKey, sectionKey), [scoped]);
  const byModel = useMemo(() => groupBy(scoped, modelKey).sort((a, b) => modelOrder(a.key, b.key)), [scoped]);
  const duration = useMemo(() => averageDuration(scoped), [scoped]);
  const byLocation = useMemo(() => groupBy(scoped, locationKey), [scoped]);
  const pivot = useMemo(() => remainingPivot(scoped), [scoped]);
  const months = useMemo(() => requestsByMonth(scoped), [scoped]);
  const monthMax = Math.max(1, ...months);
  const rate = fillRate(total);
  const label = (key: string) => key === UNSET ? t.unset : key;
  const modelLabel = (key: string) => key === UNSET ? t.unset : talentSupplyLabel(key) || key;
  const set = (key: keyof DashboardFilters) => (event: ChangeEvent<HTMLSelectElement>) =>
    setFilters((current) => ({ ...current, [key]: event.target.value }));

  const funnel: [string, number | null][] = [
    [t.applications, total.applications], [t.newCount, total.newCount], [t.screening, total.screening], [t.interview, total.interview], [t.offer, total.offer], [t.hired, total.hired],
  ];
  const funnelMax = Math.max(1, ...funnel.map(([, value]) => value ?? 0));

  const progressRow = (row: DashboardRow, isTotal = false) => {
    const rowRate = fillRate(row);
    return <tr key={row.key} className={isTotal ? styles.totalRow : undefined}>
      {isTotal ? <th scope="row" colSpan={2}>{t.total}</th> : <><td className={styles.textCell}>{label(row.section)}</td><th scope="row">{label(row.key)}</th></>}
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
        <label><span>{t.section}</span><select value={filters.section} onChange={set("section")}>
          <option value={ALL}>{t.all}</option>
          {options.sections.map((value) => <option key={value} value={value}>{label(value)}</option>)}
        </select></label>
        <label><span>{t.unit}</span><select value={filters.unit} onChange={set("unit")}>
          <option value={ALL}>{t.all}</option>
          {options.units.map((value) => <option key={value} value={value}>{label(value)}</option>)}
        </select></label>
        <label><span>{t.location}</span><select value={filters.location} onChange={set("location")}>
          <option value={ALL}>{t.all}</option>
          {options.locations.map((value) => <option key={value} value={value}>{label(value)}</option>)}
        </select></label>
        <label><span>{t.model}</span><select value={filters.model} onChange={set("model")}>
          <option value={ALL}>{t.all}</option>
          {options.models.map((value) => <option key={value} value={value}>{modelLabel(value)}</option>)}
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
      <div className={styles.kpi}><span>{t.duration}</span><strong>{duration ? t.durationValue(duration.days) : dash}</strong>
        <small>{duration ? t.durationHint(duration.jobs) : t.durationNone}</small></div>
    </div>
    <p className={styles.note}>{t.hcNote}</p>

    {!scoped.length ? <p className={styles.empty}>{t.none}</p> : <>
      <section className={styles.panel} aria-label={t.byUnit}>
        <div className={styles.panelHead}><h2>{t.byUnit}</h2><span>{t.byUnitHint}</span></div>
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead><tr>
              <th scope="col">{t.section}</th><th scope="col" className={styles.textHead}>{t.unit}</th><th scope="col">{t.requested}</th><th scope="col">{t.applications}</th>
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
              <thead><tr><th scope="col">{t.section}</th>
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

      <section className={styles.panel} aria-label={t.byModel}>
        <div className={styles.panelHead}><h2>{t.byModel}</h2><span>{t.byModelHint}</span></div>
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead><tr><th scope="col">{t.model}</th><th scope="col">{t.requested}</th><th scope="col">{t.recruited}</th>
              <th scope="col">{t.cancelled}</th><th scope="col">{t.remaining}</th><th scope="col">{t.applications}</th>
              <th scope="col">{t.offer}</th><th scope="col">{t.hired}</th></tr></thead>
            <tbody>{byModel.map((row) => <tr key={row.key}><th scope="row">{modelLabel(row.key)}</th>
              <td>{row.requested}</td><td>{row.recruited}</td><td>{row.cancelled}</td>
              <td className={row.remaining ? styles.attention : undefined}>{row.remaining}</td>
              <td>{num(row.applications)}</td><td>{num(row.offer)}</td><td>{num(row.hired)}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </>}

    <section className={`${styles.panel} ${styles.gaps}`} aria-label={t.gapsTitle}>
      <div className={styles.panelHead}><h2>{t.gapsTitle}</h2><span>{t.gapsBody}</span></div>
      <ul>{t.gaps.map((item) => <li key={item}>{item}</li>)}</ul>
    </section>
  </section>;
}
