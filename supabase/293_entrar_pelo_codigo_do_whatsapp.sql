-- 293 · Entrar pelo código do WhatsApp (4.79)
--
-- A cliente sem conta deixa de entrar só por digitar o número: a MIMO manda um código de 6 dígitos para o WhatsApp
-- dela e é o código que abre a porta, tanto no cadastro quanto no "já tenho conta". Depois ela escolhe se cria uma
-- senha ou se entra sempre pelo código.
--
--   acesso_codigos      um código por número, guardado só como hash, com validade (10 min) e contagem de erros
--   codigo_canais       os números da MIMO que mandam o código (instâncias da Evolution). O envio sorteia entre os
--                       ativos, para repartir o volume e seguir funcionando se um deles cair. Sem nenhum cadastrado,
--                       sai pela instância da casa.
--   config entrar_por_codigo   'ligado' | 'desligado'. Nasce desligado: liga em Plataforma › Configurações depois de
--                       testar com um número de verdade. Desligado, vale o cadastro de antes (268).
--
-- Tudo aqui é chamado pela Edge Function `acesso` (chave de serviço) ou pela Plataforma.

create table if not exists public.acesso_codigos (
  telefone_chave text primary key,
  codigo_hash text not null,
  expira_em timestamptz not null,
  tentativas integer not null default 0,
  enviado_em timestamptz not null default now(),
  canal text
);
alter table public.acesso_codigos enable row level security;
revoke all on public.acesso_codigos from anon, authenticated;

create table if not exists public.codigo_canais (
  id uuid primary key default gen_random_uuid(),
  instancia text not null unique check (btrim(instancia) <> ''),
  numero text,                          -- o número do chip, para a cliente poder chamar (plano B)
  rotulo text,
  ativo boolean not null default true,
  enviados integer not null default 0,
  falhas_seguidas integer not null default 0,
  ultimo_envio timestamptz,
  ultima_falha timestamptz,
  ultimo_erro text,
  criado_em timestamptz not null default now()
);
alter table public.codigo_canais enable row level security;
revoke all on public.codigo_canais from anon, authenticated;

insert into public.config_publica (chave, valor) values ('entrar_por_codigo', 'desligado') on conflict (chave) do nothing;

-- guarda o código novo de um número (substitui o anterior)
create or replace function public.acesso_codigo_guardar(tel text, hash text, canal_ text default null)
returns void
language plpgsql
security definer set search_path = public
as $$
declare ch text := public.telefone_chave(tel);
begin
  if ch is null then raise exception 'telefone inválido'; end if;
  delete from public.acesso_codigos where expira_em < now() - interval '1 day';
  insert into public.acesso_codigos (telefone_chave, codigo_hash, expira_em, tentativas, enviado_em, canal)
  values (ch, hash, now() + interval '10 minutes', 0, now(), canal_)
  on conflict (telefone_chave) do update set codigo_hash = excluded.codigo_hash, expira_em = excluded.expira_em, tentativas = 0, enviado_em = now(), canal = excluded.canal;
end;
$$;
revoke execute on function public.acesso_codigo_guardar(text, text, text) from public, anon, authenticated;

-- confere. 'ok' | 'errado' | 'expirado' | 'muitas' | 'sem_codigo'. Só apaga o código quando `consumir`.
create or replace function public.acesso_codigo_conferir(tel text, hash text, consumir boolean default true)
returns text
language plpgsql
security definer set search_path = public
as $$
declare ch text := public.telefone_chave(tel); c public.acesso_codigos%rowtype;
begin
  select * into c from public.acesso_codigos where telefone_chave = ch;
  if c.telefone_chave is null then return 'sem_codigo'; end if;
  if c.expira_em < now() then return 'expirado'; end if;
  if c.tentativas >= 6 then return 'muitas'; end if;
  if c.codigo_hash <> hash then
    update public.acesso_codigos set tentativas = tentativas + 1 where telefone_chave = ch;
    return 'errado';
  end if;
  if consumir then delete from public.acesso_codigos where telefone_chave = ch; end if;
  return 'ok';
end;
$$;
revoke execute on function public.acesso_codigo_conferir(text, text, boolean) from public, anon, authenticated;

-- tem código esperando para esse número? (o plano B: ela chamou a MIMO e a resposta é o código)
create or replace function public.acesso_codigo_pendente(tel text)
returns boolean
language sql
stable
security definer set search_path = public
as $$ select exists (select 1 from public.acesso_codigos c where c.telefone_chave = public.telefone_chave(tel) and c.expira_em > now() - interval '20 minutes'); $$;
revoke execute on function public.acesso_codigo_pendente(text) from public, anon, authenticated;

-- os canais na ordem de tentativa: sorteados entre os ativos, os que acabaram de falhar por último; sem nenhum, a casa
create or replace function public.codigo_canais_para_enviar()
returns table (instancia text, numero text)
language sql
security definer set search_path = public
as $$
  select x.instancia, x.numero from (
    select c.instancia, c.numero, (c.falhas_seguidas >= 3 and c.ultima_falha > now() - interval '10 minutes') as de_molho, random() as sorte
      from public.codigo_canais c where c.ativo
  ) x order by x.de_molho, x.sorte
$$;
revoke execute on function public.codigo_canais_para_enviar() from public, anon, authenticated;

create or replace function public.codigo_canal_resultado(instancia_ text, deu_certo boolean, erro_ text default null)
returns void
language sql
security definer set search_path = public
as $$
  update public.codigo_canais set
    enviados = enviados + case when deu_certo then 1 else 0 end,
    falhas_seguidas = case when deu_certo then 0 else falhas_seguidas + 1 end,
    ultimo_envio = case when deu_certo then now() else ultimo_envio end,
    ultima_falha = case when deu_certo then ultima_falha else now() end,
    ultimo_erro = case when deu_certo then null else left(coalesce(erro_, 'não enviou'), 200) end
  where instancia = instancia_;
$$;
revoke execute on function public.codigo_canal_resultado(text, boolean, text) from public, anon, authenticated;

-- é um dos números que mandam código? (o webhook pergunta, para responder ao plano B)
create or replace function public.codigo_canal_e(instancia_ text)
returns boolean
language sql
stable
security definer set search_path = public
as $$ select exists (select 1 from public.codigo_canais c where c.instancia = instancia_ and c.ativo) or instancia_ = public.instancia_da_casa(); $$;
revoke execute on function public.codigo_canal_e(text) from public, anon, authenticated;

-- a Plataforma cuida da lista
create or replace function public.codigo_canais_listar()
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  return jsonb_build_object(
    'ligado', coalesce((select valor from public.config_publica where chave = 'entrar_por_codigo'), 'desligado') = 'ligado',
    'casa', public.instancia_da_casa(),
    'canais', coalesce((select jsonb_agg(to_jsonb(c) order by c.criado_em) from public.codigo_canais c), '[]'::jsonb),
    'codigos_24h', (select count(*) from public.acesso_tentativas t where t.chave = 'codigo:todas' and t.quando > now() - interval '24 hours'));
end;
$$;
revoke execute on function public.codigo_canais_listar() from public, anon;
grant execute on function public.codigo_canais_listar() to authenticated;

create or replace function public.codigo_canal_salvar(instancia_ text, numero_ text default null, rotulo_ text default null, ativo_ boolean default true)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  if nullif(btrim(instancia_), '') is null then raise exception 'Diga o nome da instância.'; end if;
  insert into public.codigo_canais (instancia, numero, rotulo, ativo)
  values (btrim(instancia_), nullif(regexp_replace(coalesce(numero_, ''), '\D', '', 'g'), ''), nullif(btrim(rotulo_), ''), coalesce(ativo_, true))
  on conflict (instancia) do update set numero = excluded.numero, rotulo = excluded.rotulo, ativo = excluded.ativo,
    falhas_seguidas = case when excluded.ativo then 0 else public.codigo_canais.falhas_seguidas end;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.codigo_canal_salvar(text, text, text, boolean) from public, anon;
grant execute on function public.codigo_canal_salvar(text, text, text, boolean) to authenticated;

create or replace function public.codigo_canal_apagar(instancia_ text)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  delete from public.codigo_canais where instancia = instancia_;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.codigo_canal_apagar(text) from public, anon;
grant execute on function public.codigo_canal_apagar(text) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '293: acesso_codigos, codigo_canais, entrar_por_codigo (desligado)'; end $$;
