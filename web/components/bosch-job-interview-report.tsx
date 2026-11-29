"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/supabase";
import { getJobInterviewFeedbackReport, type JobInterviewFeedbackReport } from "@/lib/interviews";
import { useLanguage } from "./language";
import styles from "./bosch-v2-interview-report.module.css";

type Props = { jobId: string; view: "feedback" | "analysis"; onAccessLost: () => void };
const initialPeriod = "WEEK" as const;

function shortDate(value: string, locale: "vi" | "en", period: "WEEK" | "MONTH") {
  const date = new Date(`${value}T12:00:00`);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", period === "WEEK"
    ? { day: "2-digit", month: "short" }
    : { month: "short", year: "2-digit" }).format(date);
}

function recommendationLabel(value: string, en: boolean) {
  return ({ STRONG_YES: en ? "Strong yes" : "Rất phù hợp", YES: en ? "Yes" : "Phù hợp", NO: en ? "No" : "Không phù hợp", STRONG_NO: en ? "Strong no" : "Không phù hợp" } as Record<string, string>)[value] || value;
}

export default function BoschJobInterviewReport({ jobId, view, onAccessLost }: Props) {
  const { locale } = useLanguage();
  const en = locale === "en";
  const [period, setPeriod] = useState<"WEEK" | "MONTH">(initialPeriod);
  const [report, setReport] = useState<JobInterviewFeedbackReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setReport(await getJobInterviewFeedbackReport(jobId, period)); }
    catch (cause) {
      setReport(null);
      setError(cause instanceof Error ? cause.message : (en ? "Could not load interview report." : "Không tải được báo cáo phỏng vấn."));
      if (cause instanceof ApiError && cause.status === 401) onAccessLost();
    } finally { setLoading(false); }
  }, [jobId, period, refreshKey, en, onAccessLost]);
  useEffect(() => { void load(); }, [load]);

  const periodLabel = (date: string) => shortDate(date, locale, period);
  const totals = report?.totals;
  const maxBucket = Math.max(1, ...(report?.buckets.map((bucket) => bucket.interview_count) || [0]));
  const metricCards = totals ? [
    [en ? "Completed interviews" : "Interview hoàn tất", totals.interview_count],
    [en ? "Passed" : "Pass", totals.pass_count],
    [en ? "Failed" : "Failed", totals.failed_count],
    [en ? "Mixed feedback" : "Feedback trái chiều", totals.mixed_count],
    [en ? "Awaiting feedback" : "Chờ feedback", totals.awaiting_feedback_count],
  ] as const : [];

  return <section className={styles.report} aria-label={view === "feedback" ? (en ? "Interview feedback" : "Feedback phỏng vấn") : (en ? "Interview analysis" : "Phân tích phỏng vấn")}>
    <header className={styles.header}>
      <div><h2>{view === "feedback" ? (en ? "Interview feedback" : "Feedback phỏng vấn") : (en ? "Interview analysis" : "Phân tích phỏng vấn")}</h2>
        <p>{view === "feedback" ? (en ? "Review feedback submitted by interviewers for this Job." : "Xem feedback interviewer đã gửi cho Job này.") : (en ? "A compact weekly or monthly report based on completed interviews." : "Báo cáo gọn theo tuần hoặc tháng, dựa trên các interview đã hoàn tất.")}</p></div>
      <div className={styles.controls}>
        <div className={styles.period} role="group" aria-label={en ? "Report period" : "Khoảng thời gian báo cáo"}>
          <button type="button" aria-pressed={period === "WEEK"} onClick={() => setPeriod("WEEK")}>{en ? "Weekly" : "Theo tuần"}</button>
          <button type="button" aria-pressed={period === "MONTH"} onClick={() => setPeriod("MONTH")}>{en ? "Monthly" : "Theo tháng"}</button>
        </div>
        <button type="button" className={styles.refresh} disabled={loading} onClick={() => setRefreshKey((key) => key + 1)}>{loading ? (en ? "Loading…" : "Đang tải…") : (en ? "Refresh" : "Làm mới")}</button>
      </div>
    </header>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {loading && <p role="status" className={styles.empty}>{en ? "Loading interview report…" : "Đang tải báo cáo phỏng vấn…"}</p>}
    {!loading && report && view === "analysis" && <>
      <div className={styles.metrics}>{metricCards.map(([label, value]) => <article key={label}><span>{label}</span><strong>{value}</strong></article>)}</div>
      <section className={styles.chart} aria-label={en ? "Interview results over time" : "Kết quả phỏng vấn theo thời gian"}>
        <h3>{en ? "Results by period" : "Kết quả theo kỳ"}</h3>
        <div className={styles.legend}><span><i className={styles.pass}/>Pass</span><span><i className={styles.failed}/>{en ? "Failed" : "Failed"}</span><span><i className={styles.mixed}/>{en ? "Mixed" : "Trái chiều"}</span><span><i className={styles.pending}/>{en ? "Awaiting" : "Chờ feedback"}</span></div>
        <div className={styles.bars}>
          {report.buckets.map((bucket) => <div className={styles.barColumn} key={bucket.period_start} title={`${periodLabel(bucket.period_start)}: ${bucket.interview_count} ${en ? "interviews" : "interview"}`}>
            <div className={styles.bar} style={{ height: `${Math.max(bucket.interview_count ? 8 : 2, bucket.interview_count / maxBucket * 112)}px` }}>
              {bucket.interview_count > 0 && <>
                {!!bucket.pass_count && <i className={styles.pass} style={{ flexGrow: bucket.pass_count }} />}
                {!!bucket.failed_count && <i className={styles.failed} style={{ flexGrow: bucket.failed_count }} />}
                {!!bucket.mixed_count && <i className={styles.mixed} style={{ flexGrow: bucket.mixed_count }} />}
                {!!bucket.awaiting_feedback_count && <i className={styles.pending} style={{ flexGrow: bucket.awaiting_feedback_count }} />}
              </>}
            </div><span>{periodLabel(bucket.period_start)}</span><small>{bucket.interview_count}</small>
          </div>)}
        </div>
      </section>
      <p className={styles.note}>{en
        ? "Each completed interview is counted once. Only positive recommendations = Pass; only negative = Failed; a mix = Mixed; no submitted feedback = Awaiting. Periods use the interview start date in Vietnam time."
        : "Mỗi interview hoàn tất chỉ tính một lần. Chỉ có đề xuất tích cực = Pass; chỉ có đề xuất tiêu cực = Failed; có cả hai = Trái chiều; chưa có feedback = Đang chờ. Kỳ được tính theo ngày bắt đầu interview, giờ Việt Nam."}</p>
    </>}
    {!loading && report && view === "feedback" && <>
      <div className={styles.feedbackSummary}><strong>{report.feedback.length}</strong><span>{en ? "submitted feedback entries" : "feedback đã gửi"}</span><span>{en ? "Completed interviews in selected range" : "Khoảng đã chọn chỉ gồm interview hoàn tất"}: {report.totals.interview_count}</span></div>
      {report.feedback.length ? <div className={styles.tableScroll}><table><thead><tr><th>{en ? "Candidate" : "Ứng viên"}</th><th>{en ? "Interview date" : "Ngày phỏng vấn"}</th><th>{en ? "Interviewer" : "Interviewer"}</th><th>{en ? "Score" : "Điểm"}</th><th>{en ? "Recommendation" : "Đề xuất"}</th><th>{en ? "Summary" : "Nhận xét"}</th></tr></thead>
        <tbody>{report.feedback.map((row) => <tr key={row.id}><td><strong>{row.candidate_name}</strong><small>{row.job_title} · {row.interview_type}</small></td><td>{new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(row.starts_at))}</td><td>{row.interviewer_name}</td><td>{row.score}/5</td><td>{recommendationLabel(row.recommendation, en)}</td><td>{row.summary || row.strengths || row.concerns || "—"}</td></tr>)}</tbody>
      </table></div> : <p className={styles.empty}>{en ? "No submitted feedback in this period yet." : "Chưa có feedback nào được gửi trong khoảng thời gian này."}</p>}
    </>}
  </section>;
}
