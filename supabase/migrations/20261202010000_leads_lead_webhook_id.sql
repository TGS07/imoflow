-- Leads que chegaram por uma ligação externa (campanhas do Meta, landings,
-- parceiros) ficam marcadas com a ligação de origem, para a página Leads
-- poder filtrar «Leads da campanha». Só aditivo: coluna nova, nula nas
-- leads criadas à mão.

alter table public.leads
  add column if not exists lead_webhook_id uuid references public.lead_webhooks(id) on delete set null;

create index if not exists leads_lead_webhook_idx on public.leads (lead_webhook_id) where lead_webhook_id is not null;

-- Marcar as leads já recebidas antes desta coluna: as notas guardam
-- «(Via <nome da ligação>» (ver buildLeadNotes).
update public.leads l
set lead_webhook_id = w.id
from public.lead_webhooks w
where l.lead_webhook_id is null
  and l.agency_id = w.agency_id
  and l.notes like '%(Via ' || w.name || '%';
