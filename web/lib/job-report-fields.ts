/**
 * Job columns from the "2026 Recruitment Report" workbook (Index sheet droplists).
 * Dependency-free so forms, the report and tests can share it.
 */
export const domains = ["IT-software", "EMB", "SAP", "Mechanical & Hardware", "Non-tech", "Semiconductor"] as const;
export const skillClassifications = ["Tech EN", "Tech DL", "Non-tech EN", "Non-tech DL"] as const;
export const talentScarcities = ["Common", "Niche"] as const;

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
};
export const jobExcelKeys: (keyof JobExcelFields)[] = [
  "hiring_group", "sr_drive_url", "years_of_experience", "expected_onboard_date",
  "domain", "skill_name", "skill_classification", "talent_scarcity", "remarks",
];
export const emptyJobExcelFields: JobExcelFields = {
  hiring_group: null, sr_drive_url: null, years_of_experience: null, expected_onboard_date: null,
  domain: null, skill_name: null, skill_classification: null, talent_scarcity: null, remarks: null,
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
