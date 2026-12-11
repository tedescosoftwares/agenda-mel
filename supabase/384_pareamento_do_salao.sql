-- 384: o código de pareamento e o estado da conexão do WhatsApp de cada salão, anotados pelo que a Evolution avisa.
--
-- Para mostrar o código que está valendo (ele muda a cada 45 segundos), a tela perguntava à Evolution pelo
-- /instance/connect a cada 4 segundos (5.72.0). Só que esse endereço, quando pega a conexão no instante em que ela
-- está fechada (é o que acontece por um momento logo depois de o celular aceitar o código), abre uma SEGUNDA conexão
-- com as mesmas credenciais, e o WhatsApp pode derrubar as duas. Agora a Evolution avisa o webhook a cada código novo
-- e a cada mudança de estado, o webhook anota aqui, e a tela lê daqui. Ninguém mais mexe na conexão para ler o código.
--
-- O estado anotado também serve para dizer a verdade na tela: a conexão que abriu e o WhatsApp encerrou em seguida
-- (código 401) aparece como tal, em vez de ficar "conectado" no banco com a conexão morta.

create table if not exists public.whats_pareamento (
  instancia text primary key,
  codigo text,                 -- código de pareamento que está valendo
  qr text,                     -- o QR que está valendo (imagem em base64)
  codigo_em timestamptz,       -- quando esse código chegou
  estado text,                 -- open | connecting | close | refused
  motivo text,                 -- o código que o WhatsApp deu ao fechar (401, 408, 440...)
  estado_em timestamptz,
  abriu_em timestamptz         -- a última vez que a conexão abriu
);
alter table public.whats_pareamento enable row level security;   -- só as funções de borda (chave de serviço) leem e gravam

create or replace function public.whats_pareamento_codigo(instancia_ text, codigo_ text, qr_ text)
returns void language sql security definer set search_path = public as $$
  insert into public.whats_pareamento (instancia, codigo, qr, codigo_em)
  values (left(instancia_, 80), nullif(left(coalesce(codigo_, ''), 40), ''), nullif(coalesce(qr_, ''), ''), now())
  on conflict (instancia) do update set codigo = excluded.codigo, qr = excluded.qr, codigo_em = now()
$$;

create or replace function public.whats_pareamento_estado(instancia_ text, estado_ text, motivo_ text)
returns void language sql security definer set search_path = public as $$
  insert into public.whats_pareamento (instancia, estado, motivo, estado_em, abriu_em)
  values (left(instancia_, 80), left(estado_, 20), nullif(left(coalesce(motivo_, ''), 20), ''), now(), case when estado_ = 'open' then now() end)
  on conflict (instancia) do update set estado = excluded.estado, motivo = excluded.motivo, estado_em = now(),
    abriu_em = case when excluded.estado = 'open' then now() else public.whats_pareamento.abriu_em end,
    -- conectou: o código não serve mais
    codigo = case when excluded.estado = 'open' then null else public.whats_pareamento.codigo end,
    qr = case when excluded.estado = 'open' then null else public.whats_pareamento.qr end
$$;

revoke execute on function public.whats_pareamento_codigo(text, text, text) from public, anon, authenticated;
revoke execute on function public.whats_pareamento_estado(text, text, text) from public, anon, authenticated;
grant execute on function public.whats_pareamento_codigo(text, text, text) to service_role;
grant execute on function public.whats_pareamento_estado(text, text, text) to service_role;

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('384_pareamento_do_salao.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '384: whats_pareamento (o código e o estado da conexão do WhatsApp do salão, anotados pelo webhook)'; end $$;
