-- =========================================================================
-- KumarAmit Data Collection Tool (v3 Schema)
-- Supabase Free Tier / Self-Hosted Community Edition (PostgreSQL)
-- Strict User-ID Data Isolation + Row-Level Security (RLS) + Multi-Device Sync
-- Zero Paid Services Required
-- =========================================================================

create extension if not exists "pgcrypto";

-- 1. User Profiles (linked to auth.users, 1 email = 1 account)
create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  full_name text,
  institution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.user_profiles enable row level security;
create policy "Users manage own profile" on public.user_profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

-- 2. Project Membership & RBAC
create table if not exists public.project_members (
  id text primary key default gen_random_uuid()::text,
  project_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'assistant', 'investigator', 'reviewer')),
  assigned_geo_unit_ids jsonb default '[]'::jsonb,
  permissions jsonb default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(project_id, user_id)
);

-- 3. Research Projects (User ID -> Project ID, supports Soft-Delete / Trash)
create table if not exists public.research_projects (
  id text primary key,
  code text not null,
  title text not null,
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'active',
  is_deleted boolean not null default false,
  deleted_at timestamptz,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Questionnaires & Versions (Project ID -> Questionnaire ID, supports Soft-Delete / Trash)
create table if not exists public.questionnaires (
  id text primary key,
  project_id text not null references public.research_projects(id) on delete cascade,
  title text not null,
  current_version integer not null default 1,
  payload jsonb not null default '{}'::jsonb,
  is_deleted boolean not null default false,
  deleted_at timestamptz,
  updated_at timestamptz not null default now()
);

-- 5. Geographical Units
create table if not exists public.geo_units (
  id text primary key,
  project_id text not null references public.research_projects(id) on delete cascade,
  level_id text not null,
  parent_id text,
  code text not null,
  name text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 6. Survey Responses (User ID -> Project ID -> Questionnaire ID -> Response ID)
create table if not exists public.survey_responses (
  id text primary key,
  project_id text not null references public.research_projects(id) on delete cascade,
  survey_id text not null,
  respondent_id text not null,
  household_id text,
  questionnaire_id text not null,
  questionnaire_version_id text not null,
  version_number integer not null default 1,
  geo_path jsonb not null default '{}'::jsonb,
  answers jsonb not null default '{}'::jsonb,
  cleaned_overrides jsonb,
  repeating_data jsonb not null default '{}'::jsonb,
  lat double precision,
  lng double precision,
  accuracy double precision,
  status text not null check (status in ('draft', 'submitted', 'under_review', 'approved', 'returned')),
  investigator_id text not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  sync_version integer not null default 1,
  updated_at timestamptz not null default now()
);

-- 7. Uploaded Original Source Documents (PDF/DOCX/XLSX metadata)
create table if not exists public.source_documents (
  id text primary key,
  project_id text not null references public.research_projects(id) on delete cascade,
  questionnaire_id text,
  file_name text not null,
  mime_type text,
  storage_path text,
  extracted_text text,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  uploaded_at timestamptz not null default now()
);

-- Enable Row-Level Security on ALL tables
alter table public.project_members enable row level security;
alter table public.research_projects enable row level security;
alter table public.questionnaires enable row level security;
alter table public.geo_units enable row level security;
alter table public.survey_responses enable row level security;
alter table public.source_documents enable row level security;

-- Helper: verify project role server-side
create or replace function public.has_project_role(pid text, allowed_roles text[])
returns boolean language sql security definer stable as $$
  select exists (
    select 1 from public.project_members pm
    where pm.project_id = pid
      and pm.user_id = auth.uid()
      and pm.role = any(allowed_roles)
  ) or exists (
    select 1 from public.research_projects rp
    where rp.id = pid and rp.created_by = auth.uid()
  );
$$;

-- Strict User-Isolated RLS Policies
create policy "Owner or member reads projects" on public.research_projects
  for select using (created_by = auth.uid() or public.has_project_role(id, array['owner','assistant','investigator','reviewer']));
create policy "Owner inserts own project" on public.research_projects
  for insert with check (created_by = auth.uid());
create policy "Only owner updates project" on public.research_projects
  for update using (created_by = auth.uid() or public.has_project_role(id, array['owner']));
create policy "Only owner deletes project" on public.research_projects
  for delete using (created_by = auth.uid());

create policy "Project members access questionnaires" on public.questionnaires
  for all using (public.has_project_role(project_id, array['owner','assistant','investigator','reviewer']))
  with check (public.has_project_role(project_id, array['owner']));

create policy "Project members access geo units" on public.geo_units
  for all using (public.has_project_role(project_id, array['owner','assistant','investigator','reviewer']))
  with check (public.has_project_role(project_id, array['owner']));

create policy "Strict response access" on public.survey_responses
  for select using (
    created_by = auth.uid()
    or public.has_project_role(project_id, array['owner','assistant','reviewer'])
  );
create policy "Collector inserts own response" on public.survey_responses
  for insert with check (
    created_by = auth.uid()
    and public.has_project_role(project_id, array['owner','assistant','investigator'])
  );
create policy "Owner/reviewer updates any; collector updates own" on public.survey_responses
  for update using (
    created_by = auth.uid()
    or public.has_project_role(project_id, array['owner','reviewer'])
  );
create policy "Only owner deletes response" on public.survey_responses
  for delete using (created_by = auth.uid());

create policy "Owner accesses own source documents" on public.source_documents
  for all using (uploaded_by = auth.uid()) with check (uploaded_by = auth.uid());

-- Supabase Free Tier Limits (Reference):
-- Database: 500 MB free | File Storage: 1 GB free | Auth: 50,000 MAU free | Self-hosted Docker: unlimited on own server
