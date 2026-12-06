"use client";
import { useEffect, useState } from "react";
import { getClient } from "./supabase";

/**
 * Dropdown values for Job fields, seeded on Supabase from the Excel workbook (Index sheet and
 * values used in the report). Kept in the database, not in this public repo, because they hold
 * org units and people's names. Fields stay free text: a new value can still be typed.
 */
export type JobOptionField =
  | "section" | "business_unit" | "hiring_group" | "location" | "skill_name"
  | "years_of_experience" | "hrl_ta_partner" | "hiring_manager_name";
export type JobFieldOptions = Partial<Record<JobOptionField, string[]>>;

const fallback: JobFieldOptions = { location: ["HCM", "Hanoi", "HCM/Hanoi"] };
let cache: Promise<JobFieldOptions> | null = null;

export function loadJobFieldOptions(): Promise<JobFieldOptions> {
  cache ??= (async () => {
    const out: JobFieldOptions = {};
    for (let offset = 0; offset < 10000; offset += 1000) {
      const { data, error } = await getClient().from("job_field_options")
        .select("field,value,sort").order("field").order("sort").order("value").range(offset, offset + 999);
      if (error) throw error;
      for (const row of (data || []) as { field: JobOptionField; value: string }[]) (out[row.field] ??= []).push(row.value);
      if (!data || data.length < 1000) break;
    }
    return { ...fallback, ...out };
  })().catch(() => { cache = null; return fallback; });
  return cache;
}

export function useJobFieldOptions(): JobFieldOptions {
  const [options, setOptions] = useState<JobFieldOptions>(fallback);
  useEffect(() => {
    let live = true;
    void loadJobFieldOptions().then((value) => { if (live) setOptions(value); });
    return () => { live = false; };
  }, []);
  return options;
}

/** Searchable text input with the Excel values as suggestions; new values are allowed. */
export function OptionList({ id, values }: { id: string; values?: string[] }) {
  return <datalist id={id}>{(values || []).map((value) => <option key={value} value={value} />)}</datalist>;
}
