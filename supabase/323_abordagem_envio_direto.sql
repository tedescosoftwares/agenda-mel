-- 323: reserva durável de envios individuais da abordagem.
create table if not exists public.guia_abordagem_envios (
  pedido uuid primary key, lugar_id uuid not null, instancia text not null,
  telefone text not null, texto text not null, autor uuid not null,
  estado text not null default 'enviando' check (estado in ('enviando','enviado','falhou','incerto')),
  criado_em timestamptz not null default now(), msg_id text, erro text, acao_id bigint
);
alter table public.guia_abordagem_envios enable row level security;
revoke all on public.guia_abordagem_envios from public, anon, authenticated;
grant select,insert,update on public.guia_abordagem_envios to service_role;
create index if not exists guia_abordagem_envios_lugar on public.guia_abordagem_envios(lugar_id,criado_em desc);
notify pgrst,'reload schema';
