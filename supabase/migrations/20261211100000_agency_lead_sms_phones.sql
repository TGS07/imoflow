-- Números que recebem um SMS sempre que entra uma lead externa nesta conta
-- (enviado pelo telemóvel com a app SMS Gateway for Android, modo cloud).
alter table public.agencies
  add column if not exists lead_sms_phones text[] not null default '{}';
