"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Lock, LockOpen, Link2, ListChecks, Pencil, Printer, RefreshCw, RotateCcw, Search, Sparkles } from "lucide-react";
import type { Job } from "@/lib/policy";
import { outcomeError } from "@/lib/application-outcomes";
import { jobsInScope, OTHER_SOURCE, periodRange, unitOf, UNSET, type JobData, type PeriodRange } from "@/lib/recruitment-report";
import {
  buildDashboard, DASH_PERIODS, filterJobs, generateNarrative, getNarrative, linked, loadAll, lockNarrative, narrativeFacts, narrativeKey,
  reasonTag, saveNarrative, sectionOf, STUCK_DAYS, stopName, weakestStep,
  type Dashboard, type DashPeriod, type Narrative, type NarrativeText, type Stage, type StuckJob,
} from "@/lib/hiring-dashboard";
import { useLanguage } from "./language";
import styles from "./hiring-dashboard.module.css";

const dash = "—";
const VN = 7 * 3600_000;
const ymd = (d: Date) => { const l = new Date(d.getTime() + VN); return { y: l.getUTCFullYear(), m: l.getUTCMonth() + 1, d: l.getUTCDate() }; };
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "±0");
const fmt = (n: number) => n.toLocaleString("vi-VN");
const when = (iso?: string | null) => { if (!iso) return ""; const x = ymd(new Date(iso)); const l = new Date(new Date(iso).getTime() + VN); return `${String(l.getUTCHours()).padStart(2, "0")}:${String(l.getUTCMinutes()).padStart(2, "0")} ${x.d}/${x.m}`; };

type Focus = { id: string; tags: string[]; text: string };

export default function HiringDashboard({ jobs, onRefresh, admin = false, onOpenJob }: {
  jobs: Job[]; onRefresh?: () => Promise<unknown> | void; admin?: boolean; onOpenJob?: (job: Job) => void;
}) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const tr = (vi: string, e: string) => (en ? e : vi);
  const [period, setPeriod] = useState<DashPeriod>("quarter");
  const [unit, setUnit] = useState("ALL");
  const [section, setSection] = useState("ALL");
  const [data, setData] = useState<JobData[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [hover, setHover] = useState<Focus | null>(null);
  const [pinned, setPinned] = useState<Focus | null>(null);
  const [narrative, setNarrative] = useState<Narrative | null>(null);
  const [aiState, setAiState] = useState<{ busy: boolean; error: string; sqlMissing: boolean }>({ busy: false, error: "", sqlMissing: false });
  const [draft, setDraft] = useState<NarrativeText | null>(null);
  const [saving, setSaving] = useState(false);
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
  useEffect(() => { void load(); return () => { ticket.current++; }; }, [load]);

  const units = useMemo(() => [...new Set(scope.map(unitOf))].sort(), [scope]);
  const sections = useMemo(() => [...new Set(scope.filter((j) => unit === "ALL" || unitOf(j) === unit).map(sectionOf))].sort(), [scope, unit]);
  const label = (k: string) => (k === UNSET ? tr("Chưa có", "Not set") : k);
  const d = useMemo(() => (data ? buildDashboard(filterJobs(data, unit, section), now, period) : null), [data, unit, section, now, period]);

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
    feedback: tr("Phỏng vấn · chờ feedback", "Interview · awaiting feedback"),
    noInterview: tr("Phỏng vấn · chưa có lịch", "Interview · not booked"),
    offerApproval: tr("Offer · chờ duyệt / gửi", "Offer · approval or sending"),
    offerReply: tr("Offer · chờ ứng viên trả lời", "Offer · awaiting reply"),
    screening: tr("Sơ loại", "Screening"),
    sourcing: tr("Thiếu ứng viên", "Not enough candidates"),
  })[s.kind];
  const ruleStep = (s: StuckJob) => ({
    feedback: tr(`HM chốt feedback ${s.count} ứng viên`, `HM to close feedback on ${s.count}`),
    noInterview: tr(`Đặt lịch PV cho ${s.count} ứng viên`, `Book interviews for ${s.count}`),
    offerApproval: tr("Người duyệt xử lý offer", "Approver to decide the offer"),
    offerReply: tr("Nhắc ứng viên trả lời offer", "Remind candidate to reply"),
    screening: tr(`Sơ loại ${s.count} hồ sơ`, `Screen ${s.count} applications`),
    sourcing: tr("Thêm nguồn / xem lại JD", "Add sourcing / review JD"),
  })[s.kind];
  const sourceName = (s: string) => (s === OTHER_SOURCE ? tr("Khác / chưa ghi nguồn", "Other / not recorded") : label(s));

  /* ---------- AI / edited text ---------- */
  const key = d ? narrativeKey(period, d.range.start, unit, section) : null;
  const facts = useMemo(() => (d ? narrativeFacts(d, { period: periodName(d.range), previous: prevName(d.range), stage: (s) => stageName[s], reason: (k) => stopName(k, en), kind: kindName }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [d, en]);
  const factsJson = facts ? JSON.stringify(facts) : "";
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!key || !facts) return;
    let alive = true;
    setNarrative(null); setDraft(null);
    (async () => {
      let n: Narrative | null = null;
      try { n = await getNarrative(key); if (alive) { setNarrative(n); setAiState((s) => ({ ...s, sqlMissing: false, error: "" })); } }
      catch { if (alive) setAiState({ busy: false, error: "", sqlMissing: true }); return; }
      const ask = `${key}|${locale}|${factsJson}`;
      if (!admin || n?.locked || asked.current.has(ask)) return;
      asked.current.add(ask);
      if (alive) setAiState((s) => ({ ...s, busy: true, error: "" }));
      try { const g = await generateNarrative(key, facts, en ? "en" : "vi"); if (alive && g) setNarrative(g); if (alive) setAiState((s) => ({ ...s, busy: false })); }
      catch (e) { if (alive) setAiState((s) => ({ ...s, busy: false, error: e instanceof Error ? e.message : String(e) })); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, factsJson, admin, locale]);
  const regenerate = async () => {
    if (!key || !facts) return;
    setAiState((s) => ({ ...s, busy: true, error: "" }));
    try { const g = await generateNarrative(key, facts, en ? "en" : "vi", true); if (g) setNarrative(g); setAiState((s) => ({ ...s, busy: false })); }
    catch (e) { setAiState((s) => ({ ...s, busy: false, error: e instanceof Error ? e.message : String(e) })); }
  };

  const focus = pinned ?? hover;
  const lk = (id: string, tags: string[]) => (!focus ? "" : focus.id === id || linked(tags, focus.tags) ? styles.lit : styles.dim);
  const bind = (id: string, tags: string[], text: string) => ({
    onMouseEnter: () => setHover({ id, tags, text }),
    onMouseLeave: () => setHover(null),
    onFocus: () => setHover({ id, tags, text }),
    onBlur: () => setHover(null),
    onClick: () => setPinned((p) => (p?.id === id ? null : { id, tags, text })),
  });

  return <section className={styles.root} aria-label={tr("Dashboard tuyển dụng", "Hiring dashboard")} data-print-root="">
    <header className={styles.top}>
      <div>
        <div className={styles.crumb}>{tr("Dành cho CEO · Section Head · HRM · các Job bạn được xem", "For CEO · Section Head · HRM · Jobs you can see")}</div>
        <h1 className={styles.title}>{tr("Dashboard tuyển dụng", "Hiring dashboard")}</h1>
      </div>
    </header>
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
  </section>;

  function body(d: Dashboard) {
    const prev = prevName(d.range);
    const fillDiff = d.fill.now.pct != null && d.fill.before.pct != null ? d.fill.now.pct - d.fill.before.pct : null;
    const ttfDiff = d.timeToFill.now != null && d.timeToFill.before != null ? d.timeToFill.now - d.timeToFill.before : null;
    const ttcDiff = d.timeToClose.now != null && d.timeToClose.before != null ? d.timeToClose.now - d.timeToClose.before : null;
    const oaDiff = d.offerAccept.now.pct != null && d.offerAccept.before.pct != null ? d.offerAccept.now.pct - d.offerAccept.before.pct : null;
    const newDiff = d.pipeline.newNow - d.pipeline.newBefore;
    const weak = weakestStep(d.funnel);
    const stuckLong = d.stuck.filter((s) => s.idleDays >= STUCK_DAYS);
    const enoughReasons = d.stopInfo.analysed >= 3;
    const topStop = enoughReasons ? d.stops[0] : undefined;
    const offerTags = ["offer", "hire", ...["SALARY_MISMATCH", "COMPENSATION", "ACCEPTED_OTHER_OFFER", "OFFER_DECLINED"].map(reasonTag)];

    /* ---- Rule-based text (fallback when there is no AI or edited text) ---- */
    const rule: NarrativeText = (() => {
      const lead = d.fill.now.den
        ? tr(`${periodName(d.range)}: đã lấp ${d.fill.now.num}/${d.fill.now.den} HC (${d.fill.now.pct}%${fillDiff != null && d.hasPrev ? `, ${signed(fillDiff)} điểm so với ${prev}` : ""})`,
          `${periodName(d.range)}: ${d.fill.now.num} of ${d.fill.now.den} HC filled (${d.fill.now.pct}%${fillDiff != null && d.hasPrev ? `, ${signed(fillDiff)} pts vs ${prev}` : ""})`)
        : tr(`${periodName(d.range)}: chưa có Job đang tuyển`, `${periodName(d.range)}: no live Jobs`);
      const conclusion = stuckLong.length
        ? tr(`${lead}, nhưng ${stuckLong.length} Job đứng yên từ ${STUCK_DAYS} ngày trở lên (${[...new Set(stuckLong.map((s) => stageName[s.stage]))].join(", ")}).`, `${lead}, but ${stuckLong.length} Job(s) idle for ${STUCK_DAYS}+ days (${[...new Set(stuckLong.map((s) => stageName[s.stage]))].join(", ")}).`)
        : tr(`${lead}, không có Job đứng yên quá ${STUCK_DAYS} ngày.`, `${lead}, no Job idle for over ${STUCK_DAYS} days.`);
      const happening = tr(
        `Mở mới ${d.opened.now} HC, tuyển được ${d.report.hires.now} người${d.hasPrev ? ` (${prev}: ${d.opened.before} HC mở, ${d.report.hires.before} người)` : ""}. Còn thiếu ${d.backlog} HC trên ${d.pipeline.jobs} Job đang tuyển${d.timeToClose.now != null ? `; Job đóng trung bình sau ${d.timeToClose.now} ngày` : ""}.`,
        `${d.opened.now} HC opened, ${d.report.hires.now} hired${d.hasPrev ? ` (${prev}: ${d.opened.before} opened, ${d.report.hires.before} hired)` : ""}. ${d.backlog} HC still open on ${d.pipeline.jobs} live Jobs${d.timeToClose.now != null ? `; Jobs close after ${d.timeToClose.now} days on average` : ""}.`);
      const why = [
        weak ? tr(`Tỷ lệ thấp nhất ở bước → ${stageName[weak.key]}: ${weak.conv}%${weak.convBefore != null ? ` (${prev}: ${weak.convBefore}%)` : ""}.`, `Lowest step → ${stageName[weak.key]}: ${weak.conv}%${weak.convBefore != null ? ` (${prev}: ${weak.convBefore}%)` : ""}.`) : "",
        topStop ? tr(`${topStop.share}% hồ sơ dừng vì "${stopName(topStop.key, en)}".`, `${topStop.share}% of stops: "${stopName(topStop.key, en)}".`) : "",
      ].filter(Boolean).join(" ") || tr("Chưa đủ dữ liệu để chỉ ra nguyên nhân.", "Not enough data to point to a cause yet.");
      const next = d.stuck.slice(0, 3).map((s) => `${s.job.title}: ${ruleStep(s)}`);
      return { conclusion, happening, why, next: next.length ? next : [tr("Không có việc khẩn theo quy tắc ATS.", "No urgent action from the ATS rules.")], jobs: [] };
    })();
    const shown: NarrativeText = narrative?.edited ?? narrative?.ai ?? rule;
    const source: "locked" | "edited" | "ai" | "rule" = narrative?.locked ? "locked" : narrative?.edited ? "edited" : narrative?.ai ? "ai" : "rule";
    const jobStep = (s: StuckJob) => shown.jobs?.find((j) => j.id === s.job.id)?.next || ruleStep(s);
    const startEdit = () => setDraft({ ...shown, next: [...shown.next], jobs: d.stuck.map((s) => ({ id: s.job.id, next: jobStep(s) })) });
    const run = async (fn: () => Promise<Narrative>) => { setSaving(true); setAiState((s) => ({ ...s, error: "" })); try { setNarrative(await fn()); setDraft(null); } catch (e) { setAiState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e) })); } finally { setSaving(false); } };
    const current = (): NarrativeText => ({ ...shown, jobs: d.stuck.map((s) => ({ id: s.job.id, next: jobStep(s) })) });

    /* ---- KPI tiles ---- */
    type Kpi = { id: string; tags: string[]; label: string; value: string; sub: string; diff: string | null; good: boolean | null; now: number; before: number | null; max: number; text: string };
    const kpis: Kpi[] = [
      { id: "k_fill", tags: ["hire", "trend"], label: "HC Fill Rate", value: d.fill.now.pct == null ? dash : `${d.fill.now.pct}%`,
        sub: tr(`${d.fill.now.num}/${d.fill.now.den} HC đã lấp`, `${d.fill.now.num}/${d.fill.now.den} HC filled`),
        diff: fillDiff == null || !d.hasPrev ? null : `${signed(fillDiff)} ${tr("điểm", "pts")}`, good: fillDiff == null || !fillDiff ? null : fillDiff > 0,
        now: d.fill.now.pct ?? 0, before: d.hasPrev ? d.fill.before.pct : null, max: 100,
        text: tr(`HC Fill Rate: ${d.fill.now.num}/${d.fill.now.den} HC đã lấp (hired hoặc đã nhận offer). Liên quan: bước Hired và xu hướng HC.`, `HC fill rate: ${d.fill.now.num}/${d.fill.now.den} HC filled. Linked: Hired step and the HC trend.`) },
      { id: "k_ttc", tags: ["hire", "trend", "close"], label: tr("Số ngày để đóng Job", "Avg Time-to-Close Job"), value: d.timeToClose.now == null ? dash : tr(`${d.timeToClose.now} ngày`, `${d.timeToClose.now} d`),
        sub: tr(`Từ duyệt Job đến đóng · ${d.timeToClose.jobs} Job đã đóng trong kỳ`, `Approval to close · ${d.timeToClose.jobs} Jobs closed`),
        diff: ttcDiff == null ? null : `${signed(ttcDiff)} ${tr("ngày", "d")}`, good: ttcDiff == null || !ttcDiff ? null : ttcDiff < 0,
        now: d.timeToClose.now ?? 0, before: d.timeToClose.before, max: Math.max(1, d.timeToClose.now ?? 0, d.timeToClose.before ?? 0),
        text: tr(`Job tuyển đủ người được đóng trung bình sau ${d.timeToClose.now ?? dash} ngày kể từ ngày duyệt (${prev}: ${d.timeToClose.before ?? dash}).`, `Filled Jobs close ${d.timeToClose.now ?? dash} days after approval on average (${prev}: ${d.timeToClose.before ?? dash}).`) },
      { id: "k_ttf", tags: ["interview", "offer"], label: "Avg Time-to-Fill", value: d.timeToFill.now == null ? dash : tr(`${d.timeToFill.now} ngày`, `${d.timeToFill.now} d`),
        sub: tr("Từ duyệt Job đến từng người hired", "Job approval to each hire"),
        diff: ttfDiff == null ? null : `${signed(ttfDiff)} ${tr("ngày", "d")}`, good: ttfDiff == null || !ttfDiff ? null : ttfDiff < 0,
        now: d.timeToFill.now ?? 0, before: d.timeToFill.before, max: Math.max(1, d.timeToFill.now ?? 0, d.timeToFill.before ?? 0),
        text: tr("Time-to-Fill bị kéo dài chủ yếu ở Phỏng vấn và Offer: xem các Job đang kẹt ở hai bước này.", "Time to fill grows mostly at Interview and Offer: see the Jobs stuck there.") },
      { id: "k_pipe", tags: ["new", "screen", "interview"], label: "Active Pipeline", value: fmt(d.pipeline.active),
        sub: tr(`ứng viên đang xử lý · ${d.pipeline.jobs} Job · ${d.pipeline.newNow} mới`, `active · ${d.pipeline.jobs} Jobs · ${d.pipeline.newNow} new`),
        diff: d.hasPrev ? `${signed(newDiff)} ${tr("mới", "new")}` : null, good: !d.hasPrev || !newDiff ? null : newDiff > 0,
        now: d.pipeline.newNow, before: d.hasPrev ? d.pipeline.newBefore : null, max: Math.max(1, d.pipeline.newNow, d.pipeline.newBefore),
        text: tr(`${d.pipeline.active} ứng viên đang xử lý; ${d.pipeline.newNow} ứng viên mới trong kỳ (${prev}: ${d.pipeline.newBefore}).`, `${d.pipeline.active} active candidates; ${d.pipeline.newNow} new this period (${prev}: ${d.pipeline.newBefore}).`) },
      { id: "k_offer", tags: offerTags, label: "Offer Accept Rate", value: d.offerAccept.now.pct == null ? dash : `${d.offerAccept.now.pct}%`,
        sub: tr(`${d.offerAccept.now.num}/${d.offerAccept.now.den} offer được nhận`, `${d.offerAccept.now.num}/${d.offerAccept.now.den} accepted`),
        diff: oaDiff == null ? null : `${signed(oaDiff)} ${tr("điểm", "pts")}`, good: oaDiff == null || !oaDiff ? null : oaDiff > 0,
        now: d.offerAccept.now.pct ?? 0, before: d.offerAccept.before.pct, max: 100,
        text: tr("Offer Accept Rate: offer bị từ chối thường do lương hoặc nhận offer khác. Xem các lý do dừng ở bước Offer.", "Offer accept rate: declines are usually pay or another offer. See the Offer stop reasons.") },
    ];

    const maxFunnel = Math.max(1, ...d.funnel.flatMap((f) => [f.now, f.before]));
    const maxTrend = Math.max(1, ...d.trend.flatMap((t) => [t.opened, t.hired]));
    const best = [...d.channels].filter((c) => c.source !== OTHER_SOURCE && c.hires.now > 0).sort((a, b) => b.hires.now - a.hires.now || (b.conversion ?? 0) - (a.conversion ?? 0))[0];
    const maxConv = Math.max(1, ...d.channels.map((c) => c.conversion ?? 0));

    return <>
      <section className={styles.summary} aria-label={tr("Kết luận", "Conclusion")}>
        <div className={styles.summaryHead}>
          <span>{tr(`Kết luận ${periodName(d.range)}`, `Conclusion ${periodName(d.range)}`)}</span>
          <span className={styles.auto}>
            {source === "locked" ? <><Lock size={12} aria-hidden="true"/>{tr(`Đã chốt${narrative?.locked_by_name ? ` bởi ${narrative.locked_by_name}` : ""} · ${when(narrative?.locked_at)}`, `Locked${narrative?.locked_by_name ? ` by ${narrative.locked_by_name}` : ""} · ${when(narrative?.locked_at)}`)}</>
              : source === "edited" ? <><Pencil size={12} aria-hidden="true"/>{tr(`Đã chỉnh${narrative?.edited_by_name ? ` bởi ${narrative.edited_by_name}` : ""} · ${when(narrative?.edited_at)}`, `Edited${narrative?.edited_by_name ? ` by ${narrative.edited_by_name}` : ""} · ${when(narrative?.edited_at)}`)}</>
              : source === "ai" ? <><Sparkles size={12} aria-hidden="true"/>{tr(`AI viết từ số liệu ATS · ${when(narrative?.ai_at)}`, `Written by AI from ATS numbers · ${when(narrative?.ai_at)}`)}</>
              : <><Sparkles size={12} aria-hidden="true"/>{aiState.busy ? tr("AI đang viết…", "AI is writing…") : tr("Tự động từ số liệu ATS", "Generated from ATS numbers")}</>}
          </span>
          {admin && !draft && <span className={styles.tools} data-no-print="">
            {!narrative?.locked && <button type="button" onClick={startEdit} disabled={aiState.sqlMissing}><Pencil size={13} aria-hidden="true"/>{tr("Chỉnh sửa", "Edit")}</button>}
            {!narrative?.locked && !narrative?.edited && <button type="button" onClick={regenerate} disabled={aiState.busy || aiState.sqlMissing}><Sparkles size={13} aria-hidden="true"/>{tr("AI viết lại", "Rewrite with AI")}</button>}
            {!narrative?.locked && narrative?.edited && <button type="button" disabled={saving} onClick={() => key && run(() => saveNarrative(key, null))}><RotateCcw size={13} aria-hidden="true"/>{tr("Khôi phục bản AI", "Restore AI text")}</button>}
            {narrative?.locked
              ? <button type="button" disabled={saving} onClick={() => key && run(() => lockNarrative(key, false, null))}><LockOpen size={13} aria-hidden="true"/>{tr("Mở chốt", "Unlock")}</button>
              : <button type="button" className={styles.primary} disabled={saving || aiState.sqlMissing} onClick={() => key && run(() => lockNarrative(key, true, current()))}><Lock size={13} aria-hidden="true"/>{tr("Chốt báo cáo", "Lock report")}</button>}
          </span>}
        </div>
        {draft ? <form className={styles.editor} onSubmit={(e) => { e.preventDefault(); if (key) void run(() => saveNarrative(key, { ...draft, next: draft.next.map((x) => x.trim()).filter(Boolean) })); }}>
          <label>{tr("Kết luận", "Conclusion")}<textarea rows={2} maxLength={400} value={draft.conclusion} onChange={(e) => setDraft({ ...draft, conclusion: e.target.value })}/></label>
          <div className={styles.editGrid}>
            <label>{tr("Đang xảy ra gì", "What is happening")}<textarea rows={4} maxLength={500} value={draft.happening} onChange={(e) => setDraft({ ...draft, happening: e.target.value })}/></label>
            <label>{tr("Vì sao", "Why")}<textarea rows={4} maxLength={500} value={draft.why} onChange={(e) => setDraft({ ...draft, why: e.target.value })}/></label>
            <label>{tr("Việc tiếp theo (mỗi dòng một việc)", "Next steps (one per line)")}<textarea rows={4} maxLength={700} value={draft.next.join("\n")} onChange={(e) => setDraft({ ...draft, next: e.target.value.split("\n").slice(0, 3) })}/></label>
          </div>
          {d.stuck.length > 0 && <fieldset><legend>{tr("Việc tiếp theo cho từng Job kẹt", "Next step per stuck Job")}</legend>
            {d.stuck.map((s) => <label key={s.job.id} className={styles.jobEdit}><span>{s.job.title}</span>
              <input maxLength={160} value={draft.jobs.find((j) => j.id === s.job.id)?.next ?? ""} onChange={(e) => setDraft({ ...draft, jobs: d.stuck.map((x) => ({ id: x.job.id, next: x.job.id === s.job.id ? e.target.value : draft.jobs.find((j) => j.id === x.job.id)?.next ?? "" })) })}/>
            </label>)}
          </fieldset>}
          <div className={styles.editActions}>
            <button type="button" onClick={() => setDraft(null)} disabled={saving}>{tr("Hủy", "Cancel")}</button>
            <button type="submit" className={styles.primary} disabled={saving || !draft.conclusion.trim()}>{tr("Lưu", "Save")}</button>
          </div>
        </form> : <>
          <h2>{shown.conclusion}</h2>
          <div className={styles.scr}>
            <div className={styles.scrS}><b><Activity size={18} aria-hidden="true"/>{tr("Đang xảy ra gì", "What is happening")}</b><p>{shown.happening}</p></div>
            <div className={styles.scrC}><b><Search size={18} aria-hidden="true"/>{tr("Vì sao", "Why")}</b><p>{shown.why}</p></div>
            <div className={styles.scrR}><b><ListChecks size={18} aria-hidden="true"/>{tr("Việc tiếp theo", "Next steps")}</b><ol>{shown.next.map((x, i) => <li key={i}>{x}</li>)}</ol></div>
          </div>
        </>}
        {aiState.sqlMissing && admin && <p className={styles.hint}>{tr("Để AI viết, sửa và chốt báo cáo, cần chạy SQL dashboard_narratives_20261210.sql trên database. Hiện đang dùng lời viết tự động theo quy tắc.", "Run dashboard_narratives_20261210.sql to enable AI text, editing and locking. Showing rule-based text for now.")}</p>}
        {aiState.error && <p className={styles.hint} role="status">{aiState.error}</p>}
      </section>

      <div className={`${styles.context} ${focus ? styles.contextOn : ""}`} aria-live="polite" data-no-print="">
        <Link2 size={16} aria-hidden="true"/>
        <span>{focus ? focus.text : tr("Rê chuột (hoặc bấm để giữ) vào một ô KPI, một bước trong phễu, một Job, một lý do dừng hoặc một kênh: các số liên quan sẽ sáng lên.", "Hover (or click to pin) a KPI, a funnel step, a Job, a stop reason or a channel: related numbers light up.")}</span>
        {pinned && <button type="button" className={styles.unpin} onClick={() => setPinned(null)}>{tr("Bỏ chọn", "Clear")}</button>}
      </div>

      <div className={styles.kpis}>
        {kpis.map((k) => <button type="button" key={k.id} {...bind(k.id, k.tags, k.text)} aria-pressed={pinned?.id === k.id} className={`${styles.kpi} ${lk(k.id, k.tags)}`}>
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
              const text = tr(`${stageName[f.key]}: ${f.now} ứng viên (${prev}: ${f.before})${f.conv != null ? `, chuyển đổi ${f.conv}%` : ""}. Các Job, lý do dừng và kênh liên quan sáng lên.`, `${stageName[f.key]}: ${f.now} candidates (${prev}: ${f.before})${f.conv != null ? `, ${f.conv}% conversion` : ""}. Related Jobs, stop reasons and channels light up.`);
              const worse = f.conv != null && f.convBefore != null && f.conv - f.convBefore <= -5;
              return <button type="button" key={f.key} {...bind(`f_${f.key}`, tags, text)} aria-pressed={pinned?.id === `f_${f.key}`} className={`${styles.fRow} ${lk(`f_${f.key}`, tags)}`}>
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

        <section {...bind("trend", ["trend", "hire", "close"], tr(`HC mở mới và số người hired theo tháng. Còn thiếu ${d.backlog} HC.`, `HC opened and hires per month. ${d.backlog} HC still open.`))} className={`${styles.panel} ${styles.clickPanel} ${lk("trend", ["trend", "hire", "close"])}`} aria-label={tr("HC mở và tuyển theo tháng", "HC opened and hired per month")} tabIndex={0}>
          <h2>{d.report.hires.now >= d.opened.now && d.opened.now + d.report.hires.now > 0
            ? tr(`Tuyển được ${d.report.hires.now} người, bằng hoặc hơn ${d.opened.now} HC mở mới · còn thiếu ${d.backlog} HC`, `${d.report.hires.now} hired vs ${d.opened.now} HC opened · ${d.backlog} HC still open`)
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
              <th scope="col" style={{ width: "16%" }}>Department · Section</th>
              <th scope="col" style={{ width: "18%" }}>{tr("Kẹt ở", "Stuck at")}</th>
              <th scope="col" className={styles.numCell} style={{ width: "9%" }}>{tr("Ngày đứng yên", "Idle days")}</th>
              <th scope="col" className={styles.numCell} style={{ width: "7%" }}>HC</th>
              <th scope="col" style={{ width: "22%" }}>{tr("Việc tiếp theo", "Next step")}{source !== "rule" && <Sparkles size={12} aria-label="AI" className={styles.aiMark}/>}</th>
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
                <td>{jobStep(s)}</td>
              </tr>;
            })}</tbody>
          </table></div> : <p className={styles.muted}>{tr("Không có Job nào cần chú ý.", "No Job needs attention.")}</p>}
        </section>

        <section className={styles.panel} aria-label={tr("Lý do dừng", "Stop reasons")}>
          {enoughReasons ? <>
            <h2>{tr(`"${stopName(d.stops[0].key, en)}" là lý do dừng số 1 (${d.stops[0].share}%)`, `"${stopName(d.stops[0].key, en)}" is the top stop reason (${d.stops[0].share}%)`)}</h2>
            <p className={styles.panelSub}>{tr(`${d.stopInfo.analysed} hồ sơ dừng có lý do · Δ = thay đổi tỷ trọng so với ${prev}`, `${d.stopInfo.analysed} stops with a reason · Δ = change in share vs ${prev}`)}</p>
            <div className={styles.stops}>{d.stops.slice(0, 6).map((s) => {
              const id = reasonTag(s.key), tags = [id, ...(s.stage ? [s.stage] : [])];
              const diff = s.before == null ? null : s.share - s.before;
              const text = tr(`${stopName(s.key, en)}: ${s.count} hồ sơ (${s.share}%)${s.stage ? `, thuộc bước ${stageName[s.stage]}` : ""}. Các Job có lý do này sáng lên.`, `${stopName(s.key, en)}: ${s.count} (${s.share}%)${s.stage ? `, at ${stageName[s.stage]}` : ""}. Jobs with this reason light up.`);
              return <button type="button" key={s.key} {...bind(id, tags, text)} aria-pressed={pinned?.id === id} className={`${styles.stop} ${lk(id, tags)}`}>
                <span className={styles.stopTop}><span>{stopName(s.key, en)}</span><span><b>{s.share}%</b> {diff != null && d.hasPrev && <em className={diff > 0 ? styles.bad : diff < 0 ? styles.good : styles.muted}>{diff > 0 ? "▲ " : diff < 0 ? "▼ " : ""}{signed(diff)}</em>}</span></span>
                <span className={styles.stopTrack}><b style={{ width: `${s.share}%` }}/></span>
              </button>;
            })}</div>
            {(d.stopInfo.filled > 0 || d.stopInfo.noReason > 0) && <p className={styles.note}>{tr(`Không tính: ${d.stopInfo.filled} hồ sơ đóng vì vị trí đã đủ người, ${d.stopInfo.noReason} hồ sơ chưa ghi lý do.`, `Not counted: ${d.stopInfo.filled} closed because the seat was filled, ${d.stopInfo.noReason} without a reason.`)}</p>}
          </> : <>
            <h2>{d.stopInfo.total ? tr("Chưa đủ lý do dừng để kết luận", "Not enough stop reasons to conclude") : tr("Chưa có hồ sơ dừng trong kỳ", "No stopped candidates this period")}</h2>
            <p className={styles.panelSub}>{tr(`${d.stopInfo.total} hồ sơ dừng trong kỳ, cần ít nhất 3 hồ sơ có lý do thật để phân tích`, `${d.stopInfo.total} stopped this period; at least 3 with a real reason are needed`)}</p>
            <div className={styles.stopStats}>
              <div><b>{d.stopInfo.rejected}</b><span>{tr("Bị loại", "Rejected")}</span></div>
              <div><b>{d.stopInfo.withdrew}</b><span>{tr("Ứng viên rút / từ chối offer", "Withdrew / declined")}</span></div>
              <div><b>{d.stopInfo.filled}</b><span>{tr("Đóng vì đã đủ người", "Closed, seat filled")}</span></div>
              <div><b>{d.stopInfo.noReason}</b><span>{tr("Chưa ghi lý do", "No reason recorded")}</span></div>
            </div>
            <p className={styles.note}>{tr("Khi loại hoặc đánh dấu ứng viên rút, hãy chọn lý do (lương, kỹ năng, nhận offer khác…) để dashboard chỉ ra được nguyên nhân.", "When rejecting or withdrawing a candidate, pick a reason (pay, skills, other offer…) so the dashboard can show causes.")}</p>
          </>}
        </section>
      </div>

      <section className={styles.panel} aria-label={tr("Kênh tuyển dụng", "Hiring channels")}>
        <h2>{best ? tr(`Kênh hiệu quả nhất: ${sourceName(best.source)}, ${best.hires.now} người được tuyển${best.conversion != null ? ` (${best.conversion}% ứng viên mới thành hired)` : ""}`, `Most effective channel: ${sourceName(best.source)}, ${best.hires.now} hired${best.conversion != null ? ` (${best.conversion}% of new candidates hired)` : ""}`) : tr("Kênh tuyển dụng: chưa có người được tuyển trong kỳ", "Hiring channels: no hires this period")}</h2>
        <p className={styles.panelSub}>{tr(`Nguồn ghi trên hồ sơ · Hiệu quả = hired ÷ ứng viên mới trong kỳ (cần ≥ 3 ứng viên) · Δ so với ${prev}`, `Source recorded on the application · Effectiveness = hired ÷ new candidates (needs ≥ 3) · Δ vs ${prev}`)}</p>
        {d.channels.length ? <div className={styles.scroll}><table className={styles.table}>
          <thead><tr>
            <th scope="col" style={{ width: "28%" }}>{tr("Kênh / nguồn", "Channel / source")}</th>
            <th scope="col" className={styles.numCell} style={{ width: "13%" }}>{tr("Ứng viên mới", "New")}</th>
            <th scope="col" className={styles.numCell} style={{ width: "9%" }}>Δ</th>
            <th scope="col" className={styles.numCell} style={{ width: "10%" }}>Hired</th>
            <th scope="col" className={styles.numCell} style={{ width: "9%" }}>Δ</th>
            <th scope="col" style={{ width: "31%" }}>{tr("Hiệu quả (hired / mới)", "Effectiveness (hired / new)")}</th>
          </tr></thead>
          <tbody>{d.channels.map((c) => {
            const id = `src:${c.source}`, tags = ["new", "hire", id];
            const text = tr(`${sourceName(c.source)}: ${c.newApplicants.now} ứng viên mới (${c.share}% tổng), ${c.hires.now} hired${c.conversion != null ? `, hiệu quả ${c.conversion}%` : ""}.`, `${sourceName(c.source)}: ${c.newApplicants.now} new (${c.share}%), ${c.hires.now} hired${c.conversion != null ? `, ${c.conversion}% effective` : ""}.`);
            const b = bind(id, tags, text);
            const delta = (x: { diff: number }) => (d.hasPrev ? <span className={x.diff > 0 ? styles.good : x.diff < 0 ? styles.bad : styles.muted}>{signed(x.diff)}</span> : <span className={styles.muted}>{dash}</span>);
            return <tr key={c.source} onMouseEnter={b.onMouseEnter} onMouseLeave={b.onMouseLeave} onClick={b.onClick} className={`${styles.clickRow} ${lk(id, tags)}`}>
              <th scope="row">{sourceName(c.source)}{best?.source === c.source && <span className={styles.badge}>{tr("Hiệu quả nhất", "Best")}</span>}</th>
              <td className={styles.numCell}>{c.newApplicants.now}</td>
              <td className={styles.numCell}>{delta(c.newApplicants)}</td>
              <td className={styles.numCell}><b>{c.hires.now}</b></td>
              <td className={styles.numCell}>{delta(c.hires)}</td>
              <td><span className={styles.convCell}><span className={styles.stopTrack}><b style={{ width: `${((c.conversion ?? 0) / maxConv) * 100}%` }}/></span><span>{c.conversion == null ? dash : `${c.conversion}%`}</span></span></td>
            </tr>;
          })}</tbody>
        </table></div> : <p className={styles.muted}>{tr("Chưa có ứng viên mới trong kỳ.", "No new candidates this period.")}</p>}
      </section>

      <p className={styles.note}>{tr(
        `Cách đọc: đậm = kỳ hiện tại, xám/viền = ${prev} (cùng số ngày đã trôi qua). ▲▼ xanh = tốt hơn, đỏ = xấu hơn. Đếm giống Pipeline › Theo tuần. HC đã lấp = hired + đã nhận offer. Time-to-Fill = ngày hired − ngày duyệt Job. Số ngày để đóng Job = ngày đóng − ngày duyệt, Job đóng vì đã tuyển được người. Số liệu luôn do ATS tính; AI chỉ viết lời.`,
        `How to read: solid = current period, grey/outline = ${prev} (same elapsed days). ▲▼ green = better, red = worse. Same counting as Pipeline › Weekly. Filled HC = hired + offer accepted. Time to fill = hire date − Job approval date. Time to close = close date − approval date, Jobs closed with a hire. Numbers are always computed by the ATS; AI only writes the words.`)}</p>
    </>;
  }
}
