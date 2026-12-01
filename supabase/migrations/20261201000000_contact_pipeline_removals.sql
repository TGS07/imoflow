-- CONTACT PIPELINE REMOVALS
-- Quando um contacto é retirado de uma pipeline (a lead é apagada), fica
-- registado aqui para aparecer como tag vermelha «Retirado · <pipeline>» nos
-- contactos. Uma linha por (contacto, pipeline): retirar outra vez só
-- atualiza a data. Voltar a pôr o contacto nessa pipeline limpa a tag.
-- Apagar a pipeline limpa as tags dela (cascade). Migração só aditiva.

create table if not exists public.contact_pipeline_removals (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  pipeline_id uuid not null references public.pipelines(id) on delete cascade,
  pipeline_name text not null,
  removed_by uuid references public.users(id) on delete set null,
  removed_at timestamptz not null default now(),
  unique (person_id, pipeline_id)
);

create index if not exists contact_pipeline_removals_agency_idx on public.contact_pipeline_removals(agency_id);
create index if not exists contact_pipeline_removals_pipeline_idx on public.contact_pipeline_removals(pipeline_id);

alter table public.contact_pipeline_removals enable row level security;
drop policy if exists "contact_pipeline_removals: own agency" on public.contact_pipeline_removals;
create policy "contact_pipeline_removals: own agency" on public.contact_pipeline_removals
  for all using (agency_id = (select public.get_my_agency_id()));

-- Lead apagada → regista a remoção (se ainda existirem contacto e pipeline;
-- quando a pipeline inteira é apagada, o cascade acima limpa as linhas).
create or replace function public.record_contact_pipeline_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if old.person_id is null or old.pipeline_id is null then
    return old;
  end if;
  if not exists (select 1 from public.people where id = old.person_id) then
    return old;
  end if;
  select name into v_name from public.pipelines where id = old.pipeline_id;
  if v_name is null then
    return old;
  end if;
  -- Ainda tem outra lead nesta pipeline? Então não foi retirado.
  if exists (
    select 1 from public.leads
    where person_id = old.person_id and pipeline_id = old.pipeline_id and id <> old.id
  ) then
    return old;
  end if;

  insert into public.contact_pipeline_removals (agency_id, person_id, pipeline_id, pipeline_name, removed_by, removed_at)
  values (old.agency_id, old.person_id, old.pipeline_id, v_name, auth.uid(), now())
  on conflict (person_id, pipeline_id)
  do update set pipeline_name = excluded.pipeline_name, removed_by = excluded.removed_by, removed_at = excluded.removed_at;

  return old;
end;
$$;

drop trigger if exists leads_record_pipeline_removal on public.leads;
create trigger leads_record_pipeline_removal
  after delete on public.leads
  for each row execute function public.record_contact_pipeline_removal();

-- Lead criada/movida para uma pipeline → limpa a tag dessa pipeline.
create or replace function public.clear_contact_pipeline_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.person_id is not null and new.pipeline_id is not null then
    delete from public.contact_pipeline_removals
    where person_id = new.person_id and pipeline_id = new.pipeline_id;
  end if;
  return new;
end;
$$;

drop trigger if exists leads_clear_pipeline_removal on public.leads;
create trigger leads_clear_pipeline_removal
  after insert or update of person_id, pipeline_id on public.leads
  for each row execute function public.clear_contact_pipeline_removal();

revoke execute on function public.record_contact_pipeline_removal() from public, anon, authenticated;
revoke execute on function public.clear_contact_pipeline_removal() from public, anon, authenticated;
