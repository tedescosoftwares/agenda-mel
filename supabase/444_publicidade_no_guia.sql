-- 444: espaço publicitário nas páginas do guia de salões.
--
-- A equipe cadastra o anúncio na Plataforma (título, texto, imagem, link, período e onde aparece) e ele
-- entra nas páginas do guia, sempre com a palavra "Publicidade" à vista.
--
--   guia_anuncios              o anúncio
--   guia_anuncios_vistos       uma linha por anúncio, dia e visitante: viu, e se clicou. O visitante é o
--                              mesmo código do dia das métricas do site (156): um resumo com o sal de
--                              hoje, que amanhã não existe mais. Não guarda IP nem identifica ninguém.
--   guia_anuncios_da_pagina    público: os anúncios no ar para uma cidade, categoria e posição
--   guia_anuncio_contar        público: anota "viu" ou "clicou" (robô não conta, e quem manda demais é ignorado)
--   plataforma_guia_anuncios   a lista com os números, para a equipe
--   plataforma_guia_anuncio_salvar / _apagar
--
-- A imagem vai para o balde "guia" (164), que já é público e onde só a plataforma grava.

create table if not exists public.guia_anuncios (
  id uuid primary key default gen_random_uuid(),
  anunciante text not null check (btrim(anunciante) <> '' and length(anunciante) <= 80),   -- quem paga; aparece em "Publicidade · Fulano"
  titulo text not null check (btrim(titulo) <> '' and length(titulo) <= 70),
  texto text check (texto is null or length(texto) <= 160),
  imagem_url text check (imagem_url is null or imagem_url ~ '^https://'),
  link text not null check (link ~ '^https://[^[:space:]]+$' and length(link) <= 500),
  botao text not null default 'Saiba mais' check (btrim(botao) <> '' and length(botao) <= 26),
  cidades text[],        -- slugs das cidades do guia; nulo = todas
  categorias text[],     -- slugs das categorias; nulo = todas
  posicoes text[] not null default array['lista', 'salao'] check (posicoes <@ array['lista', 'salao'] and cardinality(posicoes) > 0),
  inicio date not null default (now() at time zone 'America/Sao_Paulo')::date,
  fim date,              -- nulo = sem data para acabar
  ativo boolean not null default true,
  criado_por uuid references public.profiles(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (fim is null or fim >= inicio)
);
alter table public.guia_anuncios enable row level security;   -- sem política: só as funções abaixo
revoke all on public.guia_anuncios from anon, authenticated;

create table if not exists public.guia_anuncios_vistos (
  anuncio_id uuid not null references public.guia_anuncios(id) on delete cascade,
  dia date not null,
  visitante text not null,
  rede text,
  pagina text,
  clicou boolean not null default false,
  primary key (anuncio_id, dia, visitante)
);
create index if not exists guia_anuncios_vistos_rede on public.guia_anuncios_vistos (dia, rede);
alter table public.guia_anuncios_vistos enable row level security;
revoke all on public.guia_anuncios_vistos from anon, authenticated;

-- está no ar hoje?
create or replace function public.guia_anuncio_no_ar(a public.guia_anuncios)
returns boolean language sql stable set search_path = public as $$
  select a.ativo and a.inicio <= (now() at time zone 'America/Sao_Paulo')::date
     and (a.fim is null or a.fim >= (now() at time zone 'America/Sao_Paulo')::date);
$$;

-- público: o que aparece numa página. Sem cidade (o índice) só entra anúncio de todas as cidades.
-- Anúncio de uma categoria só entra na página daquela categoria e na dos salões dela.
create or replace function public.guia_anuncios_da_pagina(cidade_ text default null, categoria_ text default null, posicao_ text default 'lista')
returns jsonb
language sql
stable
security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'anunciante', a.anunciante, 'titulo', a.titulo, 'texto', a.texto,
      'imagem', a.imagem_url, 'link', a.link, 'botao', a.botao) order by a.criado_em), '[]'::jsonb)
  from (
    select * from public.guia_anuncios a
    where public.guia_anuncio_no_ar(a)
      and coalesce(posicao_, 'lista') = any(a.posicoes)
      and (a.cidades is null or lower(coalesce(cidade_, '')) = any(a.cidades))
      and (a.categorias is null or lower(coalesce(categoria_, '')) = any(a.categorias))
    order by a.criado_em desc limit 6) a;
$$;
revoke execute on function public.guia_anuncios_da_pagina(text, text, text) from public;
grant execute on function public.guia_anuncios_da_pagina(text, text, text) to anon, authenticated;

-- público: anota que o anúncio foi visto ou clicado. Nunca devolve nada nem dá erro: é "manda e esquece".
create or replace function public.guia_anuncio_contar(anuncio_ uuid, o_que text, pagina_ text default null)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  cab jsonb; ua text; ip text; sal_ text; visitante_ text; rede_ text;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  pag text := left(coalesce(pagina_, ''), 200);
begin
  if anuncio_ is null or o_que not in ('visto', 'clique') then return; end if;
  if not exists (select 1 from public.guia_anuncios a where a.id = anuncio_ and public.guia_anuncio_no_ar(a)) then return; end if;
  if pag !~ '^/[a-z0-9/_-]{0,200}$' then pag := null; end if;
  begin cab := current_setting('request.headers', true)::jsonb; exception when others then cab := null; end;
  ua := coalesce(cab ->> 'user-agent', '');
  if public.site_eh_robo(ua) then return; end if;
  ip := coalesce(nullif(cab ->> 'cf-connecting-ip', ''), nullif(cab ->> 'x-real-ip', ''), nullif(btrim(split_part(coalesce(cab ->> 'x-forwarded-for', ''), ',', 1)), ''), '');
  -- o mesmo sal do dia das métricas do site: o de ontem já foi apagado, então o código de ontem não se refaz
  insert into public.site_sal (dia) values (hoje) on conflict (dia) do nothing;
  if found then delete from public.site_sal where dia < hoje; end if;
  select sal into sal_ from public.site_sal where dia = hoje;
  visitante_ := left(encode(sha256(convert_to(coalesce(sal_, '') || '|' || ip || '|' || ua, 'UTF8')), 'hex'), 16);
  rede_ := left(encode(sha256(convert_to(coalesce(sal_, '') || '|' || public.rede_do_ip(ip), 'UTF8')), 'hex'), 16);
  -- quem manda demais é ignorado: por rede e um teto geral do dia
  if (select count(*) from public.guia_anuncios_vistos where dia = hoje and rede = rede_) >= 200 then return; end if;
  if (select count(*) from public.guia_anuncios_vistos where dia = hoje) >= 100000 then return; end if;
  insert into public.guia_anuncios_vistos (anuncio_id, dia, visitante, rede, pagina, clicou)
  values (anuncio_, hoje, visitante_, rede_, pag, o_que = 'clique')
  on conflict (anuncio_id, dia, visitante) do update set clicou = public.guia_anuncios_vistos.clicou or excluded.clicou;
exception when others then
  return;   -- contar nunca atrapalha a página
end;
$$;
revoke execute on function public.guia_anuncio_contar(uuid, text, text) from public;
grant execute on function public.guia_anuncio_contar(uuid, text, text) to anon, authenticated;

-- a lista da Plataforma, com os números
create or replace function public.plataforma_guia_anuncios()
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(t) order by t.ordem, t.criado_em desc) from (
      select a.id, a.anunciante, a.titulo, a.texto, a.imagem_url as imagem, a.link, a.botao, a.cidades, a.categorias, a.posicoes,
             a.inicio, a.fim, a.ativo, a.criado_em,
             case when not a.ativo then 'pausado' when a.inicio > hoje then 'agendado' when a.fim is not null and a.fim < hoje then 'encerrado' else 'no_ar' end as situacao,
             case when not a.ativo then 2 when a.inicio > hoje then 1 when a.fim is not null and a.fim < hoje then 3 else 0 end as ordem,
             coalesce(v.vistas, 0) as vistas, coalesce(v.cliques, 0) as cliques,
             coalesce(v.vistas_7, 0) as vistas_7, coalesce(v.cliques_7, 0) as cliques_7, v.ultimo_dia
      from public.guia_anuncios a
      left join lateral (
        select count(*) as vistas, count(*) filter (where x.clicou) as cliques,
               count(*) filter (where x.dia > hoje - 7) as vistas_7, count(*) filter (where x.clicou and x.dia > hoje - 7) as cliques_7,
               max(x.dia) as ultimo_dia
        from public.guia_anuncios_vistos x where x.anuncio_id = a.id) v on true) t), '[]'::jsonb);
end;
$$;
revoke execute on function public.plataforma_guia_anuncios() from public, anon;
grant execute on function public.plataforma_guia_anuncios() to authenticated;

-- cria (id_ nulo) ou altera. Devolve { ok, id } ou { ok: false, motivo }.
create or replace function public.plataforma_guia_anuncio_salvar(id_ uuid, dados jsonb)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  d jsonb := coalesce(dados, '{}'::jsonb);
  limpo text; anunciante_ text; titulo_ text; texto_ text; imagem_ text; link_ text; botao_ text;
  cidades_ text[]; categorias_ text[]; posicoes_ text[]; inicio_ date; fim_ date; novo uuid;
  cats text[] := array['beleza', 'cabelo', 'unhas', 'cilios', 'sobrancelhas', 'estetica', 'maquiagem'];
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  anunciante_ := btrim(regexp_replace(coalesce(d ->> 'anunciante', ''), '\s+', ' ', 'g'));
  titulo_ := btrim(regexp_replace(coalesce(d ->> 'titulo', ''), '\s+', ' ', 'g'));
  texto_ := nullif(btrim(regexp_replace(coalesce(d ->> 'texto', ''), '\s+', ' ', 'g')), '');
  imagem_ := nullif(btrim(coalesce(d ->> 'imagem', '')), '');
  link_ := btrim(coalesce(d ->> 'link', ''));
  botao_ := coalesce(nullif(btrim(coalesce(d ->> 'botao', '')), ''), 'Saiba mais');
  if anunciante_ = '' then return jsonb_build_object('ok', false, 'motivo', 'Diga quem é o anunciante: o nome aparece ao lado de "Publicidade".'); end if;
  if length(anunciante_) > 80 then return jsonb_build_object('ok', false, 'motivo', 'O nome do anunciante passa de 80 letras.'); end if;
  if titulo_ = '' then return jsonb_build_object('ok', false, 'motivo', 'O anúncio precisa de um título.'); end if;
  if length(titulo_) > 70 then return jsonb_build_object('ok', false, 'motivo', 'O título passa de 70 letras.'); end if;
  if length(coalesce(texto_, '')) > 160 then return jsonb_build_object('ok', false, 'motivo', 'O texto passa de 160 letras.'); end if;
  if length(botao_) > 26 then return jsonb_build_object('ok', false, 'motivo', 'O texto do botão passa de 26 letras.'); end if;
  if link_ !~ '^https://[^[:space:]]+\.[^[:space:]]+$' or length(link_) > 500 then
    return jsonb_build_object('ok', false, 'motivo', 'O link precisa começar com https:// e ser um endereço completo.');
  end if;
  if imagem_ is not null and imagem_ !~ '^https://' then return jsonb_build_object('ok', false, 'motivo', 'A imagem não foi enviada direito. Escolha o arquivo de novo.'); end if;
  begin
    inicio_ := coalesce(nullif(d ->> 'inicio', '')::date, (now() at time zone 'America/Sao_Paulo')::date);
    fim_ := nullif(d ->> 'fim', '')::date;
  exception when others then return jsonb_build_object('ok', false, 'motivo', 'Data inválida.'); end;
  if fim_ is not null and fim_ < inicio_ then return jsonb_build_object('ok', false, 'motivo', 'A data de término é antes da data de início.'); end if;
  select array_agg(distinct lower(x)) into cidades_ from jsonb_array_elements_text(case when jsonb_typeof(d -> 'cidades') = 'array' then d -> 'cidades' else '[]'::jsonb end) x where btrim(x) <> '';
  select array_agg(distinct lower(x)) into categorias_ from jsonb_array_elements_text(case when jsonb_typeof(d -> 'categorias') = 'array' then d -> 'categorias' else '[]'::jsonb end) x where btrim(x) <> '';
  select array_agg(distinct x) into posicoes_ from jsonb_array_elements_text(case when jsonb_typeof(d -> 'posicoes') = 'array' then d -> 'posicoes' else '[]'::jsonb end) x;
  if posicoes_ is null then posicoes_ := array['lista', 'salao']; end if;
  if not posicoes_ <@ array['lista', 'salao'] then return jsonb_build_object('ok', false, 'motivo', 'Lugar da página desconhecido.'); end if;
  if categorias_ is not null and not categorias_ <@ cats then return jsonb_build_object('ok', false, 'motivo', 'Categoria desconhecida.'); end if;
  if cidades_ is not null then
    select x into limpo from unnest(cidades_) x where not exists (select 1 from public.guia_lugares l where l.cidade_slug = x) limit 1;
    if limpo is not null then return jsonb_build_object('ok', false, 'motivo', format('A cidade "%s" não está no guia.', limpo)); end if;
  end if;
  if id_ is null then
    insert into public.guia_anuncios (anunciante, titulo, texto, imagem_url, link, botao, cidades, categorias, posicoes, inicio, fim, ativo, criado_por)
    values (anunciante_, titulo_, texto_, imagem_, link_, botao_, cidades_, categorias_, posicoes_, inicio_, fim_, coalesce((d ->> 'ativo')::boolean, true), auth.uid())
    returning id into novo;
  else
    update public.guia_anuncios set anunciante = anunciante_, titulo = titulo_, texto = texto_, imagem_url = imagem_, link = link_, botao = botao_,
           cidades = cidades_, categorias = categorias_, posicoes = posicoes_, inicio = inicio_, fim = fim_,
           ativo = coalesce((d ->> 'ativo')::boolean, ativo), atualizado_em = now()
     where id = id_ returning id into novo;
    if novo is null then return jsonb_build_object('ok', false, 'motivo', 'Anúncio não encontrado. Pode ter sido apagado.'); end if;
  end if;
  return jsonb_build_object('ok', true, 'id', novo);
end;
$$;
revoke execute on function public.plataforma_guia_anuncio_salvar(uuid, jsonb) from public, anon;
grant execute on function public.plataforma_guia_anuncio_salvar(uuid, jsonb) to authenticated;

-- pausar e retomar sem abrir o formulário
create or replace function public.plataforma_guia_anuncio_ligar(id_ uuid, ligado boolean)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  update public.guia_anuncios set ativo = coalesce(ligado, false), atualizado_em = now() where id = id_;
  return jsonb_build_object('ok', found);
end;
$$;
revoke execute on function public.plataforma_guia_anuncio_ligar(uuid, boolean) from public, anon;
grant execute on function public.plataforma_guia_anuncio_ligar(uuid, boolean) to authenticated;

create or replace function public.plataforma_guia_anuncio_apagar(id_ uuid)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  delete from public.guia_anuncios where id = id_;   -- os números vão junto (on delete cascade)
  return jsonb_build_object('ok', found);
end;
$$;
revoke execute on function public.plataforma_guia_anuncio_apagar(uuid) from public, anon;
grant execute on function public.plataforma_guia_anuncio_apagar(uuid) to authenticated;
