import { ArrowLeft, CalendarDays, Layers3, MapPin, Target, UserRound } from "lucide-react";
import type { ReactNode, Ref } from "react";
import type { Job } from "@/lib/policy";
import styles from "./application-details.module.css";

export default function ApplicationDetailsHeader({ name, job, stage, stageStyle, en, headingRef, onBack, actions }: {
  name: string;
  job: Job;
  stage: string;
  stageStyle: string;
  en: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  onBack: () => void;
  actions: ReactNode;
}) {
  const date = job.req_date ? new Date(job.req_date) : null;
  const req = date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(en ? "en-GB" : "vi-VN", { dateStyle: "medium", timeZone: "UTC" }).format(date)
    : null;
  const metadata = [
    { key: "location", icon: MapPin, value: job.location },
    { key: "department", icon: Layers3, value: job.business_unit },
    { key: "requisition", icon: CalendarDays, value: req && `${en ? "Req" : "Ngày Req"}: ${req}` },
    { key: "sla", icon: Target, value: job.sla_target_workdays == null
      ? null : `${en ? "SLA target" : "Mục tiêu SLA"}: ${job.sla_target_workdays} ${en ? "workdays" : "ngày làm việc"}` },
  ].filter(({ value }) => Boolean(value));

  return <header className={styles.header}>
    <p className={styles.breadcrumb}>Jobs <span aria-hidden="true">/</span> {job.title} <span aria-hidden="true">/</span> {en ? "Application Details" : "Chi tiết hồ sơ"}</p>
    <div className={styles.headerRow}>
      <div className={styles.identity}>
        <span className={styles.avatar} aria-hidden="true"><UserRound size={27}/></span>
        <div className={styles.identityText}>
          <h1 ref={headingRef} tabIndex={-1}>{name}</h1>
          <div className={styles.jobLine}><strong>{job.title}</strong><span className={stageStyle}>{stage}</span></div>
          {metadata.length > 0 && <ul className={styles.jobMetadata} role="list" aria-label={en ? "Job information" : "Thông tin Job"}>
            {metadata.map(({ key, icon: Icon, value }) => <li key={key}>
              <Icon size={16} aria-hidden="true"/><span>{value}</span>
            </li>)}
          </ul>}
        </div>
      </div>
      <div className={styles.headerActions}>
        <button type="button" className={styles.outline} onClick={onBack}><ArrowLeft size={17} aria-hidden="true"/>
          {en ? "Back to Pipeline" : "Quay lại Pipeline"}
        </button>
        {actions}
      </div>
    </div>
  </header>;
}
