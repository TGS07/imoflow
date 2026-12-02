-- Encaminhamento automático por ligação: regras «se o campo X contém Y →
-- pipeline/fase Z» (ex.: interesse contém "comprar" → pipeline Comprador,
-- fase Leads). Aplicam-se todas as que batem (uma lead por pipeline); sem nenhuma, a lead vai para
-- a pipeline/fase da própria ligação. Só aditivo: coluna nova com valor por
-- defeito, as ligações existentes continuam a funcionar igual.
--
-- Formato: [{ "field": "interesse", "contains": "comprar",
--             "pipeline_id": "<uuid>", "stage_id": "<uuid>" | null }]

alter table public.lead_webhooks
  add column if not exists routing_rules jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'lead_webhooks_routing_rules_is_array') then
    alter table public.lead_webhooks
      add constraint lead_webhooks_routing_rules_is_array check (jsonb_typeof(routing_rules) = 'array');
  end if;
end $$;
