"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Download, RefreshCw } from "lucide-react";
import { allHomeOffers } from "@/lib/home-data";
import type { Job } from "@/lib/policy";
import {
  ALL, UNSET, averageDuration, emptyFilters, fillRate, filterOptions, groupBy, locationKey, modelKey, modelOrder,
  remainingPivot, requestedJobs, requestsByMonth, sectionKey, summarize, unitKey, type DashboardFilters, type DashboardRow,
  dimensionKeys, excelColumns, excelCsv, excelRows, offerStatsByJob, withOfferStats, type ExcelIssue, type OfferStats,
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
    storyTitle: (remaining: number, jobs: number) => remaining > 0 ? `${remaining} HC remain across ${jobs} Jobs with open demand` : "No HC remain in active demand for this selection",
    storySub: "Executive readout · current authorized Job snapshot; use the evidence below to validate the conclusion.",
    storyEmptyTitle: "No Jobs match the selected filters",
    storyEmptySub: "Adjust the filters to see an evidence-based summary. No activity is inferred for an empty selection.",
    storyEvidence: "Evidence",
    storyNext: "Next step",
    storyEvidenceText: (remaining: number, onHold: number, fill: string) => `${remaining} HC remain; ${onHold} are on hold. Fill rate: ${fill}.`,
    storyNextChecks: (jobs: number) => `${jobs} Job${jobs === 1 ? "" : "s"} have data checks to resolve. Start with the flagged records below.`,
    storyNextGap: (units: string[], remaining: number) => `Review remaining demand in ${joinWithConjunction(units, "and")} (${remaining} HC${units.length === 1 ? "" : " each"}).`,
    storyNextClear: "No issues were found by the available checks. Continue monitoring remaining demand.",
    funnel: "Candidates by current stage", funnelHint: "Current ATS snapshot; counts are not stage-to-stage conversion rates",
    applications: "Applications", newCount: "New", screening: "Screening", interview: "Interview", offer: "Offer", hired: "Hired",
    byUnit: "Hiring progress by department", byUnitHint: "Like the “MS-Hiring progress” sheet",
    byLocation: "Status by location", byLocationHint: "Like the “Hanoi recruitment status” sheet",
    pivot: "Remaining HC by section and level", pivotHint: "Open and on-hold Jobs; Dept. when Section is empty",
    byModel: "Hiring status by talent supply model", byModelHint: "Like the “2026 Hiring Status” sheet",
    monthly: "Requested HC by month", monthlyHint: (year: string) => year === ALL ? "Approved date (or request date), all years" : `Approved date (or request date), ${year}`,
    total: "Total", none: "No Jobs match these filters.", noRemaining: "No remaining HC.",
    hcNote: "HC uses each Job's Headcount field. Recruited = accepted offers or hires, whichever is higher (capped at headcount), or the full headcount for Filled Jobs; Closed or Cancelled Jobs count their unfilled HC as cancelled.",
    gapsTitle: "In the Excel report but not yet in ATS",
    gapsBody: "These still need new data before the report can show them.",
    gaps: [
      "Shortlisted by TA vs. by HM (ATS has one Screening step)",
      "Approved HC separate from requested HC, monthly targets and weekly insight notes",
    ],
    dimension: "Breakdown by", dims: { domain: "Domain", skill_classification: "Skill classification", talent_scarcity: "Talent scarcity", hiring_group: "Group" },
    dimensionHint: "Requested, recruited and remaining HC",
    sheet: "Recruitment report sheet", sheetHint: "One row per Job, same columns and formulas as the Excel sheet",
    exportCsv: "Export CSV (Excel)", offersUnavailable: "Offer data is not available for your role, so offer columns show —.",
    checks: "Data checks (Guidelines)", checksNone: "All checks pass.",
    issue: { negativeDuration: "Duration is negative (closed date before approved date)", missingApproved: "Missing approved date", missingClosed: "Closed or cancelled without a closed date", offerOpen: "#Offer − accepted − refused ≠ 0 (an offer is still waiting)", stillOpen: "All HC recruited but the Job is still open: close it and set the closed date", internLevel: "Intern Intake must have target level Intern", mobilityChannel: "Internal mobility needs New Joiner channel Normal IJR or Org re-assignment" } as Record<ExcelIssue, string>,
    statusLabel: { Processing: "Processing", "On Hold": "On Hold", Closed: "Closed", Cancelled: "Cancelled" } as Record<string, string>,
    sheetHead: { position: "Position", status: "STATUS", duration: "Duration (CD)", hc: "HC", recruited: "Recruited", cancelled: "Cancelled", remaining: "Remaining", app: "Applications", shortlisted: "Shortlisted", interview: "Interview", offered: "Offered", accepted: "Accepted", refused: "Refused", joiner: "New joiner", obDate: "OB date", deviation: "OB deviation", domain: "Domain", scarcity: "Scarcity" },
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  } : {
    crumb: "Tuyển dụng · tất cả Job được phân quyền", title: "Báo cáo tuyển dụng",
    subtitle: "Số liệu trực tiếp từ các Job bạn được phân quyền. Không tính Job bản nháp.",
    year: "Năm duyệt", section: "Section", unit: "Dept", location: "Địa điểm", model: "Mô hình nguồn", all: "Tất cả", unset: "Chưa có", noYear: "Chưa có ngày",
    refresh: "Cập nhật số liệu", refreshing: "Đang cập nhật…",
    requested: "HC yêu cầu", recruited: "HC đã tuyển", remaining: "HC còn lại", cancelled: "HC đã hủy", fill: "Tỷ lệ hoàn thành",
    onHold: (n: number) => `${n} tạm dừng`, fillHint: "Đã tuyển ÷ (yêu cầu − đã hủy)",
    duration: "Thời gian tuyển TB", durationValue: (d: number) => `${d} ngày`, durationHint: (n: number) => `Từ ngày duyệt đến ngày đóng, ${n} Job`, durationNone: "Cần ngày duyệt và ngày đóng",
    storyTitle: (remaining: number, jobs: number) => remaining > 0 ? `Còn ${remaining} HC trên ${jobs} Job đang có nhu cầu tuyển` : "Không còn HC trong nhu cầu tuyển đang mở của phạm vi lọc",
    storySub: "Tóm tắt điều hành · ảnh chụp trạng thái Job hiện tại trong phạm vi được phân quyền; đối chiếu bằng chứng bên dưới.",
    storyEmptyTitle: "Không có Job khớp bộ lọc đã chọn",
    storyEmptySub: "Điều chỉnh bộ lọc để xem tóm tắt có dữ liệu đối chiếu. Không suy diễn hoạt động khi không có Job phù hợp.",
    storyEvidence: "Bằng chứng",
    storyNext: "Việc tiếp theo",
    storyEvidenceText: (remaining: number, onHold: number, fill: string) => `Còn ${remaining} HC; trong đó ${onHold} HC đang tạm dừng. Tỷ lệ hoàn thành: ${fill}.`,
    storyNextChecks: (jobs: number) => `${jobs} Job có điểm cần kiểm tra dữ liệu. Bắt đầu từ các bản ghi được đánh dấu bên dưới.`,
    storyNextGap: (units: string[], remaining: number) => `Ưu tiên rà soát nhu cầu còn lại tại ${joinWithConjunction(units, "và")} (${remaining} HC${units.length === 1 ? "" : " mỗi đơn vị"}).`,
    storyNextClear: "Các kiểm tra dữ liệu hiện có không phát hiện vấn đề. Tiếp tục theo dõi HC còn lại.",
    funnel: "Ứng viên theo stage hiện tại", funnelHint: "Ảnh chụp ATS hiện tại; đây không phải tỷ lệ chuyển đổi giữa các stage",
    applications: "Hồ sơ", newCount: "Mới", screening: "Sàng lọc", interview: "Phỏng vấn", offer: "Offer", hired: "Đã tuyển",
    byUnit: "Tiến độ tuyển dụng theo đơn vị", byUnitHint: "Tương tự sheet “MS-Hiring progress”",
    byLocation: "Tình trạng theo địa điểm", byLocationHint: "Tương tự sheet “Hanoi recruitment status”",
    pivot: "HC còn lại theo Section và level", pivotHint: "Job đang tuyển hoặc tạm dừng; dùng Dept khi chưa có Section",
    byModel: "Tình trạng tuyển theo mô hình nguồn", byModelHint: "Tương tự sheet “2026 Hiring Status”",
    monthly: "HC yêu cầu theo tháng", monthlyHint: (year: string) => year === ALL ? "Theo ngày duyệt (hoặc ngày yêu cầu), mọi năm" : `Theo ngày duyệt (hoặc ngày yêu cầu), năm ${year}`,
    total: "Tổng", none: "Không có Job nào khớp bộ lọc.", noRemaining: "Không còn HC cần tuyển.",
    hcNote: "HC lấy từ trường Số HC của Job. Đã tuyển = số offer được nhận hoặc số người đã tuyển, lấy số lớn hơn (tối đa bằng Số HC), hoặc đủ Số HC nếu Job đã tuyển đủ; Job đã đóng hoặc đã hủy tính phần HC chưa tuyển là đã hủy.",
    gapsTitle: "Có trong file Excel nhưng ATS chưa có dữ liệu",
    gapsBody: "Các mục này vẫn cần thêm dữ liệu thì báo cáo mới hiển thị được.",
    gaps: [
      "Shortlist bởi TA và bởi HM tách riêng (ATS chỉ có một bước Sàng lọc)",
      "HC được duyệt tách riêng với HC yêu cầu, chỉ tiêu theo tháng và ghi chú insight hằng tuần",
    ],
    dimension: "Phân tích theo", dims: { domain: "Domain", skill_classification: "Phân loại kỹ năng", talent_scarcity: "Độ khan hiếm", hiring_group: "Group" },
    dimensionHint: "HC yêu cầu, đã tuyển và còn lại",
    sheet: "Bảng chi tiết theo Job", sheetHint: "Mỗi dòng một Job, cùng cột và công thức với sheet Excel",
    exportCsv: "Xuất CSV (mở bằng Excel)", offersUnavailable: "Vai trò của bạn không xem được dữ liệu Offer, nên các cột Offer hiển thị —.",
    checks: "Kiểm tra dữ liệu (theo Guidelines)", checksNone: "Tất cả kiểm tra đều đạt.",
    issue: { negativeDuration: "Duration âm (ngày đóng trước ngày duyệt)", missingApproved: "Thiếu ngày duyệt", missingClosed: "Đã đóng/hủy nhưng thiếu ngày đóng", offerOpen: "#Offer − accepted − refused ≠ 0 (còn offer chờ phản hồi)", stillOpen: "Đã tuyển đủ HC nhưng Job vẫn mở: hãy đóng Job và nhập ngày đóng", internLevel: "Intern Intake phải có target level Intern", mobilityChannel: "Internal mobility phải có kênh Normal IJR hoặc Org re-assignment" } as Record<ExcelIssue, string>,
    statusLabel: { Processing: "Processing", "On Hold": "On Hold", Closed: "Closed", Cancelled: "Cancelled" } as Record<string, string>,
    sheetHead: { position: "Vị trí", status: "STATUS", duration: "Duration (ngày)", hc: "HC", recruited: "Đã tuyển", cancelled: "Đã hủy", remaining: "Còn lại", app: "Hồ sơ", shortlisted: "Shortlist", interview: "Phỏng vấn", offered: "Offer", accepted: "Nhận", refused: "Từ chối", joiner: "Người mới", obDate: "Ngày OB", deviation: "Lệch OB", domain: "Domain", scarcity: "Khan hiếm" },
    months: ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "T9", "T10", "T11", "T12"],
  };
}

function num(value: number | null) { return value == null ? dash : value.toLocaleString(); }

function joinWithConjunction(values: string[], conjunction: string) {
  if (values.length < 2) return values[0] ?? "";
  if (values.length === 2) return `${values[0]} ${conjunction} ${values[1]}`;
  return `${values.slice(0, -1).join(", ")} ${conjunction} ${values[values.length - 1]}`;
}

export default function RecruitmentDashboard({ jobs, onRefresh }: { jobs: Job[]; onRefresh?: () => Promise<unknown> | void }) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const t = text(en);
  const [filters, setFilters] = useState<DashboardFilters>(emptyFilters);
  const [refreshing, setRefreshing] = useState(false);
  const [dimension, setDimension] = useState<keyof typeof dimensionKeys>("domain");
  const [offerStats, setOfferStats] = useState<Map<string, OfferStats> | null>(null);
  const offerTicket = useRef(0);
  const loadOffers = useCallback(async () => {
    const ticket = ++offerTicket.current;
    try {
      const offers = await allHomeOffers(() => ticket === offerTicket.current);
      if (ticket === offerTicket.current) setOfferStats(offerStatsByJob(offers));
    } catch {
      if (ticket === offerTicket.current) setOfferStats(null);
    }
  }, []);
  useEffect(() => { void loadOffers(); return () => { offerTicket.current++; }; }, [loadOffers]);
  const reportJobs = useMemo(() => withOfferStats(jobs, offerStats), [jobs, offerStats]);
  const options = useMemo(() => filterOptions(reportJobs), [reportJobs]);
  const scoped = useMemo(() => requestedJobs(reportJobs, filters), [reportJobs, filters]);
  const today = new Date().toISOString().slice(0, 10);
  const sheet = useMemo(() => excelRows(scoped, today), [scoped, today]);
  const issues = sheet.filter((row) => row.issues.length);
  const byDimension = useMemo(() => groupBy(scoped, dimensionKeys[dimension]), [scoped, dimension]);
  const exportCsv = () => {
    const blob = new Blob([excelCsv(sheet)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `recruitment-report-${today}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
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
  const remainingJobs = sheet.filter((row) => row.remaining > 0).length;
  const unitsWithRemaining = byUnit.filter((row) => row.remaining > 0);
  const maxUnitRemaining = Math.max(0, ...unitsWithRemaining.map((row) => row.remaining));
  const priorityUnits = unitsWithRemaining
    .filter((row) => row.remaining === maxUnitRemaining)
    .map((row) => label(row.key));
  const nextStep = issues.length
    ? t.storyNextChecks(issues.length)
    : priorityUnits.length
      ? t.storyNextGap(priorityUnits, maxUnitRemaining)
      : t.storyNextClear;
  const rateLabel = rate == null ? dash : `${rate}%`;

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
          try { await Promise.all([onRefresh(), loadOffers()]); } finally { setRefreshing(false); }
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

    <section className={styles.story} aria-label={en ? "Executive summary" : "Tóm tắt điều hành"}>
      <div className={styles.storyLead}>
        <span className={styles.storyEyebrow}>{en ? "KEY MESSAGE" : "KẾT LUẬN CHÍNH"}</span>
        <h2>{scoped.length ? t.storyTitle(total.remaining, remainingJobs) : t.storyEmptyTitle}</h2>
        <p>{scoped.length ? t.storySub : t.storyEmptySub}</p>
      </div>
      <div className={styles.storySide}>
        <div><span>{t.storyEvidence}</span><p>{scoped.length ? t.storyEvidenceText(total.remaining, total.onHold, rateLabel) : dash}</p></div>
        <div><span>{t.storyNext}</span><p>{scoped.length ? nextStep : (en ? "Adjust the filters." : "Điều chỉnh bộ lọc.")}</p></div>
      </div>
    </section>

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
      <section className={styles.panel} aria-label={t.dimension}>
        <div className={styles.panelHead}><h2>{t.dimension}{" "}
          <select className={styles.inlineSelect} value={dimension} onChange={(e) => setDimension(e.target.value as keyof typeof dimensionKeys)}>
            {(Object.keys(dimensionKeys) as (keyof typeof dimensionKeys)[]).map((key) => <option key={key} value={key}>{t.dims[key]}</option>)}
          </select></h2><span>{t.dimensionHint}</span></div>
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead><tr><th scope="col">{t.dims[dimension]}</th><th scope="col">{t.requested}</th><th scope="col">{t.recruited}</th>
              <th scope="col">{t.cancelled}</th><th scope="col">{t.remaining}</th><th scope="col">{t.applications}</th><th scope="col">{t.fill}</th></tr></thead>
            <tbody>{byDimension.map((row) => { const r = fillRate(row); return <tr key={row.key}><th scope="row">{label(row.key)}</th>
              <td>{row.requested}</td><td>{row.recruited}</td><td>{row.cancelled}</td>
              <td className={row.remaining ? styles.attention : undefined}>{row.remaining}</td>
              <td>{num(row.applications)}</td><td>{r == null ? dash : `${r}%`}</td></tr>; })}</tbody>
          </table>
        </div>
      </section>

      <section className={styles.panel} aria-label={t.checks}>
        <div className={styles.panelHead}><h2>{t.checks}</h2><span>{issues.length ? `${issues.length} Job` : ""}</span></div>
        {!issues.length ? <p className={styles.empty}>{t.checksNone}</p> : <ul className={styles.checks}>
          {issues.map((row) => <li key={row.job.id}><b>{row.job.job_code || row.job.title}</b> · {row.job.title}: {row.issues.map((issue) => t.issue[issue as ExcelIssue]).join("; ")}</li>)}
        </ul>}
      </section>

      <section className={styles.panel} aria-label={t.sheet}>
        <div className={styles.panelHead}><h2>{t.sheet}</h2><span>{t.sheetHint}</span>
          <button className={styles.action} type="button" onClick={exportCsv}><Download size={14} aria-hidden="true"/>{t.exportCsv}</button></div>
        {!offerStats && <p className={styles.note}>{t.offersUnavailable}</p>}
        <div className={styles.scroll}>
          <table className={`${styles.table} ${styles.sheet}`}>
            <thead><tr>
              <th scope="col">No.</th><th scope="col">{t.model}</th><th scope="col">{t.section}</th><th scope="col">{t.unit}</th>
              <th scope="col" className={styles.textHead}>{t.sheetHead.position}</th><th scope="col">{t.sheetHead.domain}</th><th scope="col">{t.sheetHead.scarcity}</th>
              <th scope="col">{t.sheetHead.status}</th><th scope="col">{t.sheetHead.duration}</th><th scope="col">{t.sheetHead.hc}</th>
              <th scope="col">{t.sheetHead.recruited}</th><th scope="col">{t.sheetHead.cancelled}</th><th scope="col">{t.sheetHead.remaining}</th>
              <th scope="col">{t.sheetHead.app}</th><th scope="col">{t.sheetHead.shortlisted}</th><th scope="col">{t.sheetHead.interview}</th>
              <th scope="col">{t.sheetHead.offered}</th><th scope="col">{t.sheetHead.accepted}</th><th scope="col">{t.sheetHead.refused}</th>
              <th scope="col">{t.sheetHead.joiner}</th><th scope="col">{t.sheetHead.obDate}</th><th scope="col">{t.sheetHead.deviation}</th>
            </tr></thead>
            <tbody>{sheet.map((row) => <tr key={row.job.id} className={row.issues.length ? styles.flagged : undefined}>
              <td>{row.no}</td><td className={styles.textCell}>{modelLabel(row.job.talent_supply_model || UNSET)}</td>
              <td className={styles.textCell}>{row.job.section || dash}</td><td className={styles.textCell}>{row.job.business_unit || dash}</td>
              <th scope="row">{row.job.sr_drive_url ? <a href={row.job.sr_drive_url} target="_blank" rel="noreferrer noopener">{row.job.title}</a> : row.job.title}
                {row.job.job_code && <small className={styles.code}>{row.job.job_code}</small>}</th>
              <td className={styles.textCell}>{row.job.domain || dash}</td><td className={styles.textCell}>{row.job.talent_scarcity || dash}</td>
              <td className={styles.textCell}>{row.status ? t.statusLabel[row.status] : dash}</td><td>{row.duration ?? dash}</td>
              <td>{row.requested}</td><td>{row.recruited}</td><td>{row.cancelled}</td>
              <td className={row.remaining ? styles.attention : undefined}>{row.remaining}</td>
              <td>{num(row.applications)}</td><td>{num(row.shortlisted)}</td><td>{num(row.interview)}</td>
              <td>{num(row.offered)}</td><td>{num(row.accepted)}</td><td>{num(row.refused)}</td>
              <td className={styles.textCell}>{row.joinerName || dash}</td><td>{row.joinerDate || dash}</td><td>{row.obDeviation ?? dash}</td>
            </tr>)}</tbody>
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
