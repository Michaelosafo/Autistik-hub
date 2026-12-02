-- Persistent SPORT daily value-bet scan history.
-- One row per fixture per Ghana-time scan date; snapshots remain available after kickoff.
create table if not exists public.sport_value_scans (
  id bigserial primary key,
  scan_date date not null,
  fixture_id bigint not null,
  kickoff timestamptz,
  fixture jsonb not null,
  results jsonb not null default '[]'::jsonb,
  diagnostics jsonb not null default '[]'::jsonb,
  scanned_at timestamptz not null default now(),
  provider jsonb not null default '{}'::jsonb,
  actual_score jsonb,
  actual_status text,
  result_checked_at timestamptz,
  unique (scan_date, fixture_id)
);
create index if not exists sport_value_scans_date_idx
  on public.sport_value_scans (scan_date desc, kickoff asc);
alter table public.sport_value_scans enable row level security;
revoke all on public.sport_value_scans from anon, authenticated;
