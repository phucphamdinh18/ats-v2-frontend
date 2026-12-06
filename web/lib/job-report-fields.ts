/**
 * Job columns from the "2026 Recruitment Report" workbook (Index sheet droplists).
 * Dependency-free so forms, the report and tests can share it.
 */
export const domains = ["IT-software", "EMB", "SAP", "Mechanical & Hardware", "Non-tech", "Semiconductor"] as const;
export const skillClassifications = ["Tech EN", "Tech DL", "Non-tech EN", "Non-tech DL"] as const;
export const talentScarcities = ["Common", "Niche"] as const;
export const targetLevels = ["Intern", "L49", "L50", "L51", "L52", "L53", "L54", "SL1", "SL1+", "SL2", "SL2+"] as const;
export const locations = ["HCM", "Hanoi", "HCM/Hanoi"] as const;
export const newJoinerChannels = [
  "Job portal", "Passive candidate", "Internal referral", "Employer branding", "Executive search", "Intern-conversion",
  "Subleasing-conversion", "Applied directly via email", "Normal IJR", "Org re-assignment", "Others",
] as const;
/** Guidelines 5: Internal mobility must use one of these channels. */
export const internalMobilityChannels = ["Normal IJR", "Org re-assignment"] as const;
/** Excel Position Type droplist ↔ ATS request_type. */
export const positionTypes = [["NEW", "New Hire"], ["REPLACEMENT", "Replacement"], ["INTERNSHIP", "Internship"]] as const;
export function positionTypeLabel(value: string | null | undefined): string | null {
  return positionTypes.find(([key]) => key === value)?.[1] ?? null;
}

export type JobExcelFields = {
  hiring_group: string | null;
  sr_drive_url: string | null;
  years_of_experience: string | null;
  expected_onboard_date: string | null;
  domain: string | null;
  skill_name: string | null;
  skill_classification: string | null;
  talent_scarcity: string | null;
  remarks: string | null;
  target_level: string | null;
  new_joiner_channel: string | null;
  hrl_ta_partner: string | null;
  hiring_manager_name: string | null;
};
export const jobExcelKeys: (keyof JobExcelFields)[] = [
  "hiring_group", "sr_drive_url", "years_of_experience", "expected_onboard_date",
  "domain", "skill_name", "skill_classification", "talent_scarcity", "remarks", "target_level", "new_joiner_channel", "hrl_ta_partner", "hiring_manager_name",
];
export const emptyJobExcelFields: JobExcelFields = {
  hiring_group: null, sr_drive_url: null, years_of_experience: null, expected_onboard_date: null,
  domain: null, skill_name: null, skill_classification: null, talent_scarcity: null, remarks: null, target_level: null, new_joiner_channel: null, hrl_ta_partner: null, hiring_manager_name: null,
};
export function pickJobExcelFields(source: Partial<Record<keyof JobExcelFields, string | null | undefined>>): JobExcelFields {
  const out = { ...emptyJobExcelFields };
  for (const key of jobExcelKeys) out[key] = source[key] ?? null;
  return out;
}
/** SR documents live in Google Drive; the database accepts only drive/docs.google.com links. */
export function isDriveUrl(value: string | null | undefined): boolean {
  return !value || /^https:\/\/(drive|docs)\.google\.com\//.test(value.trim());
}
