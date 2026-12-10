"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Info, Printer, RefreshCw } from "lucide-react";
import type { Job } from "@/lib/policy";
import { listApplicationStates, listJobActivity, outcomeError, weekLabel, isoWeek, type ActivityEvent } from "@/lib/application-outcomes";
import {
  ACTIVE_JOB, FEEDBACK_DAYS, LONG_OPEN_DAYS, MIN_TREND, NO_NEW_DAYS, PERIODS, UNSET, actions, bottleneck, buildReport, chunks, departmentCompare, departmentTotal, scarcityCompare, jobsInScope, OTHER_SOURCE, sourceCompare, topSources, periodRange, problems, reportCsv,
  unitOf, type Action, type DepartmentRow, type Period, type PeriodRange, type FunnelStep, type JobData, type Problem, type Report, type RiskKind,
} from "@/lib/recruitment-report";
import { useLanguage } from "./language";
import styles from "./recruitment-report.module.css";


const dash = "—";
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "±0");

const VN = 7 * 3600_000;
const ymd = (d: Date) => { const l = new Date(d.getTime() + VN); return { y: l.getUTCFullYear(), m: l.getUTCMonth() + 1, d: l.getUTCDate() }; };
const dm = (d: Date) => { const x = ymd(d); return `${x.d}/${x.m}`; };

function copy(en: boolean, period: Period) {
  const P = (en
    ? { year: ["this year", "the same days last year", "Year"], quarter: ["this quarter", "the same days last quarter", "Quarter"], month: ["this month", "the same days last month", "Month"], week: ["this week", "the same days last week", "Week"] }
    : { year: ["năm nay", "cùng kỳ năm trước", "Năm"], quarter: ["quý này", "cùng kỳ quý trước", "Quý"], month: ["tháng này", "cùng kỳ tháng trước", "Tháng"], week: ["tuần này", "cùng kỳ tuần trước", "Tuần"] })[period];
  const [cur, prev] = P;
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
  const per = period === "year" || period === "quarter" ? (en ? "month" : "tháng") : (en ? "week" : "tuần");
  const step: Record<FunnelStep["key"], string> = en
    ? { screen: "New → Screening", interview: "Screening → Interview", offer: "Interview → Offer", hire: "Offer → Hired" }
    : { screen: "Mới → Sơ loại", interview: "Sơ loại → Phỏng vấn", offer: "Phỏng vấn → Offer", hire: "Offer → Hired" };
  const join = (xs: string[]) => (xs.length < 2 ? xs[0] ?? "" : `${xs.slice(0, -1).join(", ")} ${en ? "and" : "và"} ${xs[xs.length - 1]}`);
  return {
    step, join,
    crumb: en ? "Recruitment · Jobs you can see" : "Tuyển dụng · các Job bạn được phân quyền",
    title: en ? "Recruitment report" : "Báo cáo tuyển dụng",
    periodTab: (p: Period) => ({ year: en ? "Year" : "Năm", quarter: en ? "Quarter" : "Quý", month: en ? "Month" : "Tháng", week: en ? "Week" : "Tuần" })[p],
    periodName: (r: PeriodRange) => {
      const s = ymd(r.start);
      if (r.period === "year") return `${en ? "Year" : "Năm"} ${s.y}`;
      if (r.period === "quarter") return `${en ? "Q" : "Quý "}${Math.floor((s.m - 1) / 3) + 1}/${s.y}`;
      if (r.period === "month") return `${en ? "Month" : "Tháng"} ${s.m}/${s.y}`;
      return `${en ? "Week" : "Tuần"} ${isoWeek(r.start).week} (${weekLabel(r.start)})`;
    },
    compare: (r: PeriodRange) => `${en ? "Compared with" : "So với"} ${prev} (${dm(r.prevStart)} – ${dm(new Date(r.prevEnd.getTime() - 1))})`,
    bucket: (b: { start: Date; kind: "month" | "week" }) => (b.kind === "month" ? `${en ? "M" : "T"}${ymd(b.start).m}` : `W${isoWeek(b.start).week}`),
    unit: en ? "Department" : "Phòng ban", all: en ? "All" : "Tất cả", unset: en ? "Not set" : "Chưa có",
    refresh: en ? "Refresh" : "Cập nhật số liệu", loading: en ? "Loading ATS activity…" : "Đang tải hoạt động từ ATS…",
    empty: en ? "No open or recently closed Jobs match this filter." : "Không có Job đang tuyển hoặc mới đóng khớp bộ lọc.",
    headline: (r: Report, ps: Problem[]) => {
      const hired = en ? `${cur[0].toUpperCase() + cur.slice(1)}: ${r.hires.now} hired` : `${cur[0].toUpperCase() + cur.slice(1)} đã tuyển ${r.hires.now} người`;
      const open = r.progress.hc === 0 ? (en ? "no open Jobs" : "không còn Job đang tuyển")
        : en ? `${r.progress.remaining} HC still open on ${r.jobs} Jobs` : `còn ${r.progress.remaining} HC trên ${r.jobs} Job đang tuyển`;
      const lead = `${hired}, ${open}`;
      const bits = ps.filter((p) => p.kind !== "market").slice(0, 2).map((p) => problemShort(p));
      // The per-Job action table left the report (Peter, 2026-12-09), so the headline no longer counts risk Jobs.
      if (!bits.length) return `${lead}${en ? ", no clear bottleneck " + cur : ", chưa thấy điểm nghẽn rõ " + cur}`;
      return `${lead}${en ? ", but " : ", nhưng "}${join(bits)}`;
    },
    problemShort, problemLong,
    sub: (a: Action[]) => (a.length ? `${en ? "This week" : "Tuần này cần"}: ${join(a.map((x) => actionTitle(x).toLowerCase()))}.` : en ? "No urgent action from the ATS rules. Keep the weekly rhythm." : "Không có việc khẩn theo quy tắc ATS. Tiếp tục nhịp tuần."),
    context: (r: Report) => {
      // One period, one source: hires in the period split by Job state, so "hired" and "filled" never look contradictory.
      const onOpen = r.hires.now - r.hiresClosedJobs;
      return en
        ? `${cap(cur)}: ${r.requested} HC approved, ${r.hires.now} hired (${r.hiresClosedJobs} on Jobs now closed, ${onOpen} on Jobs still hiring). Jobs still hiring: ${r.jobs} with ${r.progress.hc} HC, ${r.progress.hc - r.progress.remaining} filled (${r.progress.hired} hired, ${r.progress.waiting} waiting onboard), ${r.progress.remaining} still open.`
        : `${cap(cur)}: ${r.requested} HC được duyệt, đã tuyển ${r.hires.now} người (${r.hiresClosedJobs} ở Job đã đóng, ${onOpen} ở Job đang tuyển). Job đang tuyển: ${r.jobs} Job với ${r.progress.hc} HC, đã lấp ${r.progress.hc - r.progress.remaining} (${r.progress.hired} hired, ${r.progress.waiting} chờ onboard), còn thiếu ${r.progress.remaining} HC.`;
    },
    scr: en ? ["Situation", "Complication", "Resolution"] : ["Bối cảnh", "Vấn đề", "Giải pháp"],
    noProblem: en ? `No signal crossed the alert thresholds ${cur}.` : `Chưa có chỉ số nào vượt ngưỡng cảnh báo ${cur}.`,
    kpi: {
      remaining: en ? "HC remaining" : "HC còn phải tuyển", remainingSub: (w: number, j: number) => (en ? `${w} waiting onboard · ${j} Jobs` : `${w} chờ onboard · ${j} Job`),
      newApps: en ? `New candidates ${cur}` : `Ứng viên mới ${cur}`, hired: en ? `Hired ${cur}` : `Đã tuyển ${cur}`, requested: (n: number) => (en ? `${n} HC requested ${cur}` : `${n} HC yêu cầu ${cur}`),
      late: en ? `Waiting feedback > ${FEEDBACK_DAYS} days` : `Chờ feedback quá ${FEEDBACK_DAYS} ngày`, lateSub: (n: number) => (en ? `of ${n} active candidates` : `trên ${n} ứng viên đang xử lý`),
      tth: en ? "Avg. time to hire" : "Thời gian tuyển TB", days: (d: number) => (en ? `${d} days` : `${d} ngày`),
      vsBefore: en ? `vs ${prev}` : `so với ${prev}`, noPrev: en ? `No ATS data for ${prev}` : `Chưa có dữ liệu ATS ${prev}`, noHire: en ? `No hires ${cur}` : `Chưa có người được tuyển ${cur}`,
    },
    trendTitle: (r: Report) => {
      const p = r.newApplicants.pct, { now: a, before: b } = r.newApplicants;
      if (b < MIN_TREND && a < MIN_TREND) return en ? `${a} new candidates ${cur}, ${b} in ${prev}` : `${a} ứng viên mới ${cur}, ${b} trong ${prev}`;
      if (p == null || !r.previous.events.length) return en ? `Activity per ${per}, ${cur}` : `Hoạt động theo ${per}, ${cur}`;
      if (Math.abs(p) < 10) return en ? "New candidate flow is stable" : "Lượng ứng viên mới ổn định";
      return en ? `New candidates ${p < 0 ? "down" : "up"} ${Math.abs(p)}% vs ${prev}` : `Ứng viên mới ${p < 0 ? "giảm" : "tăng"} ${Math.abs(p)}% so với ${prev}`;
    },
    trendSub: (p: Period) => (p === "year" || p === "quarter" ? (en ? "Candidates per month · same counting as Pipeline › Weekly" : "Số ứng viên theo tháng · cùng cách đếm với Pipeline › Theo tuần") : en ? "Candidates per week · counted like Pipeline › Weekly" : "Số ứng viên theo tuần · đếm như Pipeline › Theo tuần"),
    series: en ? ["New", "Interviewed", "Offer", "Hired"] : ["Ứng viên mới", "Đã phỏng vấn", "Offer", "Hired"],
    small: en ? "Too few candidates for a reliable rate" : "Quá ít ứng viên để tính tỷ lệ",
    funnelTitle: (s: FunnelStep | null) => (s ? (s.diff != null && s.diff <= -5 ? (en ? `Bottleneck: ${step[s.key]}` : `Nút nghẽn ở bước ${step[s.key]}`) : en ? `Lowest rate: ${step[s.key]}` : `Tỷ lệ thấp nhất ở bước ${step[s.key]}`) : en ? "Stage conversion" : "Tỷ lệ chuyển bước"),
    funnelSub: en ? `Next-step count ÷ previous-step count, ${cur} vs ${prev} · % · needs at least 3 candidates` : `Số lượt bước sau ÷ bước trước, ${cur} so với ${prev} · % · cần ít nhất 3 ứng viên`,
    recent: cur[0].toUpperCase() + cur.slice(1), earlier: prev[0].toUpperCase() + prev.slice(1),
    pts: en ? "pts" : "đ",
    scarcity: (k: string) => (k === UNSET ? (en ? "Not classified" : "Chưa phân loại") : k),
    scarcityTitle: (rows: DepartmentRow[]) => {
      const jobs = rows.reduce((n, r) => n + r.jobs, 0);
      const unset = rows.find((r) => r.unit === UNSET)?.jobs ?? 0;
      const niche = rows.find((r) => r.unit === "Niche"), common = rows.find((r) => r.unit === "Common");
      if (niche?.timeToFill != null && common?.timeToFill != null) return en ? `Niche roles take ${niche.timeToFill} days to fill, Common ${common.timeToFill}` : `Vị trí Niche mất ${niche.timeToFill} ngày để tuyển, Common ${common.timeToFill} ngày`;
      if (niche?.remaining) return en ? `Niche roles still need ${niche.remaining} HC` : `Vị trí Niche còn thiếu ${niche.remaining} HC`;
      if (jobs && unset * 2 >= jobs) return en ? `${unset} of ${jobs} Jobs have no talent scarcity yet` : `${unset}/${jobs} Job chưa phân loại độ khan hiếm`;
      return en ? "Hiring by talent scarcity" : "Tuyển dụng theo độ khan hiếm";
    },
    scarcitySub: en ? `Where hiring is hard · ${cur}, Δ vs ${prev}` : `Chỗ nào khó tuyển · ${cur}, Δ so với ${prev}`,
    unitsTitle: (r: Report, label: (k: string) => string) => {
      const top = r.units[0];
      if (!top || !top.remaining) return en ? "All open HC are filled" : "Đã lấp đủ HC của các Job đang tuyển";
      return en ? `${label(top.unit)} holds ${top.remaining} of ${r.progress.remaining} remaining HC` : `${label(top.unit)} còn ${top.remaining} trên ${r.progress.remaining} HC chưa lấp`;
    },
    lgHiredU: "Hired", lgWaiting: en ? "Waiting onboard" : "Chờ onboard", lgRemaining: en ? "Remaining" : "Còn lại",
    left: (n: number, hc: number) => (en ? `${n} left / ${hc}` : `còn ${n} / ${hc}`),
    riskTitle: (n: number) => (n ? (en ? `${n} Job${n > 1 ? "s" : ""} need action this week` : `${n} Job cần xử lý tuần này`) : en ? "No Job at risk" : "Không có Job rủi ro"),
    riskSub: en ? `Open Jobs flagged by ATS rules: feedback > ${FEEDBACK_DAYS} days, no new candidate in ${NO_NEW_DAYS} days, offer expiring, no interview booked` : `Job đang tuyển bị đánh dấu theo quy tắc ATS: chờ feedback quá ${FEEDBACK_DAYS} ngày, ${NO_NEW_DAYS} ngày không có ứng viên mới, offer sắp hết hạn, chưa có lịch phỏng vấn`,
    head: en ? ["Job", "Department", "HC left", "Days open", "Waiting feedback", "Why", "Next step", "Owner"] : ["Job", "Phòng ban", "HC còn", "Ngày đang tuyển", "Chờ feedback", "Vì sao rủi ro", "Việc tiếp theo", "Phụ trách"],
    fb: (n: number, d: number) => (n ? (en ? `${n}, ${d} days` : `${n} người, ${d} ngày`) : "0"),
    why: (k: RiskKind) => ({ feedback: en ? "Feedback overdue" : "Feedback chậm", noNew: en ? `No new candidate in ${NO_NEW_DAYS} days` : `${NO_NEW_DAYS} ngày không có ứng viên mới`, offerExpiring: en ? "Offer expires soon" : "Offer sắp hết hạn", noInterview: en ? "No interview booked next week" : "Chưa có lịch phỏng vấn tuần tới" })[k],
    next: (k: RiskKind) => ({ feedback: en ? "Close feedback" : "Chốt feedback", noNew: en ? "Add sourcing" : "Thêm nguồn", offerExpiring: en ? "Remind candidate" : "Nhắc ứng viên", noInterview: en ? "Book interview" : "Đặt lịch phỏng vấn" })[k],
    owner: (k: RiskKind, j: Job) => (k === "feedback" ? j.hiring_manager_name || "Hiring Manager" : j.hrl_ta_partner || "HRL-TA"),
    actionTitle, actionBody, actionOwner: (a: Action) => (a.kind === "feedback" ? `Hiring Manager · ${en ? "within 48 hours" : "trong 48 giờ"}` : `HRL-TA · ${en ? "this week" : "trong tuần"}`),
    appendix: en ? "Appendix: open Jobs in detail" : "Phụ lục: chi tiết Job đang tuyển",
    appHead: en ? ["Job", "Department", "Status", "HC", "Hired", "Waiting onboard", "Remaining", "Active candidates", "Days open"] : ["Job", "Phòng ban", "Trạng thái", "HC", "Hired", "Chờ onboard", "Còn lại", "Đang xử lý", "Ngày đang tuyển"],
    status: (s: string) => (s === "OPEN" ? (en ? "Open" : "Đang tuyển") : s === "ON_HOLD" ? (en ? "On hold" : "Tạm dừng") : s),
    csv: en ? "Export CSV" : "Xuất CSV",
    legend: en ? "Fixed colours: light blue = new, Bosch blue = interviewed or current period, turquoise = offer or waiting onboard, green = hired, grey = comparison or remaining, red = worse or pay-related." : "Màu cố định trên cả trang: xanh nhạt = ứng viên mới, xanh Bosch = phỏng vấn hoặc kỳ hiện tại, xanh ngọc = offer hoặc chờ onboard, xanh lá = hired, xám = kỳ so sánh hoặc còn lại, đỏ = xấu đi hoặc lý do lương.",
  };
  function problemShort(p: Problem): string {
    if (p.kind === "newDrop") return en ? `new candidates fell ${p.pct}%` : `ứng viên mới giảm ${p.pct}%`;
    if (p.kind === "feedback") return en ? `${p.count} candidate${p.count > 1 ? "s" : ""} wait feedback over ${FEEDBACK_DAYS} days` : `${p.count} người chờ feedback quá ${FEEDBACK_DAYS} ngày`;
    if (p.kind === "funnel") return en ? `${step[p.step]} fell to ${p.now}%` : `tỷ lệ ${step[p.step]} giảm còn ${p.now}%`;
    return en ? `${p.count}/${p.total} stopped over pay or another offer` : `${p.count}/${p.total} ứng viên dừng vì lương hoặc offer khác`;
  }
  function problemLong(p: Problem, r: Report): string {
    if (p.kind === "newDrop") return en ? `New candidates fell from ${r.newApplicants.before} (${prev}) to ${r.newApplicants.now} (${cur}).` : `Ứng viên mới giảm từ ${r.newApplicants.before} (${prev}) xuống ${r.newApplicants.now} (${cur}).`;
    if (p.kind === "funnel") return en ? `${step[p.step]} fell from ${p.before}% to ${p.now}%.` : `Tỷ lệ ${step[p.step]} giảm từ ${p.before}% xuống ${p.now}%.`;
    return problemShort(p).replace(/^./, (c) => c.toUpperCase()) + ".";
  }
  function actionTitle(a: Action): string {
    return ({ feedback: en ? "Close interview feedback within 48 hours" : "Chốt feedback phỏng vấn trong 48 giờ", offerExpiring: en ? "Remind candidates with offers about to expire" : "Nhắc ứng viên có offer sắp hết hạn", noInterview: en ? "Book next interviews" : "Đặt lịch phỏng vấn tiếp theo", noNew: en ? "Add sourcing for Jobs without new candidates" : "Thêm nguồn cho Job thiếu ứng viên mới" })[a.kind];
  }
  function actionBody(a: Action): string {
    const names = a.jobs.slice(0, 2).map((j) => j.title).join(", ") + (a.jobs.length > 2 ? ` +${a.jobs.length - 2}` : "");
    return a.kind === "feedback" ? `${en ? `${a.count} candidates` : `${a.count} ứng viên`} · ${names}` : names;
  }
}

export async function loadAll(jobs: Job[], from: Date, to: Date, alive: () => boolean): Promise<JobData[]> {
  const out: JobData[] = [];
  let i = 0;
  const worker = async () => {
    while (i < jobs.length && alive()) {
      const job = jobs[i++];
      const [states, ...parts] = await Promise.all([listApplicationStates(job.id), ...chunks(from, to).map(([a, b]) => listJobActivity(job.id, a, b))]);
      out.push({ job, states, events: (parts as ActivityEvent[][]).flat() });
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
  return out;
}

export default function RecruitmentReport({ jobs, onRefresh, admin = false }: { jobs: Job[]; onRefresh?: () => Promise<unknown> | void; admin?: boolean }) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const [period, setPeriod] = useState<Period>("year");
  const t = copy(en, period);
  const [unit, setUnit] = useState("ALL");
  const [data, setData] = useState<JobData[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const ticket = useRef(0);
  /** One load covers every period: the year view's range (this and last year) contains the others. */
  const loadRange = useMemo(() => periodRange("year", now), [now]);
  const range = useMemo(() => periodRange(period, now), [period, now]);
  const scope = useMemo(() => jobsInScope(jobs, loadRange.from, loadRange.to), [jobs, loadRange]);
  const load = useCallback(async () => {
    const mine = ++ticket.current;
    setBusy(true); setError("");
    try {
      const from = new Date(Math.min(loadRange.from.getTime(), periodRange("week", now).from.getTime()));
      const result = await loadAll(scope, from, loadRange.to, () => mine === ticket.current);
      if (mine === ticket.current) setData(result);
    } catch (cause) {
      if (mine === ticket.current) setError(outcomeError(cause, en));
    } finally {
      if (mine === ticket.current) setBusy(false);
    }
  }, [scope, loadRange, now, en]);
  useEffect(() => { void load(); return () => { ticket.current++; }; }, [load]);

  /** Every department with a Job in this report, closed Jobs too (Peter, 2026-12-09). */
  const units = useMemo(() => [...new Set(scope.map(unitOf))].sort(), [scope]);
  const label = (k: string) => (k === UNSET ? t.unset : k);
  const report = useMemo(() => (data ? buildReport(data.filter((d) => unit === "ALL" || unitOf(d.job) === unit), now, period) : null), [data, unit, now, period]);
  /** Head view: every department, this period vs the same days of the previous one (Peter, 2026-12-09). */
  const departments = useMemo(() => (data ? departmentCompare(data.filter((d) => unit === "ALL" || unitOf(d.job) === unit), now, period) : []), [data, unit, now, period]);
  const departmentsTotal = useMemo(() => (data ? departmentTotal(data.filter((d) => unit === "ALL" || unitOf(d.job) === unit), now, period) : null), [data, unit, now, period]);
  const scarcity = useMemo(() => (data ? scarcityCompare(data.filter((d) => unit === "ALL" || unitOf(d.job) === unit), now, period) : []), [data, unit, now, period]);
  const sources = useMemo(() => (data ? topSources(sourceCompare(data.filter((d) => unit === "ALL" || unitOf(d.job) === unit), now, period)) : []), [data, unit, now, period]);
  const ps = useMemo(() => (report ? problems(report) : []), [report]);
  const hasPrev = !!report?.previous.events.length;
  const acts = useMemo(() => (report ? actions(report) : []), [report]);

  const exportCsv = () => {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([reportCsv(report, en)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `recruitment-report-${now.toISOString().slice(0, 10)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return <section className={styles.root} aria-label={t.title} data-print-root="">
    <header className={styles.top}>
      <div className={styles.crumb}>{t.crumb}</div>
      <div className={styles.bar}>
        <div className={styles.tabs} role="tablist" aria-label={t.title}>
          {PERIODS.map((p) => <button key={p} type="button" role="tab" aria-selected={p === period} className={p === period ? styles.tabOn : undefined} onClick={() => setPeriod(p)}>{t.periodTab(p)}</button>)}
        </div>
        <span className={styles.chip}><b>{t.periodName(range)}</b></span>
        <span className={styles.chip}>{t.compare(range)}</span>
        <label className={styles.select}><span>{t.unit}</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="ALL">{t.all}</option>
            {units.map((u) => <option key={u} value={u}>{label(u)}</option>)}
          </select>
        </label>
        {admin && <button type="button" className={styles.action} data-no-print="" onClick={() => window.print()}>
          <Printer size={14} aria-hidden="true"/>{en ? "Export PDF" : "Xuất PDF"}
        </button>}
        <button type="button" className={styles.action} disabled={busy} data-no-print="" onClick={async () => { setNow(new Date()); await onRefresh?.(); }}>
          <RefreshCw size={14} aria-hidden="true"/>{t.refresh}
        </button>
      </div>
    </header>

    {error && <p role="alert" className={styles.error}>{error}</p>}
    {!report && !error && <p className={styles.muted}>{t.loading}</p>}
    {report && !report.jobs && !report.current.events.length && <p className={styles.muted}>{t.empty}</p>}

    {report && <>
      <div className={styles.hero}>
        <h1>{t.headline(report, ps)}</h1>
        <p className={styles.sub}>{t.sub(acts)}</p>
      </div>
      <div className={styles.scr}>
        <div className={styles.scrS}><b><Info size={15} aria-hidden="true"/>{t.scr[0]}</b><p>{t.context(report)}</p></div>
        <div className={styles.scrC}><b><AlertTriangle size={15} aria-hidden="true"/>{t.scr[1]}</b>{ps.length ? <ul>{ps.map((p) => <li key={p.kind}>{t.problemLong(p, report)}</li>)}</ul> : <p>{t.noProblem}</p>}</div>
        <div className={styles.scrR}><b><CheckCircle2 size={15} aria-hidden="true"/>{t.scr[2]}</b>{acts.length ? <ul>{acts.map((a) => <li key={a.kind}>{t.actionTitle(a)}</li>)}</ul> : <p>{t.sub([])}</p>}</div>
      </div>

      <div className={styles.kpis}>
        <Kpi label={t.kpi.hired} value={String(report.hires.now)} sub={hasPrev ? `${signed(report.hires.diff)} ${t.kpi.vsBefore}` : t.kpi.noPrev} tone={hasPrev ? tone(report.hires.diff, true) : undefined} note={report.requested ? t.kpi.requested(report.requested) : undefined}/>
        <Kpi label={t.kpi.remaining} value={String(report.progress.remaining)} sub={t.kpi.remainingSub(report.progress.waiting, report.jobs)}/>
        <Kpi label={t.kpi.newApps} value={String(report.newApplicants.now)} sub={hasPrev ? `${signed(report.newApplicants.diff)} ${t.kpi.vsBefore}` : t.kpi.noPrev} tone={hasPrev ? tone(report.newApplicants.diff, true) : undefined}/>
        <Kpi label={t.kpi.late} value={String(report.lateFeedback)} sub={t.kpi.lateSub(report.activeCandidates)} tone={report.lateFeedback ? "bad" : undefined}/>
        <Kpi label={t.kpi.tth} value={report.timeToHire.now == null ? dash : t.kpi.days(report.timeToHire.now)}
          sub={report.timeToHire.now == null ? t.kpi.noHire : report.timeToHire.before == null ? t.kpi.vsBefore + ": " + dash : `${signed(report.timeToHire.now - report.timeToHire.before)} ${en ? "days" : "ngày"} ${t.kpi.vsBefore}`}
          tone={report.timeToHire.now != null && report.timeToHire.before != null ? tone(report.timeToHire.now - report.timeToHire.before, false) : undefined}/>
      </div>

      <Panel title={t.unitsTitle(report, label)}
        sub={`${en ? "By department: this period vs the same days before" : "Theo Department: kỳ này so với cùng kỳ trước"} · ${t.periodName(range)} · ${t.compare(range)}`}>
        {departments.length ? <div className={styles.scroll}><table className={`${styles.table} ${styles.ibcs}`}>
          <thead>
            <tr className={styles.group}>
              <th rowSpan={2}>Department</th>
              <th colSpan={3} className={styles.groupCell}>Hired</th>
              <th colSpan={2} className={styles.groupCell}>{en ? "New candidates" : "Ứng viên mới"}</th>
              <th colSpan={2} className={styles.groupCell}>{en ? "Plan" : "Kế hoạch"}</th>
              <th colSpan={2} className={styles.groupCell}>Offer</th>
              <th colSpan={3} className={styles.groupCell}>{en ? "Open demand" : "Nhu cầu còn lại"}</th>
            </tr>
            <tr>
              <th className={styles.numCell}>{en ? "This period" : "Kỳ này"}</th>
              <th className={styles.numCell}>{en ? "Prev." : "Kỳ trước"}</th>
              <th className={styles.numCell}>Δ</th>
              <th className={styles.numCell}>{en ? "This period" : "Kỳ này"}</th>
              <th className={styles.numCell}>Δ</th>
              <th className={styles.numCell}>{en ? "HC approved" : "HC duyệt"}</th>
              <th className={styles.numCell}>{en ? "Achieved" : "Hoàn thành"}</th>
              <th className={styles.numCell}>{en ? "Sent" : "Đã gửi"}</th>
              <th className={styles.numCell}>{en ? "Accepted" : "Nhận offer"}</th>
              <th className={styles.numCell}>{en ? "HC open" : "HC còn thiếu"}</th>
              <th className={styles.numCell}>{en ? "Time to fill" : "Time to fill"}</th>
              <th className={styles.numCell}>{en ? "Aging" : "Aging TB"}</th>
            </tr>
          </thead>
          <tbody>{[...departments, ...(departments.length > 1 && departmentsTotal ? [departmentsTotal] : [])].map((u) => {
            const total = u.unit === "__total__";
            const maxHired = Math.max(1, ...departments.map((x) => x.hires.now));
            const pct = (v: number | null) => (v == null ? dash : `${v}%`);
            const days = (v: number | null) => (v == null ? dash : en ? `${v} d` : `${v} ngày`);
            const diff = (d: { diff: number }) => !hasPrev ? <span className={styles.muted}>{dash}</span>
              : <span className={d.diff > 0 ? styles.good : d.diff < 0 ? styles.bad : styles.muted}>{signed(d.diff)}</span>;
            return <tr key={u.unit} className={total ? styles.totalRow : undefined}>
              <td><b>{total ? (en ? "Total" : "Tổng") : label(u.unit)}</b></td>
              <td className={styles.numCell}><span className={styles.cellBar}>{!total && <i style={{ width: `${Math.round((u.hires.now / maxHired) * 48)}px` }}/>}<b>{u.hires.now}</b></span></td>
              <td className={`${styles.numCell} ${styles.py}`}>{hasPrev ? u.hires.before : dash}</td>
              <td className={styles.numCell}>{diff(u.hires)}</td>
              <td className={styles.numCell}>{u.newApplicants.now}</td>
              <td className={styles.numCell}>{diff(u.newApplicants)}</td>
              <td className={styles.numCell}>{u.requested || dash}</td>
              <td className={`${styles.numCell} ${u.attainment != null && u.attainment < 50 ? styles.bad : ""}`}>{pct(u.attainment)}</td>
              <td className={styles.numCell}>{u.offers.now}</td>
              <td className={`${styles.numCell} ${u.offerAccept != null && u.offerAccept < 70 ? styles.bad : ""}`} title={u.offersDecided ? `${u.offersDecided}` : undefined}>{pct(u.offerAccept)}</td>
              <td className={styles.numCell}>{u.remaining}/{u.hc}</td>
              <td className={styles.numCell}>{days(u.timeToFill)}</td>
              <td className={`${styles.numCell} ${(u.aging ?? 0) > LONG_OPEN_DAYS ? styles.bad : ""}`}>{days(u.aging)}</td>
            </tr>;
          })}</tbody>
        </table></div> : <p className={styles.muted}>{t.empty}</p>}
        <p className={styles.note}>{en
          ? `Δ = this period minus the same days of the previous period${hasPrev ? "" : " (no data for the previous period yet)"}. Achieved = hires in the period / HC approved in the period. Accepted = accepted / answered offers sent in the period. Time to fill = approval to hire. Aging = average days live Jobs have been open; red over ${LONG_OPEN_DAYS} days.`
          : `Δ = kỳ này trừ cùng số ngày của kỳ trước${hasPrev ? "" : " (kỳ trước chưa có dữ liệu)"}. Hoàn thành = hired trong kỳ / HC được duyệt trong kỳ. Nhận offer = offer được nhận / offer đã có trả lời, gửi trong kỳ. Time to fill = từ ngày duyệt Job đến ngày hired. Aging = số ngày trung bình các Job đang tuyển đã mở; đỏ khi quá ${LONG_OPEN_DAYS} ngày.`}</p>
      </Panel>

      <div className={styles.grid2}>
        <Panel title={t.trendTitle(report)} sub={t.trendSub(period)}>
          <Trend report={report} label={t.bucket}/>
          <div className={styles.legend}>{t.series.map((name, i) => <span key={name}><i className={styles[`s${i}`]}/>{name}</span>)}</div>
        </Panel>
        <Panel title={t.funnelTitle(bottleneck(report.funnel))} sub={t.funnelSub}>
          {report.funnel.map((s) => <div key={s.key} className={styles.row}>
            <span>{t.step[s.key]}</span>
            <div className={styles.track}><i className={styles.before} style={{ width: `${Math.min(100, s.before ?? 0)}%` }}/><i className={styles.now} style={{ width: `${Math.min(100, s.now ?? 0)}%` }}/></div>
            <b className={styles.num} title={s.now == null ? t.small : undefined}>{s.now == null ? dash : `${s.now}%`}</b>
            <span className={`${styles.num} ${s.diff == null ? "" : s.diff <= -3 ? styles.bad : s.diff >= 3 ? styles.good : styles.muted}`}>{s.diff == null ? dash : `${signed(s.diff)} ${t.pts}`}</span>
          </div>)}
          <div className={styles.legend}><span><i className={styles.swAc}/>{t.recent}</span><span><i className={styles.swPy}/>{t.earlier}</span></div>
        </Panel>
      </div>

      <div className={styles.grid2}>
        <Panel title={en ? "Hiring channels" : "Kênh tuyển dụng"} sub={en ? "Top 5 sources by hires, then new candidates; the rest is Other." : "5 nguồn đứng đầu theo hired rồi ứng viên mới; còn lại gộp vào Khác."}>
          {sources.length ? <table className={`${styles.table} ${styles.ibcs}`}>
            <thead><tr>
              <th>{en ? "Source" : "Nguồn"}</th>
              <th className={styles.numCell}>{en ? "New" : "Ứng viên mới"}</th>
              <th className={styles.numCell}>Δ</th>
              <th className={styles.numCell}>{en ? "Share" : "Tỷ trọng"}</th>
              <th className={styles.numCell}>Hired</th>
              <th className={styles.numCell}>Δ</th>
            </tr></thead>
            <tbody>{sources.map((x) => <tr key={x.source}>
              <td><b>{x.source === OTHER_SOURCE ? (en ? "Other / not recorded" : "Khác / chưa ghi nguồn") : label(x.source)}</b></td>
              <td className={styles.numCell}>{x.newApplicants.now}</td>
              <td className={styles.numCell}>{hasPrev ? <span className={x.newApplicants.diff > 0 ? styles.good : x.newApplicants.diff < 0 ? styles.bad : styles.muted}>{signed(x.newApplicants.diff)}</span> : <span className={styles.muted}>{dash}</span>}</td>
              <td className={styles.numCell}><span className={styles.cellBar}><i style={{ width: `${Math.round(x.share * 0.48)}px` }}/>{x.share}%</span></td>
              <td className={styles.numCell}><b>{x.hires.now}</b></td>
              <td className={styles.numCell}>{hasPrev ? <span className={x.hires.diff > 0 ? styles.good : x.hires.diff < 0 ? styles.bad : styles.muted}>{signed(x.hires.diff)}</span> : <span className={styles.muted}>{dash}</span>}</td>
            </tr>)}</tbody>
          </table> : <p className={styles.muted}>{t.empty}</p>}
          <p className={styles.note}>{en ? "Source = the source recorded on the application." : "Nguồn = nguồn ghi trên hồ sơ ứng tuyển."}</p>
        </Panel>
        <Panel title={t.scarcityTitle(scarcity)} sub={t.scarcitySub}>
          {scarcity.length ? <table className={`${styles.table} ${styles.ibcs}`}>
            <thead><tr>
              <th>{en ? "Talent scarcity" : "Độ khan hiếm"}</th>
              <th className={styles.numCell}>Job</th>
              <th className={styles.numCell}>HC</th>
              <th className={styles.numCell}>{en ? "Remaining" : "Còn thiếu"}</th>
              <th className={styles.numCell}>Hired</th>
              <th className={styles.numCell}>Δ</th>
              <th className={styles.numCell}>Time to fill</th>
              <th className={styles.numCell}>Aging</th>
            </tr></thead>
            <tbody>{scarcity.map((x) => <tr key={x.unit}>
              <td><b className={x.unit === UNSET ? styles.muted : undefined}>{t.scarcity(x.unit)}</b></td>
              <td className={styles.numCell}>{x.jobs}</td>
              <td className={styles.numCell}>{x.hc}</td>
              <td className={`${styles.numCell} ${x.remaining ? styles.bad : ""}`}>{x.remaining}</td>
              <td className={styles.numCell}><b>{x.hires.now}</b></td>
              <td className={styles.numCell}>{hasPrev ? <span className={x.hires.diff > 0 ? styles.good : x.hires.diff < 0 ? styles.bad : styles.muted}>{signed(x.hires.diff)}</span> : <span className={styles.muted}>{dash}</span>}</td>
              <td className={styles.numCell}>{x.timeToFill == null ? dash : en ? `${x.timeToFill} d` : `${x.timeToFill} ngày`}</td>
              <td className={`${styles.numCell} ${(x.aging ?? 0) > LONG_OPEN_DAYS ? styles.bad : ""}`}>{x.aging == null ? dash : en ? `${x.aging} d` : `${x.aging} ngày`}</td>
            </tr>)}</tbody>
          </table> : <p className={styles.muted}>{t.empty}</p>}
          <p className={styles.note}>{en ? "Talent scarcity as set on the Job (Common / Niche). Same counting as the department table." : "Độ khan hiếm lấy từ Job (Common / Niche). Cách đếm giống bảng Department."}</p>
        </Panel>
      </div>

      {/* "Job cần xử lý tuần này" removed from the report (Peter, 2026-12-09): per-Job follow-up lives on Admin Home. */}
      <details className={styles.appendix}>
        <summary>{t.appendix}</summary>
        <div className={styles.appBar}><button type="button" className={styles.action} onClick={exportCsv}><Download size={14} aria-hidden="true"/>{t.csv}</button></div>
        <div className={styles.scroll}><table className={styles.table}>
          <thead><tr>{t.appHead.map((h, i) => <th key={h} className={i >= 3 ? styles.numCell : undefined}>{h}</th>)}</tr></thead>
          <tbody>{report.rows.map((r) => <tr key={r.job.id}>
            <td>{r.job.title}</td><td>{label(unitOf(r.job))}</td><td>{t.status(r.job.status)}</td>
            <td className={styles.numCell}>{r.hc}</td><td className={styles.numCell}>{r.hired}</td><td className={styles.numCell}>{r.waiting}</td>
            <td className={styles.numCell}>{r.remaining}</td><td className={styles.numCell}>{r.active}</td><td className={styles.numCell}>{r.openDays ?? dash}</td>
          </tr>)}</tbody>
        </table></div>
      </details>
      <p className={styles.note}>{t.legend}</p>
    </>}
  </section>;
}

function tone(diff: number, higherIsBetter: boolean): "good" | "bad" | undefined {
  if (!diff) return undefined;
  return (diff > 0) === higherIsBetter ? "good" : "bad";
}

function Kpi({ label, value, sub, tone: kind, note }: { label: string; value: string; sub: string; tone?: "good" | "bad"; note?: string }) {
  return <div className={styles.kpi}><span>{label}</span><strong>{value}</strong><small className={kind ? styles[`pill${kind === "good" ? "Good" : "Bad"}`] : undefined}>{sub}</small>{note && <em>{note}</em>}</div>;
}

function Panel({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return <section className={styles.panel} aria-label={title}><h2>{title}</h2><p className={styles.panelSub}>{sub}</p>{children}</section>;
}

function Trend({ report, label }: { report: Report; label: (b: { start: Date; kind: "month" | "week" }) => string }) {
  const keys = ["newApplicants", "interviewed", "offers", "hired"] as const;
  const max = Math.max(1, ...report.buckets.flatMap((w) => keys.map((k) => w[k])));
  return <div className={styles.cols} style={{ gridTemplateColumns: `repeat(${report.buckets.length},minmax(0,1fr))` }} role="img" aria-label="Activity per period">
    {report.buckets.map((w) => <div key={w.bucket.start.getTime()} className={styles.col}>
      <div className={styles.colBars}>
        {keys.map((k, i) => <div key={k} className={styles.colBar}>
          {w[k] > 0 && <span>{w[k]}</span>}
          <i className={styles[`s${i}`]} style={{ height: `${(w[k] / max) * 100}%` }}/>
        </div>)}
      </div>
      <small>{label(w.bucket)}</small>
    </div>)}
  </div>;
}
