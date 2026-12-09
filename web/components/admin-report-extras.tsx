"use client";
import type { AdminOverview } from "@/lib/admin-overview";
import styles from "./admin-report.module.css";

const dash = "—";

/**
 * Admin-only part of the recruitment report: workload per TA and HC per Hiring Manager.
 * Approval wait stays on Admin Home only: it is follow-up work, not a hiring result (Peter, 2026-12-09).
 * Same period as the report above. Data from ats_admin_overview (Admin only).
 */
export default function AdminReportExtras({ data, error, en, ta, hm }: { data: AdminOverview | null; error: string; en: boolean; ta: string; hm: string }) {
  const tr = (vi: string, e: string) => (en ? e : vi);
  if (error) return <div className={styles.wrap}><p role="alert" className={styles.error}>{error}</p></div>;
  if (!data) return <div className={styles.wrap}><p className={styles.empty} role="status">{tr("Đang tải phần của Admin…", "Loading the Admin section…")}</p></div>;
  const tas = data.tas.filter((r) => ta === "ALL" || r.user_id === ta);
  const hms = data.hms.filter((r) => hm === "ALL" || r.user_id === hm);
  const t = data.totals;
  const num = (v: number | null | undefined) => (v == null ? dash : String(v));
  return <div className={styles.wrap}>
    <section className={styles.panel} aria-label={tr("Theo người phụ trách", "By recruiter")}>
      <h2>{tr("Theo người phụ trách", "By recruiter")}<span className={styles.badge}>ADMIN</span></h2>
      <p className={styles.sub}>{tr("Khối lượng và chỗ tắc của từng TA. Job có nhiều TA được tính cho mỗi TA, dòng Tổng đếm mỗi Job một lần.", "Workload and bottlenecks per TA. A Job with several TAs counts for each; the Total row counts each Job once.")}</p>
      {!tas.length ? <p className={styles.empty}>{tr("Chưa có TA được gán vào Job.", "No TA is assigned to a Job yet.")}</p> : <div className={styles.scroll}><table className={styles.table}>
        <thead><tr>
          <th>TA</th><th>{tr("Job đang tuyển", "Live Jobs")}</th><th>{tr("HC còn thiếu", "HC open")}</th>
          <th>{tr("Ứng viên đang xử lý", "In progress")}</th><th>{tr("Chờ sàng lọc > 3 ngày", "Unscreened > 3 days")}</th>
          <th>{tr("Phỏng vấn kỳ này", "Interviews")}</th><th>{tr("Offer kỳ này", "Offers")}</th><th>{tr("Hired kỳ này", "Hired")}</th><th>{tr("Ngày tuyển TB", "Avg days to hire")}</th>
        </tr></thead>
        <tbody>
          {tas.map((r) => <tr key={r.user_id}>
            <td><b>{r.name || dash}</b></td><td>{r.jobs}</td><td>{r.gap}</td><td>{r.active}</td>
            <td className={r.late_screen ? styles.bad : undefined}>{r.late_screen}</td>
            <td>{r.interviews}</td><td>{r.offers}</td><td>{r.hired}</td><td>{num(r.days_to_hire)}</td>
          </tr>)}
          {ta === "ALL" && <tr className={styles.total}>
            <td>{tr("Tổng", "Total")}</td><td>{t.jobs}</td><td>{t.gap}</td><td>{t.active}</td>
            <td className={t.late_screen ? styles.bad : undefined}>{t.late_screen}</td>
            <td>{t.interviews}</td><td>{t.offers}</td><td>{t.hired}</td><td>{num(t.days_to_hire)}</td>
          </tr>}
        </tbody>
      </table></div>}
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
  </div>;
}
