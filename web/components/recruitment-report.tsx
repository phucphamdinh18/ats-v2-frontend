"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import type { Job } from "@/lib/policy";
import { listApplicationStates, listJobActivity, outcomeError, weekLabel, isoWeek } from "@/lib/application-outcomes";
import {
  ACTIVE_JOB, FEEDBACK_DAYS, LONG_OPEN_DAYS, NO_NEW_DAYS, UNSET, actions, bottleneck, buildReport, jobsInScope, problems, reportCsv, reportRange,
  stopLabel, unitOf, type Action, type FunnelStep, type JobData, type Problem, type Report, type RiskKind,
} from "@/lib/recruitment-report";
import { useLanguage } from "./language";
import styles from "./recruitment-report.module.css";

const dash = "—";
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "±0");

function copy(en: boolean) {
  const step: Record<FunnelStep["key"], string> = en
    ? { screen: "New → Screening", interview: "Screening → Interview", offer: "Interview → Offer", hire: "Offer → Hired" }
    : { screen: "Mới → Sơ loại", interview: "Sơ loại → Phỏng vấn", offer: "Phỏng vấn → Offer", hire: "Offer → Hired" };
  const join = (xs: string[]) => (xs.length < 2 ? xs[0] ?? "" : `${xs.slice(0, -1).join(", ")} ${en ? "and" : "và"} ${xs[xs.length - 1]}`);
  return {
    step, join,
    crumb: en ? "Recruitment · Jobs you can see" : "Tuyển dụng · các Job bạn được phân quyền",
    title: en ? "Recruitment report" : "Báo cáo tuyển dụng",
    period: (w: number, label: string) => (en ? `Week ${w} (${label})` : `Tuần ${w} (${label})`),
    compare: en ? "Compared with: previous 4 weeks" : "So với: 4 tuần trước đó",
    unit: en ? "Department" : "Phòng ban", all: en ? "All" : "Tất cả", unset: en ? "Not set" : "Chưa có",
    refresh: en ? "Refresh" : "Cập nhật số liệu", loading: en ? "Loading ATS activity…" : "Đang tải hoạt động từ ATS…",
    empty: en ? "No open or recently closed Jobs match this filter." : "Không có Job đang tuyển hoặc mới đóng khớp bộ lọc.",
    headline: (r: Report, ps: Problem[], risks: number) => {
      const lead = r.progress.hc === 0 ? (en ? "No open Jobs right now" : "Hiện không có Job đang tuyển")
        : en ? `${r.progress.hc - r.progress.remaining}/${r.progress.hc} HC filled on ${r.jobs} open Jobs` : `Đã lấp ${r.progress.hc - r.progress.remaining}/${r.progress.hc} HC trên ${r.jobs} Job đang tuyển`;
      const bits = ps.filter((p) => p.kind !== "market").slice(0, 2).map((p) => problemShort(p));
      const tail = risks ? (en ? `, so ${risks} Job${risks > 1 ? "s" : ""} need action this week` : `, nên ${risks} Job cần xử lý tuần này`) : "";
      if (!bits.length) return `${lead}${en ? ", no clear bottleneck in the last 4 weeks" : ", chưa thấy điểm nghẽn rõ trong 4 tuần gần đây"}${tail}`;
      return `${lead}${en ? ", but " : ", nhưng "}${join(bits)}${tail}`;
    },
    problemShort, problemLong,
    sub: (a: Action[]) => (a.length ? `${en ? "This week" : "Tuần này cần"}: ${join(a.map((x) => actionTitle(x).toLowerCase()))}.` : en ? "No urgent action from the ATS rules. Keep the weekly rhythm." : "Không có việc khẩn theo quy tắc ATS. Tiếp tục nhịp tuần."),
    context: (r: Report) => en
      ? `${r.jobs} open Jobs with ${r.progress.hc} HC. Filled ${r.progress.hc - r.progress.remaining} (${r.progress.hired} hired, ${r.progress.waiting} waiting onboard), ${r.progress.remaining} remain.`
      : `${r.jobs} Job đang tuyển với ${r.progress.hc} HC. Đã lấp ${r.progress.hc - r.progress.remaining} (${r.progress.hired} hired, ${r.progress.waiting} chờ onboard), còn ${r.progress.remaining} HC.`,
    scr: en ? ["Situation", "Complication", "Resolution"] : ["Bối cảnh", "Vấn đề", "Giải pháp"],
    noProblem: en ? "No signal crossed the alert thresholds in the last 4 weeks." : "Chưa có chỉ số nào vượt ngưỡng cảnh báo trong 4 tuần gần đây.",
    kpi: {
      remaining: en ? "HC remaining" : "HC còn phải tuyển", remainingSub: (w: number, j: number) => (en ? `${w} waiting onboard · ${j} Jobs` : `${w} chờ onboard · ${j} Job`),
      newApps: en ? "New candidates, 4 weeks" : "Ứng viên mới 4 tuần",
      late: en ? `Waiting feedback > ${FEEDBACK_DAYS} days` : `Chờ feedback quá ${FEEDBACK_DAYS} ngày`, lateSub: (n: number) => (en ? `of ${n} active candidates` : `trên ${n} ứng viên đang xử lý`),
      tth: en ? "Avg. time to hire" : "Thời gian tuyển TB", days: (d: number) => (en ? `${d} days` : `${d} ngày`),
      vsBefore: en ? "vs previous 4 weeks" : "so với 4 tuần trước", noHire: en ? "No hires in the last 4 weeks" : "Chưa có hired trong 4 tuần",
    },
    trendTitle: (r: Report) => {
      const p = r.newApplicants.pct;
      if (p == null) return en ? "Weekly activity, last 8 weeks" : "Hoạt động theo tuần, 8 tuần gần nhất";
      if (Math.abs(p) < 10) return en ? "New candidate flow is stable" : "Lượng ứng viên mới ổn định";
      return en ? `New candidates ${p < 0 ? "down" : "up"} ${Math.abs(p)}% vs the previous 4 weeks` : `Ứng viên mới ${p < 0 ? "giảm" : "tăng"} ${Math.abs(p)}% so với 4 tuần trước`;
    },
    trendSub: en ? "Candidates per week · counted like Pipeline › Weekly" : "Số ứng viên theo tuần · đếm như Pipeline › Theo tuần",
    lgNew: en ? "New" : "Ứng viên mới", lgIv: en ? "Interviewed" : "Đã phỏng vấn", lgOffer: "Offer", lgHired: "Hired",
    funnelTitle: (s: FunnelStep | null) => (s ? (s.diff != null && s.diff < 0 ? (en ? `Bottleneck: ${step[s.key]}` : `Nút nghẽn ở bước ${step[s.key]}`) : en ? `Lowest rate: ${step[s.key]}` : `Tỷ lệ thấp nhất ở bước ${step[s.key]}`) : en ? "Stage conversion" : "Tỷ lệ chuyển bước"),
    funnelSub: en ? "Next-step count ÷ previous-step count, last 4 weeks vs previous 4 · %" : "Số lượt bước sau ÷ bước trước, 4 tuần gần nhất so với 4 tuần trước · %",
    recent: en ? "Last 4 weeks" : "4 tuần gần nhất", earlier: en ? "Previous 4 weeks" : "4 tuần trước",
    pts: en ? "pts" : "đ",
    stopsTitle: (r: Report) => {
      const total = r.stops.reduce((n, s) => n + s.count, 0);
      if (!total) return en ? "No candidates stopped in the last 4 weeks" : "Chưa có ứng viên dừng trong 4 tuần gần đây";
      const market = r.stops.filter((s) => s.market).reduce((n, s) => n + s.count, 0);
      if (market / total >= 0.3) return en ? `${market} of ${total} stopped over pay or a competing offer` : `${market} trên ${total} ứng viên dừng vì lương hoặc offer khác`;
      return en ? `Top reason: ${stopLabel(r.stops[0].key, en)} (${r.stops[0].count} of ${total})` : `Lý do dừng nhiều nhất: ${stopLabel(r.stops[0].key, en)} (${r.stops[0].count}/${total})`;
    },
    stopsSub: en ? "Stop reasons, last 4 weeks · from Reject / Withdraw in ATS · dark = pay or competing offer" : "Lý do dừng 4 tuần gần nhất · từ thao tác Từ chối / Rút hồ sơ · màu đậm = lương hoặc offer khác",
    unitsTitle: (r: Report, label: (k: string) => string) => {
      const top = r.units[0];
      if (!top || !top.remaining) return en ? "All open HC are filled" : "Đã lấp đủ HC của các Job đang tuyển";
      return en ? `${label(top.unit)} holds ${top.remaining} of ${r.progress.remaining} remaining HC` : `${label(top.unit)} còn ${top.remaining} trên ${r.progress.remaining} HC chưa lấp`;
    },
    unitsSub: en ? "HC by department · open and on-hold Jobs" : "HC theo phòng ban · Job đang tuyển và tạm dừng",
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
    legend: en ? "Notation: dark = current period, grey = comparison period, green = better, red = worse. Colour is used for nothing else." : "Ký hiệu thống nhất: màu đậm là kỳ hiện tại, xám là kỳ so sánh, xanh là tốt hơn, đỏ là xấu hơn. Không dùng màu cho mục đích khác.",
  };
  function problemShort(p: Problem): string {
    if (p.kind === "newDrop") return en ? `new candidates fell ${p.pct}%` : `ứng viên mới giảm ${p.pct}%`;
    if (p.kind === "feedback") return en ? `${p.count} candidate${p.count > 1 ? "s" : ""} wait feedback over ${FEEDBACK_DAYS} days` : `${p.count} người chờ feedback quá ${FEEDBACK_DAYS} ngày`;
    if (p.kind === "funnel") return en ? `${step[p.step]} fell to ${p.now}%` : `tỷ lệ ${step[p.step]} giảm còn ${p.now}%`;
    return en ? `${p.count}/${p.total} stopped over pay or another offer` : `${p.count}/${p.total} ứng viên dừng vì lương hoặc offer khác`;
  }
  function problemLong(p: Problem, r: Report): string {
    if (p.kind === "newDrop") return en ? `New candidates in the last 4 weeks fell from ${r.newApplicants.before} to ${r.newApplicants.now}.` : `Ứng viên mới 4 tuần gần nhất giảm từ ${r.newApplicants.before} xuống ${r.newApplicants.now}.`;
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

async function loadAll(jobs: Job[], from: Date, to: Date, alive: () => boolean): Promise<JobData[]> {
  const out: JobData[] = [];
  let i = 0;
  const worker = async () => {
    while (i < jobs.length && alive()) {
      const job = jobs[i++];
      const [states, events] = await Promise.all([listApplicationStates(job.id), listJobActivity(job.id, from, to)]);
      out.push({ job, states, events });
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
  return out;
}

export default function RecruitmentReport({ jobs, onRefresh }: { jobs: Job[]; onRefresh?: () => Promise<unknown> | void }) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const t = copy(en);
  const [unit, setUnit] = useState("ALL");
  const [data, setData] = useState<JobData[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const ticket = useRef(0);
  const range = useMemo(() => reportRange(now), [now]);
  const scope = useMemo(() => jobsInScope(jobs, range.from, "ALL"), [jobs, range.from]);
  const load = useCallback(async () => {
    const mine = ++ticket.current;
    setBusy(true); setError("");
    try {
      const result = await loadAll(scope, range.from, range.to, () => mine === ticket.current);
      if (mine === ticket.current) setData(result);
    } catch (cause) {
      if (mine === ticket.current) setError(outcomeError(cause, en));
    } finally {
      if (mine === ticket.current) setBusy(false);
    }
  }, [scope, range.from, range.to, en]);
  useEffect(() => { void load(); return () => { ticket.current++; }; }, [load]);

  const units = useMemo(() => [...new Set(jobs.filter((j) => ACTIVE_JOB.has(j.status)).map(unitOf))].sort(), [jobs]);
  const label = (k: string) => (k === UNSET ? t.unset : k);
  const report = useMemo(() => (data ? buildReport(data.filter((d) => unit === "ALL" || unitOf(d.job) === unit), now) : null), [data, unit, now]);
  const ps = useMemo(() => (report ? problems(report) : []), [report]);
  const acts = useMemo(() => (report ? actions(report) : []), [report]);
  const week = isoWeek(range.current);

  const exportCsv = () => {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([reportCsv(report, en)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `recruitment-report-${now.toISOString().slice(0, 10)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return <section className={styles.root} aria-label={t.title}>
    <header className={styles.top}>
      <div className={styles.crumb}>{t.crumb}</div>
      <div className={styles.bar}>
        <span className={styles.chip}>{t.period(week.week, weekLabel(range.current))}</span>
        <span className={styles.chip}>{t.compare}</span>
        <label className={styles.select}><span>{t.unit}</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="ALL">{t.all}</option>
            {units.map((u) => <option key={u} value={u}>{label(u)}</option>)}
          </select>
        </label>
        <button type="button" className={styles.action} disabled={busy} onClick={async () => { setNow(new Date()); await onRefresh?.(); }}>
          <RefreshCw size={14} aria-hidden="true"/>{t.refresh}
        </button>
      </div>
    </header>

    {error && <p role="alert" className={styles.error}>{error}</p>}
    {!report && !error && <p className={styles.muted}>{t.loading}</p>}
    {report && !report.jobs && !report.weeks.some((w) => w.events.length) && <p className={styles.muted}>{t.empty}</p>}

    {report && <>
      <div className={styles.lead}>
        <h1>{t.headline(report, ps, report.risks.length)}</h1>
        <p className={styles.sub}>{t.sub(acts)}</p>
      </div>
      <div className={styles.scr}>
        <div><b>{t.scr[0]}</b><p>{t.context(report)}</p></div>
        <div><b>{t.scr[1]}</b>{ps.length ? <ul>{ps.map((p) => <li key={p.kind}>{t.problemLong(p, report)}</li>)}</ul> : <p>{t.noProblem}</p>}</div>
        <div><b>{t.scr[2]}</b>{acts.length ? <ul>{acts.map((a) => <li key={a.kind}>{t.actionTitle(a)}</li>)}</ul> : <p>{t.sub([])}</p>}</div>
      </div>

      <div className={styles.kpis}>
        <Kpi label={t.kpi.remaining} value={String(report.progress.remaining)} sub={t.kpi.remainingSub(report.progress.waiting, report.jobs)}/>
        <Kpi label={t.kpi.newApps} value={String(report.newApplicants.now)} sub={`${signed(report.newApplicants.diff)} ${t.kpi.vsBefore}`} tone={tone(report.newApplicants.diff, true)}/>
        <Kpi label={t.kpi.late} value={String(report.lateFeedback)} sub={t.kpi.lateSub(report.activeCandidates)} tone={report.lateFeedback ? "bad" : undefined}/>
        <Kpi label={t.kpi.tth} value={report.timeToHire.now == null ? dash : t.kpi.days(report.timeToHire.now)}
          sub={report.timeToHire.now == null ? t.kpi.noHire : report.timeToHire.before == null ? t.kpi.vsBefore + ": " + dash : `${signed(report.timeToHire.now - report.timeToHire.before)} ${en ? "days" : "ngày"} ${t.kpi.vsBefore}`}
          tone={report.timeToHire.now != null && report.timeToHire.before != null ? tone(report.timeToHire.now - report.timeToHire.before, false) : undefined}/>
      </div>

      <div className={styles.grid2}>
        <Panel title={t.trendTitle(report)} sub={t.trendSub}>
          <Trend report={report}/>
          <div className={styles.legend}><span><i className={styles.swPy}/>{t.lgNew}</span><span><i className={styles.swAc}/>{t.lgIv}</span><span>● {t.lgOffer}</span><span className={styles.good}>◆ {t.lgHired}</span></div>
        </Panel>
        <Panel title={t.funnelTitle(bottleneck(report.funnel))} sub={t.funnelSub}>
          {report.funnel.map((s) => <div key={s.key} className={styles.row}>
            <span>{t.step[s.key]}</span>
            <div className={styles.track}><i className={styles.before} style={{ width: `${Math.min(100, s.before ?? 0)}%` }}/><i className={styles.now} style={{ width: `${Math.min(100, s.now ?? 0)}%` }}/></div>
            <b className={styles.num}>{s.now == null ? dash : `${s.now}%`}</b>
            <span className={`${styles.num} ${s.diff == null ? "" : s.diff <= -3 ? styles.bad : s.diff >= 3 ? styles.good : styles.muted}`}>{s.diff == null ? dash : `${signed(s.diff)} ${t.pts}`}</span>
          </div>)}
          <div className={styles.legend}><span><i className={styles.swAc}/>{t.recent}</span><span><i className={styles.swPy}/>{t.earlier}</span></div>
        </Panel>
      </div>

      <div className={styles.grid2}>
        <Panel title={t.stopsTitle(report)} sub={t.stopsSub}>
          {report.stops.slice(0, 7).map((s) => <div key={s.key} className={`${styles.row} ${styles.row3}`}>
            <span>{stopLabel(s.key, en)}</span>
            <div className={styles.track}><i className={s.market ? styles.now : styles.before} style={{ width: `${(s.count / report.stops[0].count) * 100}%`, height: "100%", top: 0 }}/></div>
            <b className={styles.num}>{s.count}</b>
          </div>)}
        </Panel>
        <Panel title={t.unitsTitle(report, label)} sub={t.unitsSub}>
          {report.units.map((u) => {
            const max = Math.max(...report.units.map((x) => x.hc));
            return <div key={u.unit} className={`${styles.row} ${styles.row3}`}>
              <b>{label(u.unit)}</b>
              <div className={styles.stack} style={{ width: `${(u.hc / max) * 100}%` }}>
                <i className={styles.segHired} style={{ width: `${(u.hired / u.hc) * 100}%` }}/>
                <i className={styles.segWait} style={{ width: `${(u.waiting / u.hc) * 100}%` }}/>
                <i className={styles.segLeft} style={{ width: `${(u.remaining / u.hc) * 100}%` }}/>
              </div>
              <span className={styles.num}>{t.left(u.remaining, u.hc)}</span>
            </div>;
          })}
          <div className={styles.legend}><span><i className={styles.segHired}/>{t.lgHiredU}</span><span><i className={styles.segWait}/>{t.lgWaiting}</span><span><i className={styles.segLeft}/>{t.lgRemaining}</span></div>
        </Panel>
      </div>

      <Panel title={t.riskTitle(report.risks.length)} sub={t.riskSub}>
        {report.risks.length > 0 && <div className={styles.scroll}><table className={styles.table}>
          <thead><tr>{t.head.map((h, i) => <th key={h} className={i >= 2 && i <= 4 ? styles.numCell : undefined}>{h}</th>)}</tr></thead>
          <tbody>{report.risks.slice(0, 8).map((r) => <tr key={r.job.id}>
            <td><b>{r.job.title}</b></td><td>{label(unitOf(r.job))}</td>
            <td className={styles.numCell}>{r.remaining}</td>
            <td className={`${styles.numCell} ${(r.openDays ?? 0) > LONG_OPEN_DAYS ? styles.bad : ""}`}>{r.openDays == null ? dash : r.openDays}</td>
            <td className={`${styles.numCell} ${r.feedback ? styles.bad : ""}`}>{t.fb(r.feedback, r.feedbackDays)}</td>
            <td>{r.kinds.map(t.why).join("; ")}</td>
            <td>{r.kinds.map(t.next).join(", ")}</td>
            <td>{t.owner(r.kinds[0], r.job)}</td>
          </tr>)}</tbody>
        </table></div>}
        {acts.length > 0 && <div className={styles.actions}>{acts.map((a, i) => <div key={a.kind}>
          <b>{i + 1}. {t.actionTitle(a)}</b><p>{t.actionBody(a)}</p><small>{t.actionOwner(a)}</small>
        </div>)}</div>}
      </Panel>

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

function Kpi({ label, value, sub, tone: kind }: { label: string; value: string; sub: string; tone?: "good" | "bad" }) {
  return <div className={styles.kpi}><span>{label}</span><strong>{value}</strong><small className={kind ? styles[kind] : undefined}>{sub}</small></div>;
}

function Panel({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return <section className={styles.panel} aria-label={title}><h2>{title}</h2><p className={styles.panelSub}>{sub}</p>{children}</section>;
}

function Trend({ report }: { report: Report }) {
  const w = 560, h = 220, top = 24, bot = 22;
  const max = Math.max(1, ...report.weeks.map((x) => Math.max(x.newApplicants, x.interviewed)));
  const cw = w / report.weeks.length, bw = Math.min(18, cw / 4);
  const y = (v: number) => h - bot - (v / max) * (h - bot - top);
  return <svg className={styles.trend} viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Weekly activity">
    {report.weeks.map((x, i) => {
      const cx = i * cw + cw / 2, wk = isoWeek(x.start).week;
      return <g key={i}>
        <rect x={cx - bw - 2} y={y(x.newApplicants)} width={bw} height={h - bot - y(x.newApplicants)} fill="#c4c7ca"/>
        <rect x={cx + 2} y={y(x.interviewed)} width={bw} height={h - bot - y(x.interviewed)} fill="#333"/>
        {x.newApplicants > 0 && <text x={cx - 2 - bw / 2} y={y(x.newApplicants) - 4} fontSize="11" textAnchor="middle" fill="#5f6368">{x.newApplicants}</text>}
        {x.interviewed > 0 && <text x={cx + 2 + bw / 2} y={y(x.interviewed) - 4} fontSize="11" textAnchor="middle" fill="#1a1a1a" fontWeight="700">{x.interviewed}</text>}
        {x.offers > 0 && <><circle cx={cx - 8} cy={10} r={3.5} fill="#1a1a1a"/><text x={cx - 2} y={14} fontSize="10" fill="#1a1a1a">{x.offers}</text></>}
        {x.hired > 0 && <><path d={`M${cx + 14} 6l4 4-4 4-4-4z`} fill="#1e7b34"/><text x={cx + 20} y={14} fontSize="10" fill="#1e7b34">{x.hired}</text></>}
        <text x={cx} y={h - 6} fontSize="11" textAnchor="middle" fill="#5f6368">W{wk}</text>
      </g>;
    })}
    <line x1={0} x2={w} y1={h - bot} y2={h - bot} stroke="#1a1a1a"/>
  </svg>;
}
