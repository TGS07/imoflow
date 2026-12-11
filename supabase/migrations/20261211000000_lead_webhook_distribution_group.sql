-- Divisão de leads entre contas: ligações com o mesmo `distribution_group`
-- partilham todas as leads que chegam a qualquer uma delas, à vez (a que
-- recebeu há mais tempo leva a próxima). Se o contacto já existir numa das
-- contas do grupo, a lead vai para essa. Só aditivo: sem grupo, a ligação
-- funciona exatamente como antes.

alter table public.lead_webhooks
  add column if not exists distribution_group text,
  add column if not exists last_distributed_at timestamptz;

create index if not exists lead_webhooks_distribution_group_idx
  on public.lead_webhooks (distribution_group)
  where distribution_group is not null;
