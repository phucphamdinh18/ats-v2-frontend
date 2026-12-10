"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link2, Printer, RefreshCw, Sparkles } from "lucide-react";
import type { Job } from "@/lib/policy";
import { outcomeError } from "@/lib/application-outcomes";
import { jobsInScope, periodRange, unitOf, UNSET, type JobData, type PeriodRange } from "@/lib/recruitment-report";
import {
  buildDashboard, DASH_PERIODS, filterJobs, linked, reasonTag, sectionOf, STUCK_DAYS, stopName, weakestStep,
  type Dashboard, type DashPeriod, type Stage, type StuckJob,
} from "@/lib/hiring-dashboard";
import RecruitmentReport, { loadAll } from "./recruitment-report";
import { useLanguage } from "./language";
import styles from "./hiring-dashboard.module.css";

const dash = "—";
const VN = 7 * 3600_000;
const ymd = (d: Date) => { const l = new Date(d.getTime() + VN); return { y: l.getUTCFullYear(), m: l.getUTCMonth() + 1, d: l.getUTCDate() }; };
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "±0");
const fmt = (n: number) => n.toLocaleString("vi-VN");

type Focus = { id: string; tags: string[]; text: string };

export default function HiringDashboard({ jobs, onRefresh, admin = false, onOpenJob }: {
  jobs: Job[]; onRefresh?: () => Promise<unknown> | void; admin?: boolean; onOpenJob?: (job: Job) => void;
}) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const tr = (vi: string, e: string) => (en ? e : vi);
  const [view, setView] = useState<"dash" | "detail">("dash");
  const [period, setPeriod] = useState<DashPeriod>("quarter");
  const [unit, setUnit] = useState("ALL");
  const [section, setSection] = useState("ALL");
  const [data, setData] = useState<JobData[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [hover, setHover] = useState<Focus | null>(null);
  const [pinned, setPinned] = useState<Focus | null>(null);
  const ticket = useRef(0);
  const loadRange = useMemo(() => periodRange("year", now), [now]);
  const scope = useMemo(() => jobsInScope(jobs, loadRange.from, loadRange.to), [jobs, loadRange]);
  const load = useCallback(async () => {
    const mine = ++ticket.current;
    setBusy(true); setError("");
    try {
      const result = await loadAll(scope, loadRange.from, loadRange.to, () => mine === ticket.current);
      if (mine === ticket.current) setData(result);
    } catch (cause) {
      if (mine === ticket.current) setError(outcomeError(cause, en));
    } finally {
      if (mine === ticket.current) setBusy(false);
    }
  }, [scope, loadRange, en]);
  useEffect(() => { if (view === "dash") void load(); return () => { ticket.current++; }; }, [load, view]);

  const units = useMemo(() => [...new Set(scope.map(unitOf))].sort(), [scope]);
  const sections = useMemo(() => [...new Set(scope.filter((j) => unit === "ALL" || unitOf(j) === unit).map(sectionOf))].sort(), [scope, unit]);
  const label = (k: string) => (k === UNSET ? tr("Chưa có", "Not set") : k);
  const d = useMemo(() => (data ? buildDashboard(filterJobs(data, unit, section), now, period) : null), [data, unit, section, now, period]);

  const focus = pinned ?? hover;
  /** Class for a linked block: lit when it shares a tag with the hovered/pinned block, dimmed otherwise. */
  const lk = (id: string, tags: string[]) => (!focus ? "" : focus.id === id || linked(tags, focus.tags) ? styles.lit : styles.dim);
  const bind = (id: string, tags: string[], text: string) => ({
    onMouseEnter: () => setHover({ id, tags, text }),
    onMouseLeave: () => setHover(null),
    onFocus: () => setHover({ id, tags, text }),
    onBlur: () => setHover(null),
    onClick: () => setPinned((p) => (p?.id === id ? null : { id, tags, text })),
    className: lk(id, tags),
    "aria-pressed": pinned?.id === id,
  });

  const panelBind = (id: string, tags: string[], text: string) => { const { ["aria-pressed"]: _p, ...rest } = bind(id, tags, text); void _p; return rest; };
  const periodTab = (p: DashPeriod) => ({ month: tr("Tháng", "Month"), quarter: tr("Quý", "Quarter"), year: tr("Năm", "Year") })[p];
  const periodName = (r: PeriodRange) => {
    const s = ymd(r.start);
    if (r.period === "year") return `${tr("Năm", "Year")} ${s.y}`;
    if (r.period === "quarter") return `Q${Math.floor((s.m - 1) / 3) + 1}/${s.y}`;
    return `${tr("Tháng", "Month")} ${s.m}/${s.y}`;
  };
  const prevName = (r: PeriodRange) => {
    const s = ymd(r.prevStart);
    if (r.period === "year") return String(s.y);
    if (r.period === "quarter") return `Q${Math.floor((s.m - 1) / 3) + 1}/${s.y}`;
    return `${tr("T", "M")}${s.m}/${s.y}`;
  };
  const stageName: Record<Stage, string> = en
    ? { new: "Applied", screen: "Screened", interview: "Interviewed", offer: "Offer", hire: "Hired" }
    : { new: "Ứng tuyển", screen: "Sơ loại đạt", interview: "Phỏng vấn", offer: "Offer", hire: "Hired" };
  const kindName = (s: StuckJob) => ({
    feedback: tr(`Phỏng vấn · chờ feedback`, "Interview · awaiting feedback"),
    noInterview: tr("Phỏng vấn · chưa có lịch", "Interview · not booked"),
    offerApproval: tr("Offer · chờ duyệt / gửi", "Offer · approval or sending"),
    offerReply: tr("Offer · chờ ứng viên trả lời", "Offer · awaiting reply"),
    screening: tr("Sơ loại", "Screening"),
    sourcing: tr("Thiếu ứng viên", "Not enough candidates"),
  })[s.kind];
  const nextStep = (s: StuckJob) => ({
    feedback: tr(`HM chốt feedback ${s.count} ứng viên`, `HM to close feedback on ${s.count}`),
    noInterview: tr(`Đặt lịch PV cho ${s.count} ứng viên`, `Book interviews for ${s.count}`),
    offerApproval: tr("Người duyệt xử lý offer", "Approver to decide the offer"),
    offerReply: tr("Nhắc ứng viên trả lời offer", "Remind candidate to reply"),
    screening: tr(`Sơ loại ${s.count} hồ sơ`, `Screen ${s.count} applications`),
    sourcing: tr("Thêm nguồn / xem lại JD", "Add sourcing / review JD"),
  })[s.kind];

  return <section className={styles.root} aria-label={tr("Dashboard tuyển dụng", "Hiring dashboard")} data-print-root="">
    <header className={styles.top}>
      <div>
        <div className={styles.crumb}>{tr("Dành cho CEO · Section Head · HRM · các Job bạn được xem", "For CEO · Section Head · HRM · Jobs you can see")}</div>
        <h1 className={styles.title}>{tr("Dashboard tuyển dụng", "Hiring dashboard")}</h1>
      </div>
      <div className={styles.views} role="tablist" aria-label={tr("Chế độ xem", "View")}>
        <button type="button" role="tab" aria-selected={view === "dash"} className={view === "dash" ? styles.viewOn : undefined} onClick={() => setView("dash")}>{tr("Tổng quan", "Overview")}</button>
        <button type="button" role="tab" aria-selected={view === "detail"} className={view === "detail" ? styles.viewOn : undefined} onClick={() => setView("detail")}>{tr("Chi tiết theo Department", "Details by department")}</button>
      </div>
    </header>

    {view === "detail" ? <RecruitmentReport jobs={jobs} onRefresh={onRefresh} admin={admin}/> : <>
      <div className={styles.bar}>
        <div className={styles.tabs} role="tablist" aria-label={tr("Kỳ", "Period")}>
          {DASH_PERIODS.map((p) => <button key={p} type="button" role="tab" aria-selected={p === period} className={p === period ? styles.tabOn : undefined} onClick={() => setPeriod(p)}>{periodTab(p)}</button>)}
        </div>
        {d && <span className={styles.chip}><b>{periodName(d.range)}</b> · {tr("so với cùng số ngày", "vs the same days of")} {prevName(d.range)}</span>}
        <label className={styles.select}><span>Department</span>
          <select value={unit} onChange={(e) => { setUnit(e.target.value); setSection("ALL"); }}>
            <option value="ALL">{tr("Tất cả", "All")}</option>
            {units.map((u) => <option key={u} value={u}>{label(u)}</option>)}
          </select>
        </label>
        <label className={styles.select}><span>Section</span>
          <select value={section} onChange={(e) => setSection(e.target.value)}>
            <option value="ALL">{tr("Tất cả", "All")}</option>
            {sections.map((u) => <option key={u} value={u}>{label(u)}</option>)}
          </select>
        </label>
        <span className={styles.grow}/>
        {admin && <button type="button" className={styles.action} data-no-print="" onClick={() => window.print()}><Printer size={14} aria-hidden="true"/>{tr("Xuất PDF", "Export PDF")}</button>}
        <button type="button" className={styles.action} disabled={busy} data-no-print="" onClick={async () => { setNow(new Date()); await onRefresh?.(); }}>
          <RefreshCw size={14} aria-hidden="true"/>{tr("Cập nhật số liệu", "Refresh")}
        </button>
      </div>

      {error && <p role="alert" className={styles.error}>{error}</p>}
      {!d && !error && <p className={styles.muted}>{tr("Đang tải hoạt động từ ATS…", "Loading ATS activity…")}</p>}
      {d && body(d)}
    </>}
  </section>;

  function body(d: Dashboard) {
    const prev = prevName(d.range);
    const fillDiff = d.fill.now.pct != null && d.fill.before.pct != null ? d.fill.now.pct - d.fill.before.pct : null;
    const ttfDiff = d.timeToFill.now != null && d.timeToFill.before != null ? d.timeToFill.now - d.timeToFill.before : null;
    const oaDiff = d.offerAccept.now.pct != null && d.offerAccept.before.pct != null ? d.offerAccept.now.pct - d.offerAccept.before.pct : null;
    const newDiff = d.pipeline.newNow - d.pipeline.newBefore;
    const weak = weakestStep(d.funnel);
    const stuckLong = d.stuck.filter((s) => s.idleDays >= STUCK_DAYS);
    const topStop = d.stops[0];
    const stopTotal = d.stops.reduce((n, s) => n + s.count, 0);
    const offerTags = ["offer", "hire", ...["SALARY_MISMATCH", "COMPENSATION", "ACCEPTED_OTHER_OFFER", "OFFER_DECLINED"].map(reasonTag)];

    /* ---- Summary (rule-based from the numbers; AI wording comes later) ---- */
    const conclusion = (() => {
      const lead = d.fill.now.den
        ? tr(`${periodName(d.range)}: đã lấp ${d.fill.now.num}/${d.fill.now.den} HC (${d.fill.now.pct}%${fillDiff != null && d.hasPrev ? `, ${signed(fillDiff)} điểm so với ${prev}` : ""})`,
          `${periodName(d.range)}: ${d.fill.now.num} of ${d.fill.now.den} HC filled (${d.fill.now.pct}%${fillDiff != null && d.hasPrev ? `, ${signed(fillDiff)} pts vs ${prev}` : ""})`)
        : tr(`${periodName(d.range)}: chưa có Job đang tuyển`, `${periodName(d.range)}: no live Jobs`);
      if (stuckLong.length) {
        const kinds = [...new Set(stuckLong.map((s) => stageName[s.stage]))].join(", ");
        return tr(`${lead}, nhưng ${stuckLong.length} Job đứng yên từ ${STUCK_DAYS} ngày trở lên (${kinds}).`, `${lead}, but ${stuckLong.length} Job${stuckLong.length > 1 ? "s have" : " has"} not moved for ${STUCK_DAYS}+ days (${kinds}).`);
      }
      return tr(`${lead}, không có Job đứng yên quá ${STUCK_DAYS} ngày.`, `${lead}, no Job idle for over ${STUCK_DAYS} days.`);
    })();
    const happening = tr(
      `Mở mới ${d.opened.now} HC, tuyển được ${d.report.hires.now} người${d.hasPrev ? ` (${prev}: ${d.opened.before} HC mở, ${d.report.hires.before} người)` : ""}. Còn thiếu ${d.backlog} HC trên ${d.pipeline.jobs} Job đang tuyển.`,
      `${d.opened.now} HC opened, ${d.report.hires.now} hired${d.hasPrev ? ` (${prev}: ${d.opened.before} opened, ${d.report.hires.before} hired)` : ""}. ${d.backlog} HC still open on ${d.pipeline.jobs} live Jobs.`);
    const why = [
      weak ? tr(`Tỷ lệ thấp nhất ở bước → ${stageName[weak.key]}: ${weak.conv}%${weak.convBefore != null ? ` (${prev}: ${weak.convBefore}%)` : ""}.`, `Lowest step → ${stageName[weak.key]}: ${weak.conv}%${weak.convBefore != null ? ` (${prev}: ${weak.convBefore}%)` : ""}.`) : "",
      topStop && stopTotal >= 3 ? tr(`${topStop.share}% hồ sơ dừng vì "${stopName(topStop.key, en)}".`, `${topStop.share}% of stops: "${stopName(topStop.key, en)}".`) : "",
    ].filter(Boolean).join(" ") || tr("Chưa đủ dữ liệu để chỉ ra nguyên nhân.", "Not enough data to point to a cause yet.");
    const todo = d.stuck.slice(0, 2).map((s) => `${s.job.title}: ${nextStep(s)}`).join("; ") || tr("Không có việc khẩn theo quy tắc ATS.", "No urgent action from the ATS rules.");

    /* ---- KPI tiles ---- */
    const kpis: { id: string; tags: string[]; label: string; value: string; sub: string; diff: string | null; good: boolean | null; now: number; before: number | null; max: number; text: string }[] = [
      { id: "k_fill", tags: ["hire", "trend"], label: "HC Fill Rate", value: d.fill.now.pct == null ? dash : `${d.fill.now.pct}%`,
        sub: tr(`${d.fill.now.num}/${d.fill.now.den} HC đã lấp · ${prev}: ${d.fill.before.pct ?? dash}${d.fill.before.pct != null ? "%" : ""}`, `${d.fill.now.num}/${d.fill.now.den} HC filled · ${prev}: ${d.fill.before.pct ?? dash}${d.fill.before.pct != null ? "%" : ""}`),
        diff: fillDiff == null || !d.hasPrev ? null : `${signed(fillDiff)} ${tr("điểm", "pts")}`, good: fillDiff == null || !fillDiff ? null : fillDiff > 0,
        now: d.fill.now.pct ?? 0, before: d.hasPrev ? d.fill.before.pct : null, max: 100,
        text: tr(`HC Fill Rate: ${d.fill.now.num}/${d.fill.now.den} HC đã lấp (hired hoặc đã nhận offer). Liên quan: bước Hired và xu hướng HC mở/tuyển.`, `HC fill rate: ${d.fill.now.num}/${d.fill.now.den} HC filled (hired or offer accepted). Linked: Hired step and the HC trend.`) },
      { id: "k_ttf", tags: ["interview", "offer"], label: "Avg Time-to-Fill", value: d.timeToFill.now == null ? dash : tr(`${d.timeToFill.now} ngày`, `${d.timeToFill.now} d`),
        sub: tr(`Từ ngày duyệt Job đến hired · ${prev}: ${d.timeToFill.before ?? dash}`, `Job approval to hire · ${prev}: ${d.timeToFill.before ?? dash}`),
        diff: ttfDiff == null ? null : `${signed(ttfDiff)} ${tr("ngày", "d")}`, good: ttfDiff == null || !ttfDiff ? null : ttfDiff < 0,
        now: d.timeToFill.now ?? 0, before: d.timeToFill.before, max: Math.max(1, d.timeToFill.now ?? 0, d.timeToFill.before ?? 0),
        text: tr("Time-to-Fill bị kéo dài chủ yếu ở Phỏng vấn và Offer: xem các Job đang kẹt ở hai bước này.", "Time to fill grows mostly at Interview and Offer: see the Jobs stuck there.") },
      { id: "k_pipe", tags: ["new", "screen", "interview"], label: "Active Pipeline", value: fmt(d.pipeline.active),
        sub: tr(`ứng viên đang xử lý · ${d.pipeline.jobs} Job đang tuyển · ${d.pipeline.newNow} ứng viên mới`, `active candidates · ${d.pipeline.jobs} live Jobs · ${d.pipeline.newNow} new`),
        diff: d.hasPrev ? `${signed(newDiff)} ${tr("ứng viên mới", "new")}` : null, good: !d.hasPrev || !newDiff ? null : newDiff > 0,
        now: d.pipeline.newNow, before: d.hasPrev ? d.pipeline.newBefore : null, max: Math.max(1, d.pipeline.newNow, d.pipeline.newBefore),
        text: tr(`${d.pipeline.active} ứng viên đang xử lý; ${d.pipeline.newNow} ứng viên mới trong kỳ (${prev}: ${d.pipeline.newBefore}).`, `${d.pipeline.active} active candidates; ${d.pipeline.newNow} new this period (${prev}: ${d.pipeline.newBefore}).`) },
      { id: "k_offer", tags: offerTags, label: "Offer Accept Rate", value: d.offerAccept.now.pct == null ? dash : `${d.offerAccept.now.pct}%`,
        sub: tr(`${d.offerAccept.now.num}/${d.offerAccept.now.den} offer được nhận · ${prev}: ${d.offerAccept.before.pct ?? dash}${d.offerAccept.before.pct != null ? "%" : ""}`, `${d.offerAccept.now.num}/${d.offerAccept.now.den} accepted · ${prev}: ${d.offerAccept.before.pct ?? dash}${d.offerAccept.before.pct != null ? "%" : ""}`),
        diff: oaDiff == null ? null : `${signed(oaDiff)} ${tr("điểm", "pts")}`, good: oaDiff == null || !oaDiff ? null : oaDiff > 0,
        now: d.offerAccept.now.pct ?? 0, before: d.offerAccept.before.pct, max: 100,
        text: tr("Offer Accept Rate: offer bị từ chối thường do lương hoặc nhận offer khác. Xem các lý do dừng ở bước Offer.", "Offer accept rate: declines are usually pay or another offer. See the Offer stop reasons.") },
    ];

    const maxFunnel = Math.max(1, ...d.funnel.flatMap((f) => [f.now, f.before]));
    const maxTrend = Math.max(1, ...d.trend.flatMap((t) => [t.opened, t.hired]));

    return <>
      <section className={styles.summary} aria-label={tr("Kết luận", "Conclusion")}>
        <div className={styles.summaryHead}>
          <span>{tr(`Kết luận ${periodName(d.range)}`, `Conclusion ${periodName(d.range)}`)}</span>
          <span className={styles.auto}><Sparkles size={12} aria-hidden="true"/>{tr("Tự động từ số liệu ATS", "Generated from ATS numbers")}</span>
        </div>
        <h2>{conclusion}</h2>
        <div className={styles.scr}>
          <div><b>{tr("Đang xảy ra gì", "What is happening")}</b><p>{happening}</p></div>
          <div><b>{tr("Vì sao", "Why")}</b><p>{why}</p></div>
          <div><b>{tr("Việc tiếp theo", "Next steps")}</b><p>{todo}</p></div>
        </div>
      </section>

      <div className={`${styles.context} ${focus ? styles.contextOn : ""}`} aria-live="polite">
        <Link2 size={16} aria-hidden="true"/>
        <span>{focus ? focus.text : tr("Rê chuột (hoặc bấm để giữ) vào một ô KPI, một bước trong phễu, một Job hoặc một lý do dừng: các số liên quan sẽ sáng lên.", "Hover (or click to pin) a KPI, a funnel step, a Job or a stop reason: related numbers light up.")}</span>
        {pinned && <button type="button" className={styles.unpin} onClick={() => setPinned(null)}>{tr("Bỏ chọn", "Clear")}</button>}
      </div>

      <div className={styles.kpis}>
        {kpis.map((k) => <button type="button" key={k.id} {...bind(k.id, k.tags, k.text)} className={`${styles.kpi} ${lk(k.id, k.tags)}`}>
          <span className={styles.kpiLabel}>{k.label}</span>
          <span className={styles.kpiValue}><strong>{k.value}</strong>{k.diff && <em className={k.good == null ? styles.muted : k.good ? styles.good : styles.bad}>{k.diff.startsWith("+") ? "▲ " : k.diff.startsWith("−") ? "▼ " : ""}{k.diff}</em>}</span>
          <small>{k.sub}</small>
          <span className={styles.mini} aria-hidden="true">
            {k.before != null && <span><i>{prev}</i><b className={styles.py} style={{ width: `${Math.min(100, (k.before / k.max) * 100)}%` }}/></span>}
            <span><i>{tr("Kỳ này", "Now")}</i><b className={styles.ac} style={{ width: `${Math.min(100, (k.now / k.max) * 100)}%` }}/></span>
          </span>
        </button>)}
      </div>

      <div className={styles.grid2}>
        <section className={styles.panel} aria-label={tr("Phễu tuyển dụng", "Hiring funnel")}>
          <h2>{weak ? tr(`Phễu tuyển dụng: rơi nhiều nhất ở bước → ${stageName[weak.key]} (${weak.conv}%)`, `Funnel: biggest drop at → ${stageName[weak.key]} (${weak.conv}%)`) : tr("Phễu tuyển dụng", "Hiring funnel")}</h2>
          <p className={styles.panelSub}>{tr(`Số ứng viên tới từng bước trong kỳ · thanh đậm = ${periodName(d.range)}, vạch xám = ${prev} · % = tỉ lệ chuyển từ bước trước (cần ≥ 3 ứng viên)`, `Candidates reaching each step · solid = ${periodName(d.range)}, grey tick = ${prev} · % = conversion from the previous step (needs ≥ 3)`)}</p>
          <div className={styles.funnel}>
            {d.funnel.map((f) => {
              const tags = [f.key, ...(f.key === "hire" ? ["trend"] : [])];
              const text = tr(`${stageName[f.key]}: ${f.now} ứng viên (${prev}: ${f.before})${f.conv != null ? `, chuyển đổi ${f.conv}%` : ""}. Các Job và lý do dừng ở bước này sáng lên.`, `${stageName[f.key]}: ${f.now} candidates (${prev}: ${f.before})${f.conv != null ? `, ${f.conv}% conversion` : ""}. Jobs and stop reasons at this step light up.`);
              const worse = f.conv != null && f.convBefore != null && f.conv - f.convBefore <= -5;
              return <button type="button" key={f.key} {...bind(`f_${f.key}`, tags, text)} className={`${styles.fRow} ${lk(`f_${f.key}`, tags)}`}>
                <span className={worse ? styles.bad : undefined}>{stageName[f.key]}</span>
                <span className={styles.fTrack}>
                  <b className={worse ? styles.fBad : styles.fNow} style={{ width: `${(f.now / maxFunnel) * 100}%` }}/>
                  {d.hasPrev && <i style={{ left: `calc(${(f.before / maxFunnel) * 100}% - 1px)` }}/>}
                </span>
                <span className={styles.fNum}><strong>{fmt(f.now)}</strong>{f.conv != null && <em className={worse ? styles.bad : undefined}> · {f.conv}%{worse ? " ▼" : ""}</em>}<small>{prev}: {fmt(f.before)}</small></span>
              </button>;
            })}
          </div>
        </section>

        <section {...panelBind("trend", ["trend", "hire"], tr(`HC mở mới và số người hired theo tháng. Còn thiếu ${d.backlog} HC.`, `HC opened and hires per month. ${d.backlog} HC still open.`))} className={`${styles.panel} ${styles.clickPanel} ${lk("trend", ["trend", "hire"])}`} aria-label={tr("HC mở và tuyển theo tháng", "HC opened and hired per month")} tabIndex={0}>
          <h2>{d.report.hires.now >= d.opened.now && d.opened.now + d.report.hires.now > 0
            ? tr(`Tuyển được ${d.report.hires.now} người, nhiều hơn hoặc bằng ${d.opened.now} HC mở mới · còn thiếu ${d.backlog} HC`, `${d.report.hires.now} hired vs ${d.opened.now} HC opened · ${d.backlog} HC still open`)
            : tr(`HC mở mới (${d.opened.now}) nhiều hơn số người tuyển được (${d.report.hires.now}) · còn thiếu ${d.backlog} HC`, `More HC opened (${d.opened.now}) than hired (${d.report.hires.now}) · ${d.backlog} HC still open`)}</h2>
          <p className={styles.panelSub}><i className={`${styles.sw} ${styles.swOpen}`}/>{tr("HC mở mới (theo ngày duyệt Job)", "HC opened (by Job approval date)")} <i className={`${styles.sw} ${styles.swHire}`}/>Hired · {tr("nền xám = kỳ đang xem", "grey band = selected period")}</p>
          <div className={styles.cols} style={{ gridTemplateColumns: `repeat(${d.trend.length},minmax(0,1fr))` }} role="img" aria-label={tr("HC mở mới và hired theo tháng", "HC opened and hired per month")}>
            {d.trend.map((t) => <div key={t.start.getTime()} className={`${styles.col} ${t.current ? styles.colCur : ""}`}>
              <div className={styles.colBars}>
                <div className={styles.colBar}>{t.opened > 0 && <span>{t.opened}</span>}<i className={styles.swOpen} style={{ height: `${(t.opened / maxTrend) * 100}%` }}/></div>
                <div className={styles.colBar}>{t.hired > 0 && <span>{t.hired}</span>}<i className={styles.swHire} style={{ height: `${(t.hired / maxTrend) * 100}%` }}/></div>
              </div>
              <small>{tr("T", "M")}{ymd(t.start).m}</small>
            </div>)}
          </div>
          <div className={styles.facts}>
            <div><span>{tr("HC mở mới", "HC opened")}</span><b>{d.opened.now}</b>{d.hasPrev && <small>{prev}: {d.opened.before}</small>}</div>
            <div><span>Hired</span><b>{d.report.hires.now}</b>{d.hasPrev && <small>{prev}: {d.report.hires.before}</small>}</div>
            <div><span>{tr("Còn thiếu (hiện tại)", "Still open (now)")}</span><b>{d.backlog}</b><small>{d.pipeline.jobs} Job</small></div>
          </div>
        </section>
      </div>

      <div className={styles.grid3}>
        <section className={`${styles.panel} ${styles.span2}`} aria-label={tr("Job kẹt lâu nhất", "Most stuck Jobs")}>
          <h2>{d.stuck.length
            ? tr(`Job kẹt lâu nhất: ${d.stuck[0].job.title} đứng yên ${d.stuck[0].idleDays} ngày`, `Most stuck: ${d.stuck[0].job.title}, idle ${d.stuck[0].idleDays} days`)
            : tr("Không có Job đang tuyển còn thiếu HC", "No live Job with open HC")}</h2>
          <p className={styles.panelSub}>{tr(`Job đang tuyển còn thiếu HC, xếp theo số ngày không có tiến triển (ứng viên mới, chuyển bước, phỏng vấn, offer) · đỏ khi từ ${STUCK_DAYS} ngày`, `Live Jobs with open HC, by days without any movement · red from ${STUCK_DAYS} days`)}</p>
          {d.stuck.length ? <div className={styles.scroll}><table className={styles.table}>
            <thead><tr>
              <th scope="col" style={{ width: "28%" }}>Job</th>
              <th scope="col" style={{ width: "17%" }}>Department · Section</th>
              <th scope="col" style={{ width: "19%" }}>{tr("Kẹt ở", "Stuck at")}</th>
              <th scope="col" className={styles.numCell} style={{ width: "10%" }}>{tr("Ngày đứng yên", "Idle days")}</th>
              <th scope="col" className={styles.numCell} style={{ width: "7%" }}>HC</th>
              <th scope="col" style={{ width: "19%" }}>{tr("Việc tiếp theo", "Next step")}</th>
            </tr></thead>
            <tbody>{d.stuck.map((s) => {
              const id = `job:${s.job.id}`;
              const text = tr(`${s.job.title}: kẹt ở ${kindName(s)} ${s.idleDays} ngày${s.topReason ? `, lý do dừng chính: ${stopName(s.topReason, en)}` : ""}.`, `${s.job.title}: stuck at ${kindName(s)} for ${s.idleDays} days${s.topReason ? `, main stop reason: ${stopName(s.topReason, en)}` : ""}.`);
              const b = bind(id, s.tags, text);
              return <tr key={s.job.id} onMouseEnter={b.onMouseEnter} onMouseLeave={b.onMouseLeave} className={lk(id, s.tags)}>
                <th scope="row"><button type="button" className={styles.jobLink} onFocus={b.onFocus} onBlur={b.onBlur} onClick={() => onOpenJob?.(s.job)}>{s.job.title}</button>
                  {(s.job.hiring_manager_name || s.job.hrl_ta_partner) && <small>{[s.job.hiring_manager_name && `HM: ${s.job.hiring_manager_name}`, s.job.hrl_ta_partner && `TA: ${s.job.hrl_ta_partner}`].filter(Boolean).join(" · ")}</small>}</th>
                <td>{[label(unitOf(s.job)), s.job.section].filter(Boolean).join(" · ")}</td>
                <td>{kindName(s)}</td>
                <td className={`${styles.numCell} ${s.idleDays >= STUCK_DAYS ? styles.bad : ""}`}><b>{s.idleDays}</b></td>
                <td className={styles.numCell}>{s.hc - s.remaining}/{s.hc}</td>
                <td>{nextStep(s)}</td>
              </tr>;
            })}</tbody>
          </table></div> : <p className={styles.muted}>{tr("Không có Job nào cần chú ý.", "No Job needs attention.")}</p>}
        </section>

        <section className={styles.panel} aria-label={tr("Lý do dừng", "Stop reasons")}>
          <h2>{topStop && stopTotal >= 3 ? tr(`"${stopName(topStop.key, en)}" là lý do dừng số 1 (${topStop.share}%)`, `"${stopName(topStop.key, en)}" is the top stop reason (${topStop.share}%)`) : tr("Lý do dừng", "Stop reasons")}</h2>
          <p className={styles.panelSub}>{tr(`${stopTotal} hồ sơ dừng trong kỳ · Δ = thay đổi tỷ trọng so với ${prev}`, `${stopTotal} stopped this period · Δ = change in share vs ${prev}`)}</p>
          {d.stops.length ? <div className={styles.stops}>{d.stops.slice(0, 6).map((s) => {
            const id = reasonTag(s.key), tags = [id, ...(s.stage ? [s.stage] : [])];
            const diff = s.before == null ? null : s.share - s.before;
            const text = tr(`${stopName(s.key, en)}: ${s.count} hồ sơ (${s.share}%)${s.stage ? `, thuộc bước ${stageName[s.stage]}` : ""}. Các Job có lý do này sáng lên.`, `${stopName(s.key, en)}: ${s.count} (${s.share}%)${s.stage ? `, at ${stageName[s.stage]}` : ""}. Jobs with this reason light up.`);
            return <button type="button" key={s.key} {...bind(id, tags, text)} className={`${styles.stop} ${lk(id, tags)}`}>
              <span className={styles.stopTop}><span>{stopName(s.key, en)}</span><span><b>{s.share}%</b> {diff != null && d.hasPrev && <em className={diff > 0 ? styles.bad : diff < 0 ? styles.good : styles.muted}>{diff > 0 ? "▲ " : diff < 0 ? "▼ " : ""}{signed(diff)}</em>}</span></span>
              <span className={styles.stopTrack}><b style={{ width: `${s.share}%` }}/></span>
            </button>;
          })}</div> : <p className={styles.muted}>{tr("Chưa có hồ sơ dừng trong kỳ.", "No stopped candidates this period.")}</p>}
        </section>
      </div>

      <p className={styles.note}>{tr(
        `Cách đọc: đậm = kỳ hiện tại, xám/viền = ${prev} (cùng số ngày đã trôi qua). ▲▼ xanh = tốt hơn, đỏ = xấu hơn. Đếm giống Pipeline › Theo tuần. HC đã lấp = hired + đã nhận offer. Time-to-Fill = ngày hired − ngày duyệt Job.`,
        `How to read: solid = current period, grey/outline = ${prev} (same elapsed days). ▲▼ green = better, red = worse. Same counting as Pipeline › Weekly. Filled HC = hired + offer accepted. Time to fill = hire date − Job approval date.`)}</p>
    </>;
  }
}
