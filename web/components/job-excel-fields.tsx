"use client";
import { useEffect } from "react";
import { FileSpreadsheet } from "lucide-react";
import { domains, internalMobilityChannels, isDriveUrl, newJoinerChannels, skillClassifications, talentScarcities, targetLevels, type JobExcelFields } from "@/lib/job-report-fields";
import { OptionList, useJobFieldOptions } from "@/lib/job-field-options";
import { useLanguage } from "./language";

/** Job columns from the Excel recruitment report, shared by the create and edit forms. */
export default function JobExcelFieldset({ value, onChange, disabled, fieldsClass, wideClass, model }: {
  value: JobExcelFields;
  onChange: <K extends keyof JobExcelFields>(key: K, value: JobExcelFields[K]) => void;
  disabled?: boolean;
  fieldsClass?: string;
  wideClass?: string;
  /** Talent supply model of the Job, for the Guidelines rules. */
  model?: string | null;
}) {
  const { locale } = useLanguage(), en = locale === "en", tr = (vi: string, english: string) => (en ? english : vi);
  const unset = tr("Chưa thiết lập", "Not set");
  const text = (key: keyof JobExcelFields) => (e: { target: { value: string } }) => onChange(key, e.target.value || null);
  const options = useJobFieldOptions();
  const driveOk = isDriveUrl(value.sr_drive_url);
  const internIntake = model === "INTERN_INTAKE", mobility = model === "INTERNAL_MOBILITY";
  const channels: readonly string[] = mobility ? internalMobilityChannels : newJoinerChannels;
  // Guidelines 6: Intern Intake → target level must be Intern. Guidelines 5: Internal mobility → Normal IJR / Org re-assignment.
  useEffect(() => {
    if (disabled) return;
    if (internIntake && value.target_level !== "Intern") onChange("target_level", "Intern");
    if (mobility && value.new_joiner_channel && !(internalMobilityChannels as readonly string[]).includes(value.new_joiner_channel)) onChange("new_joiner_channel", null);
  }, [disabled, internIntake, mobility, value.target_level, value.new_joiner_channel, onChange]);
  return (
    <fieldset disabled={disabled}>
      <legend><FileSpreadsheet size={17} />{tr("Thông tin báo cáo tuyển dụng", "Recruitment report details")}</legend>
      <div className={fieldsClass}>
        <label>Target level<select value={value.target_level || ""} onChange={text("target_level")} disabled={internIntake}>
          {!internIntake && <option value="">{unset}</option>}{targetLevels.map((v) => <option key={v}>{v}</option>)}</select>
          {internIntake && <small>{tr("Intern Intake bắt buộc level Intern.", "Intern Intake requires level Intern.")}</small>}</label>
        <label>HRL-TA Partner<input readOnly value={value.hrl_ta_partner || ""} placeholder={tr("Tự lấy từ Nhóm & Quyền", "From Team & Access")} />
          <small>{tr("Gán TA chính ở tab Nhóm & Quyền của Job.", "Assign the primary TA in the Job's Team & Access tab.")}</small></label>
        <label>Hiring Manager<input readOnly value={value.hiring_manager_name || ""} placeholder={tr("Tự lấy từ Nhóm & Quyền", "From Team & Access")} />
          <small>{tr("Gán Hiring Manager ở tab Nhóm & Quyền của Job.", "Assign the Hiring Manager in the Job's Team & Access tab.")}</small></label>
        <label>Group<input maxLength={120} list="ats-opt-group" placeholder={tr("Chọn hoặc nhập", "Choose or type")} value={value.hiring_group || ""} onChange={text("hiring_group")} />
          <OptionList id="ats-opt-group" values={options.hiring_group} /></label>
        <label>{tr("Kinh nghiệm (năm)", "YoE (years)")}<input maxLength={20} list="ats-opt-yoe" placeholder="3+" value={value.years_of_experience || ""} onChange={text("years_of_experience")} />
          <OptionList id="ats-opt-yoe" values={options.years_of_experience} /></label>
        <label>{tr("Ngày onboard dự kiến", "Expected OB date")}<input type="date" value={value.expected_onboard_date || ""} onChange={text("expected_onboard_date")} /></label>
        <label>Domain<select value={value.domain || ""} onChange={text("domain")}><option value="">{unset}</option>{domains.map((v) => <option key={v}>{v}</option>)}</select></label>
        <label>{tr("Kỹ năng (Skill name)", "Skill name")}<input maxLength={180} list="ats-opt-skill" placeholder={tr("Chọn hoặc nhập", "Choose or type")} value={value.skill_name || ""} onChange={text("skill_name")} />
          <OptionList id="ats-opt-skill" values={options.skill_name} /></label>
        <label>Skill classification<select title={tr("Để trống: tự điền theo danh mục skill", "Leave empty to fill from the skill catalog")} value={value.skill_classification || ""} onChange={text("skill_classification")}><option value="">{unset}</option>{skillClassifications.map((v) => <option key={v}>{v}</option>)}</select>
          <small>{tr("Để trống: tự điền theo skill đã dùng trước đó.", "Leave empty: filled from earlier Jobs with this skill.")}</small></label>
        <label>{tr("Độ khan hiếm", "Talent scarcity")}<select value={value.talent_scarcity || ""} onChange={text("talent_scarcity")}><option value="">{unset}</option>{talentScarcities.map((v) => <option key={v}>{v}</option>)}</select></label>
        {mobility ? <label>{tr("Kênh tuyển người mới", "New Joiner channel")}<select value={value.new_joiner_channel || ""} onChange={text("new_joiner_channel")}>
          <option value="">{unset}</option>{channels.map((v) => <option key={v}>{v}</option>)}</select>
          <small>{tr("Internal mobility: chọn Normal IJR hoặc Org re-assignment.", "Internal mobility: choose Normal IJR or Org re-assignment.")}</small></label>
          : <label>{tr("Kênh tuyển người mới", "New Joiner channel")}<input readOnly value={value.new_joiner_channel || ""} placeholder={tr("Tự điền khi có người được tuyển", "Filled when someone is hired")} />
          <small>{tr("Lấy theo nguồn của hồ sơ được tuyển.", "Taken from the hired application's source.")}</small></label>}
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
