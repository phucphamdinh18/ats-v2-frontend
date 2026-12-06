"use client";
import { FileSpreadsheet } from "lucide-react";
import { domains, isDriveUrl, skillClassifications, talentScarcities, type JobExcelFields } from "@/lib/job-report-fields";
import { useLanguage } from "./language";

/** Job columns from the Excel recruitment report, shared by the create and edit forms. */
export default function JobExcelFieldset({ value, onChange, disabled, fieldsClass, wideClass }: {
  value: JobExcelFields;
  onChange: <K extends keyof JobExcelFields>(key: K, value: JobExcelFields[K]) => void;
  disabled?: boolean;
  fieldsClass?: string;
  wideClass?: string;
}) {
  const { locale } = useLanguage(), en = locale === "en", tr = (vi: string, english: string) => (en ? english : vi);
  const unset = tr("Chưa thiết lập", "Not set");
  const text = (key: keyof JobExcelFields) => (e: { target: { value: string } }) => onChange(key, e.target.value || null);
  const driveOk = isDriveUrl(value.sr_drive_url);
  return (
    <fieldset disabled={disabled}>
      <legend><FileSpreadsheet size={17} />{tr("Thông tin báo cáo tuyển dụng", "Recruitment report details")}</legend>
      <div className={fieldsClass}>
        <label>Group<input maxLength={120} placeholder="MS/EDA-XC1" value={value.hiring_group || ""} onChange={text("hiring_group")} /></label>
        <label>{tr("Kinh nghiệm (năm)", "YoE (years)")}<input maxLength={20} placeholder="3+" value={value.years_of_experience || ""} onChange={text("years_of_experience")} /></label>
        <label>{tr("Ngày onboard dự kiến", "Expected OB date")}<input type="date" value={value.expected_onboard_date || ""} onChange={text("expected_onboard_date")} /></label>
        <label>Domain<select value={value.domain || ""} onChange={text("domain")}><option value="">{unset}</option>{domains.map((v) => <option key={v}>{v}</option>)}</select></label>
        <label>{tr("Kỹ năng (Skill name)", "Skill name")}<input maxLength={180} placeholder="EMB Dev (EN)" value={value.skill_name || ""} onChange={text("skill_name")} /></label>
        <label>Skill classification<select value={value.skill_classification || ""} onChange={text("skill_classification")}><option value="">{unset}</option>{skillClassifications.map((v) => <option key={v}>{v}</option>)}</select></label>
        <label>{tr("Độ khan hiếm", "Talent scarcity")}<select value={value.talent_scarcity || ""} onChange={text("talent_scarcity")}><option value="">{unset}</option>{talentScarcities.map((v) => <option key={v}>{v}</option>)}</select></label>
        <label className={wideClass}>{tr("Link SR (Google Drive)", "SR link (Google Drive)")}
          <input type="url" maxLength={500} placeholder="https://drive.google.com/…" value={value.sr_drive_url || ""} onChange={text("sr_drive_url")}
            aria-invalid={!driveOk} pattern="https://(drive|docs)\.google\.com/.*" title={tr("Chỉ nhận link Google Drive", "Google Drive links only")} />
          {!driveOk && <small role="alert">{tr("Chỉ nhận link Google Drive (drive.google.com hoặc docs.google.com).", "Only Google Drive links (drive.google.com or docs.google.com).")}</small>}
        </label>
        <label className={wideClass}>{tr("Ghi chú (Remarks)", "Remarks")}<textarea maxLength={1000} rows={3} value={value.remarks || ""} onChange={text("remarks")} /></label>
      </div>
    </fieldset>
  );
}
