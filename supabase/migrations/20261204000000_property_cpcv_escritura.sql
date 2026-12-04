-- CPCV e Escritura no imóvel: datas de cada ato e documentos arrumados por
-- categoria. Aditivo: colunas novas, nulas, sem tocar nas existentes.
alter table public.properties
  add column if not exists cpcv_date date,
  add column if not exists escritura_date date;

-- «cpcv:<item>» / «escritura:<item>» (ex.: cpcv:contrato, escritura:caderneta).
-- Os documentos sem categoria continuam na lista geral «Documentos».
alter table public.documents
  add column if not exists category text;

alter table public.documents
  drop constraint if exists documents_category_check;
alter table public.documents
  add constraint documents_category_check
  check (category is null or category ~ '^(cpcv|escritura):[a-z_]{1,40}$');
