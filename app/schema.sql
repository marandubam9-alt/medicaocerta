-- MediçãoCERTA · estrutura do banco (Supabase)
-- Rode uma vez no SQL Editor do projeto.

-- ---------- tabelas ----------
create table if not exists public.perfis(
  user_id uuid primary key references auth.users on delete cascade,
  nome text default '',
  email text unique,
  criado_em timestamptz default now()
);
create table if not exists public.superadmins(
  user_id uuid primary key references auth.users on delete cascade
);
create table if not exists public.empresas(
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  criado_em timestamptz default now()
);
create table if not exists public.membros(
  empresa_id uuid references public.empresas on delete cascade,
  user_id uuid references auth.users on delete cascade,
  papel text not null default 'campo' check (papel in ('admin','campo')),
  primary key(empresa_id,user_id)
);
create table if not exists public.obras(
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas on delete cascade,
  nome text not null,
  contrato text default '',
  plano text not null default 'campo' check (plano in ('campo','profissional')),
  ativa boolean not null default true,
  liberada_ate date,
  criado_em timestamptz default now()
);
create table if not exists public.docs(
  obra_id uuid references public.obras on delete cascade,
  col text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz default now(),
  updated_by uuid default auth.uid(),
  primary key(obra_id,col,id)
);
create index if not exists docs_obra on public.docs(obra_id);
-- liga membros ao perfil (para mostrar nome e e-mail)
do $$ begin
  alter table public.membros add constraint membros_perfil foreign key (user_id) references public.perfis(user_id) on delete cascade;
exception when duplicate_object then null; end $$;

-- ---------- perfil criado no cadastro ----------
create or replace function public.novo_usuario() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  insert into public.perfis(user_id,nome,email)
  values(new.id, coalesce(new.raw_user_meta_data->>'nome',''), lower(new.email))
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.novo_usuario();

-- ---------- quem pode o quê ----------
create or replace function public.e_super() returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from superadmins where user_id=auth.uid()) $$;
create or replace function public.membro_empresa(e uuid) returns boolean
language sql stable security definer set search_path=public as $$
  select e_super() or exists(select 1 from membros where empresa_id=e and user_id=auth.uid()) $$;
create or replace function public.admin_empresa(e uuid) returns boolean
language sql stable security definer set search_path=public as $$
  select e_super() or exists(select 1 from membros where empresa_id=e and user_id=auth.uid() and papel='admin') $$;
create or replace function public.membro_obra(o uuid) returns boolean
language sql stable security definer set search_path=public as $$
  select e_super() or exists(
    select 1 from obras ob join membros m on m.empresa_id=ob.empresa_id
    where ob.id=o and m.user_id=auth.uid() and ob.ativa
      and (ob.liberada_ate is null or ob.liberada_ate >= (now() at time zone 'America/Sao_Paulo')::date)) $$;

alter table public.perfis enable row level security;
alter table public.superadmins enable row level security;
alter table public.empresas enable row level security;
alter table public.membros enable row level security;
alter table public.obras enable row level security;
alter table public.docs enable row level security;

drop policy if exists perfis_ver on public.perfis;
create policy perfis_ver on public.perfis for select using (
  user_id=auth.uid() or e_super() or exists(
    select 1 from membros a join membros b on a.empresa_id=b.empresa_id
    where a.user_id=auth.uid() and b.user_id=perfis.user_id));
drop policy if exists perfis_editar on public.perfis;
create policy perfis_editar on public.perfis for update using (user_id=auth.uid()) with check (user_id=auth.uid());

drop policy if exists super_ver on public.superadmins;
create policy super_ver on public.superadmins for select using (user_id=auth.uid());

drop policy if exists empresas_ver on public.empresas;
create policy empresas_ver on public.empresas for select using (membro_empresa(id));
drop policy if exists empresas_super on public.empresas;
create policy empresas_super on public.empresas for all using (e_super()) with check (e_super());

drop policy if exists membros_ver on public.membros;
create policy membros_ver on public.membros for select using (membro_empresa(empresa_id));
drop policy if exists membros_admin on public.membros;
create policy membros_admin on public.membros for all using (admin_empresa(empresa_id)) with check (admin_empresa(empresa_id));

drop policy if exists obras_ver on public.obras;
create policy obras_ver on public.obras for select using (membro_empresa(empresa_id));
drop policy if exists obras_super on public.obras;
create policy obras_super on public.obras for all using (e_super()) with check (e_super());

drop policy if exists docs_tudo on public.docs;
create policy docs_tudo on public.docs for all using (membro_obra(obra_id)) with check (membro_obra(obra_id));

-- ---------- adicionar alguém à empresa pelo e-mail ----------
create or replace function public.adicionar_membro(empresa uuid, email_pessoa text, papel_pessoa text default 'campo')
returns text language plpgsql security definer set search_path=public as $$
declare u uuid;
begin
  if not admin_empresa(empresa) then return 'sem permissão'; end if;
  select user_id into u from perfis where email=lower(trim(email_pessoa));
  if u is null then return 'essa pessoa ainda não criou conta'; end if;
  insert into membros(empresa_id,user_id,papel) values(empresa,u,coalesce(papel_pessoa,'campo'))
    on conflict (empresa_id,user_id) do update set papel=excluded.papel;
  return 'ok';
end $$;

-- ---------- tempo real ----------
alter table public.docs replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- ---------- arquivos (projeto, recortes e fotos) ----------
insert into storage.buckets(id,name,public) values('obras','obras',false)
  on conflict (id) do nothing;
create or replace function public.obra_do_arquivo(nome text) returns uuid
language sql immutable as $$
  select case when split_part(nome,'/',1) ~ '^[0-9a-f-]{36}$' then split_part(nome,'/',1)::uuid end $$;
drop policy if exists arquivos_ver on storage.objects;
create policy arquivos_ver on storage.objects for select
  using (bucket_id='obras' and membro_obra(public.obra_do_arquivo(name)));
drop policy if exists arquivos_enviar on storage.objects;
create policy arquivos_enviar on storage.objects for insert
  with check (bucket_id='obras' and membro_obra(public.obra_do_arquivo(name)));
drop policy if exists arquivos_mudar on storage.objects;
create policy arquivos_mudar on storage.objects for update
  using (bucket_id='obras' and membro_obra(public.obra_do_arquivo(name)));
drop policy if exists arquivos_apagar on storage.objects;
create policy arquivos_apagar on storage.objects for delete
  using (bucket_id='obras' and membro_obra(public.obra_do_arquivo(name)));
