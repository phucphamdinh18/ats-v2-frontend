# Pipeline totals

The five stage totals are supplied by the Job overview request when the ATS workspace loads. The candidate table still loads its own page after a Job is opened; this keeps row loading separate from the already available stage totals.

`list_job_overview` remains unchanged. `list_job_offer_counts` supplies Offer totals only to Admins and TAs assigned to each Job. The `applications` Edge Function joins those counts into the overview response; roles without Offer access receive `offer_count: null`, never a guessed zero. Interview totals for Admin/TA are calculated as the existing Interview count minus Offer-ready active Applications, because Offer remains an application substate in the current data model.

The aggregate uses the existing `(job_id, stage)` Applications index and does not download each Offer row to render counts. The full Offer board is still loaded only when the candidate rows are needed. If Job volumes grow substantially, monitor the overview query; consider cached/maintained counters only after measurement, since that would add write-path and consistency complexity.

## Preview deployment

- Frontend branch: `preview/ats-unified-2026-11-25`.
- Backend target: ATS Interview Calendar Test Supabase project `gizkwboagulytbmbkire`.
- Applied migration: `migrations/20261205_job_offer_pipeline_counts.sql`.
- Deployed `applications` Edge Function version 11; source is in `supabase/functions/applications/index.ts`.
- Production project `izchulqhmhqevfmuvqlx` and ATS main branch are not changed.

## Rollback

1. Restore the prior `applications` Edge Function version in the Preview Supabase project.
2. Run `drop function if exists public.list_job_offer_counts(uuid);` against the Preview project.
3. Revert the frontend commit on the Preview branch.

The new function is isolated and does not alter tables, stored Application stages, RLS policies, or offer workflow transitions.
