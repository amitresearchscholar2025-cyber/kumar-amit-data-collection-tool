-- =========================================================================
-- KumarAmit Data Collection Tool
-- Optional Self-Hosted Supabase Community Edition (PostgreSQL) Sync Schema
-- Zero-Cost, Open-Source, Backend-Enforced Row-Level Security (RLS)
-- =========================================================================

-- Enable UUID extension if needed
create extension if not exists "pgcrypto";

-- 1. Project Membership & Role-Based Access Control (Backend Enforcement!)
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

-- 2. Research Projects
create table if not exists public.research_projects (
  id text primary key,
  code text not null,
  title text not null,
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'active',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Geographical Units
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

-- 4. Questionnaires & Immutable Versions
create table if not exists public.questionnaires (
  id text primary key,
  project_id text not null references public.research_projects(id) on delete cascade,
  title text not null,
  current_version integer not null default 1,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 5. Survey Responses (Version-Bound + Optimistic Locking sync_version)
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
  created_by uuid references auth.users(id),
  sync_version integer not null default 1,
  updated_at timestamptz not null default now()
);

-- Enable Row-Level Security on ALL tables
alter table public.project_members enable row level security;
alter table public.research_projects enable row level security;
alter table public.geo_units enable row level security;
alter table public.questionnaires enable row level security;
alter table public.survey_responses enable row level security;

-- Helper function: verify membership & role on server side
create or replace function public.has_project_role(pid text, allowed_roles text[])
returns boolean language sql security definer stable as $$
  select exists (
    select 1 from public.project_members pm
    where pm.project_id = pid
      and pm.user_id = auth.uid()
      and pm.role = any(allowed_roles)
  );
$$;

-- RLS Policies: Project Members
create policy "Members view project roster" on public.project_members
  for select using (user_id = auth.uid() or public.has_project_role(project_id, array['owner']));

create policy "Only owners manage members" on public.project_members
  for all using (public.has_project_role(project_id, array['owner']));

-- RLS Policies: Research Projects
create policy "Members read assigned projects" on public.research_projects
  for select using (created_by = auth.uid() or public.has_project_role(id, array['owner','assistant','investigator','reviewer']));

create policy "Only owners update projects" on public.research_projects
  for update using (public.has_project_role(id, array['owner']));

create policy "Authenticated users create projects" on public.research_projects
  for insert with check (created_by = auth.uid());

-- RLS Policies: Survey Responses
create policy "Owners assistants reviewers read all; investigators read own" on public.survey_responses
  for select using (
    public.has_project_role(project_id, array['owner','assistant','reviewer'])
    or (public.has_project_role(project_id, array['investigator']) and created_by = auth.uid())
  );

create policy "Collectors insert responses" on public.survey_responses
  for insert with check (
    public.has_project_role(project_id, array['owner','assistant','investigator'])
    and created_by = auth.uid()
  );

create policy "Owners/reviewers update any; investigators update own drafts/returned" on public.survey_responses
  for update using (
    public.has_project_role(project_id, array['owner','reviewer'])
    or (
      public.has_project_role(project_id, array['assistant','investigator'])
      and created_by = auth.uid()
      and status in ('draft', 'returned')
    )
  );

create policy "Only owners delete responses" on public.survey_responses
  for delete using (public.has_project_role(project_id, array['owner']));
