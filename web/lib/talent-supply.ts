/** Talent supply models used by the weekly recruitment report. */
export const talentSupplyModels = [
  ["HIRING", "Hiring"], ["INTERN_INTAKE", "Intern Intake"], ["INTERNAL_MOBILITY", "Internal Mobility"],
  ["SUB_LEASING", "Sub-leasing"], ["INTERN_CONVERSION", "Intern Conversion"],
] as const;
export function talentSupplyLabel(value: string | null | undefined): string | null {
  return talentSupplyModels.find(([key]) => key === value)?.[1] ?? null;
}
