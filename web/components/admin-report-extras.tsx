"use client";
import type { AdminOverview } from "@/lib/admin-overview";
import styles from "./admin-report.module.css";

const SLOW_DAYS = 3;
const dash = "—";

/**
 * Admin-only part of the recruitment report: workload per TA, approval wait per approver, HC per Hiring Manager.
 * Same period as the report above. Data from ats_admin_overview (Admin only).
 */
export default function AdminReportExtras({ data, error, en, ta, hm }: { data: AdminOverview | null; error: string; en: boolean; ta: string; hm: string }) {
  const tr = (vi: string, e: string) => (en ? e : vi);
  if (error) return <div className={styles.wrap}><p role="alert" className={styles.error}>{error}</p></div>;
  if (!data) return <div className={styles.wrap}><p className={styles.empty} role="status">{tr("Đang tải phần của Admin…", "Loading the Admin section…")}</p></div>;
  const tas = data.tas.filter((r) => ta === "ALL" || r.user_id === ta);
  const hms = data.hms.filter((r) => hm === "ALL" || r.user_id === hm);
  const t = data.totals;
  const maxWait = Math.max(SLOW_DAYS * 2, ...data.approvers.map((a) => Math.max(a.avg_wait_days ?? 0, a.oldest_pending_days ?? 0)));
  const num = (v: number | null | undefined) => (v == null ? dash : String(v));
  return <div className={styles.wrap}>
    <section className={styles.panel} aria-label={tr("Theo người phụ trách", "By recruiter")}>
      <h2>{tr("Theo người phụ trách", "By recruiter")}<span className={styles.badge}>ADMIN</span></h2>
      <p className={styles.sub}>{tr("Khối lượng và chỗ tắc của từng TA. Job có nhiều TA được tính cho mỗi TA, dòng Tổng đếm mỗi Job một lần.", "Workload and bottlenecks per TA. A Job with several TAs counts for each; the Total row counts each Job once.")}</p>
      {!tas.length ? <p className={styles.empty}>{tr("Chưa có TA được gán vào Job.", "No TA is assigned to a Job yet.")}</p> : <div className={styles.scroll}><table className={styles.table}>
        <thead><tr>
          <th>TA</th><th>{tr("Job phụ trách", "Jobs")}</th><th>{tr("TA chính", "Primary")}</th><th>{tr("HC còn thiếu", "HC open")}</th>
          <th>{tr("Ứng viên đang xử lý", "In progress")}</th><th>{tr("Chờ sàng lọc > 3 ngày", "Unscreened > 3 days")}</th>
          <th>{tr("Phỏng vấn kỳ này", "Interviews")}</th><th>{tr("Offer kỳ này", "Offers")}</th><th>{tr("Hired kỳ này", "Hired")}</th><th>{tr("Ngày tuyển TB", "Avg days to hire")}</th>
        </tr></thead>
        <tbody>
          {tas.map((r) => <tr key={r.user_id}>
            <td><b>{r.name || dash}</b></td><td>{r.jobs}</td><td>{r.primary_jobs}</td><td>{r.gap}</td><td>{r.active}</td>
            <td className={r.late_screen ? styles.bad : undefined}>{r.late_screen}</td>
            <td>{r.interviews}</td><td>{r.offers}</td><td>{r.hired}</td><td>{num(r.days_to_hire)}</td>
          </tr>)}
          {ta === "ALL" && <tr className={styles.total}>
            <td>{tr("Tổng", "Total")}</td><td>{t.jobs}</td><td>{dash}</td><td>{t.gap}</td><td>{t.active}</td>
            <td className={t.late_screen ? styles.bad : undefined}>{t.late_screen}</td>
            <td>{t.interviews}</td><td>{t.offers}</td><td>{t.hired}</td><td>{num(t.days_to_hire)}</td>
          </tr>}
        </tbody>
      </table></div>}
    </section>

    <div className={styles.grid}>
      <section className={styles.panel} aria-label={tr("Thời gian chờ duyệt", "Approval wait")}>
        <h2>{tr("Thời gian chờ duyệt", "Approval wait")}<span className={styles.badge}>ADMIN</span></h2>
        <p className={styles.sub}>{tr("Trung bình từ lúc gửi đến lúc duyệt trong kỳ, và yêu cầu đang chờ.", "Average time from request to decision in the period, plus pending requests.")}</p>
        {!data.approvers.length && <p className={styles.empty}>{tr("Chưa có yêu cầu duyệt trong kỳ.", "No approval requests in this period.")}</p>}
        {data.approvers.map((a) => {
          const wait = Math.max(a.avg_wait_days ?? 0, a.oldest_pending_days ?? 0);
          const slow = wait > SLOW_DAYS;
          return <div key={`${a.user_id}-${a.kind}`} className={styles.row}>
            <div className={styles.rowTop}>
              <b>{a.name || dash} · {a.kind === "OFFER" ? "Offer" : "Job"}</b>
              <span>{tr(`TB ${num(a.avg_wait_days)} ngày · ${a.decided} đã duyệt`, `Avg ${num(a.avg_wait_days)} days · ${a.decided} decided`)}{a.pending ? tr(` · ${a.pending} đang chờ (${a.oldest_pending_days ?? 0} ngày)`, ` · ${a.pending} pending (${a.oldest_pending_days ?? 0} days)`) : ""}</span>
            </div>
            <div className={styles.track}><i className={slow ? styles.slow : undefined} style={{ width: `${Math.max(2, (wait / maxWait) * 100)}%` }}/></div>
          </div>;
        })}
        <p className={styles.note}>{tr(`Đỏ: quá ${SLOW_DAYS} ngày. Admin nhắc, không duyệt thay.`, `Red: over ${SLOW_DAYS} days. Admin follows up and does not approve on behalf.`)}</p>
      </section>

      <section className={styles.panel} aria-label={tr("Theo Hiring Manager", "By Hiring Manager")}>
        <h2>{tr("Theo Hiring Manager", "By Hiring Manager")}<span className={styles.badge}>ADMIN</span></h2>
        <p className={styles.sub}>{tr("HC của Job đang tuyển và feedback phỏng vấn còn nợ.", "HC on live Jobs and interview feedback still owed.")}</p>
        {!hms.length ? <p className={styles.empty}>{tr("Chưa có Hiring Manager được gán trong Nhóm & Quyền của Job.", "No Hiring Manager is assigned in a Job's Team & Access yet.")}</p> : <div className={styles.scroll}><table className={styles.table} style={{ minWidth: 420 }}>
          <thead><tr><th>Hiring Manager</th><th>Job</th><th>HC</th><th>{tr("Còn thiếu", "Open")}</th><th>{tr("Chờ onboard", "Waiting")}</th><th>{tr("Feedback trễ", "Late feedback")}</th></tr></thead>
          <tbody>{hms.map((r) => <tr key={r.user_id}>
            <td><b>{r.name || dash}</b></td><td>{r.jobs}</td><td>{r.hc}</td><td>{r.gap}</td><td>{r.waiting}</td>
            <td className={r.late_feedback ? styles.bad : undefined}>{r.late_feedback}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
    </div>
  </div>;
}
