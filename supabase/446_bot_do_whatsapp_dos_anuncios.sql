-- 446: o bot do WhatsApp dos anúncios do guia.
--
-- O botão de um anúncio pode chamar um WhatsApp. Com esta migração, esse WhatsApp pode ser um número da própria MIMO,
-- só para isso, atendido por uma assistente virtual que conhece a oferta de cada anúncio. O que ela sabe é escrito na
-- Plataforma (Guia › Publicidade), em dois níveis:
--
--   anuncios_bot_config          uma linha: o número, o nome da assistente, a orientação geral, quem da equipe é avisado
--   guia_anuncios.bot_ligado     este anúncio chama o bot
--   guia_anuncios.bot_frase      a mensagem que já vai escrita quando a pessoa toca no botão; é por ela que o bot sabe
--                                de qual anúncio a pessoa veio
--   guia_anuncios.bot_contexto   o que o bot precisa saber daquela oferta
--
-- Quando o anúncio chama o bot, o link dele é montado aqui (wa.me com o número e a frase); a página pública não muda.
--
--   anuncios_bot_conversas / anuncios_bot_mensagens   as conversas (uma por telefone) e as mensagens
--   anuncios_bot_entrada / _saida / _fromme / _equipe_mensagem / _apagar   o que o webhook e a função Edge usam (service_role)
--   plataforma_anuncios_bot* a tela da Plataforma
--
-- É a pessoa que escreve primeiro, sempre: o bot nunca inicia conversa nem dispara nada.

create table if not exists public.anuncios_bot_config (
  id integer primary key default 1 check (id = 1),
  ligado boolean not null default false,
  nome text not null default 'Nina' check (length(nome) between 2 and 40),
  numero text check (numero is null or numero ~ '^[1-9][0-9]{9,14}$'),
  instancia text not null default 'mimo-anuncios' check (instancia ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  numero_avisos text check (numero_avisos is null or numero_avisos ~ '^[1-9][0-9]{9,14}$'),
  provedor text not null default 'groq' check (provedor in ('groq', 'claude')),
  modelo text check (modelo is null or modelo ~ '^[a-zA-Z0-9._/:-]{2,80}$'),
  orientacao text not null default $o$Você é a {nome}, assistente virtual que atende pelo WhatsApp quem tocou num anúncio do guia de salões da MIMO.

Seu tom: simpático, direto e natural, como uma boa atendente. Mensagens curtas, uma pergunta por vez, no máximo um emoji. Português do Brasil.

Como conversar:
- Na primeira resposta diga o seu nome e que é uma assistente virtual, e já responda o que a pessoa perguntou.
- Responda só com o que está em "A OFERTA". Preço, prazo, condição, endereço e estoque: só o que estiver escrito ali. Se não estiver, diga que vai confirmar com a equipe e marque quer_humano.
- Nunca invente desconto, brinde ou promessa de resultado. Nunca peça senha nem dados de cartão.
- Quando a pessoa quiser comprar, reservar, fechar ou falar com alguém, diga que uma pessoa da equipe continua a conversa por aqui e marque quer_humano.
- Se ela mandar foto, áudio ou figurinha, peça em texto com gentileza.
- Se o assunto não tiver nada a ver com a oferta, diga com gentileza que você só cuida desse atendimento.$o$ check (length(orientacao) between 20 and 6000),
  silencio_min integer not null default 120 check (silencio_min between 5 and 1440),
  teto_dia integer not null default 40 check (teto_dia between 5 and 200),
  atualizado_em timestamptz not null default now()
);
insert into public.anuncios_bot_config (id) values (1) on conflict (id) do nothing;
alter table public.anuncios_bot_config enable row level security;

alter table public.guia_anuncios add column if not exists bot_ligado boolean not null default false;
alter table public.guia_anuncios add column if not exists bot_frase text check (bot_frase is null or length(bot_frase) <= 160);
alter table public.guia_anuncios add column if not exists bot_contexto text check (bot_contexto is null or length(bot_contexto) <= 6000);

create table if not exists public.anuncios_bot_conversas (
  id bigint generated always as identity primary key,
  telefone text not null,
  chave text not null unique,                 -- o telefone do jeito que compara (com e sem o 9); nas de teste, o próprio "telefone"
  nome text,
  anuncio_id uuid references public.guia_anuncios (id) on delete set null,
  teste boolean not null default false,
  pausada boolean not null default false,
  humano_ate timestamptz,                     -- alguém da equipe escreveu: o bot fica quieto até aqui
  pediu_humano_em timestamptz,
  respostas_dia integer not null default 0,
  dia date,
  criada_em timestamptz not null default now(),
  ultima_em timestamptz not null default now()
);
create index if not exists anuncios_bot_conversas_ultima on public.anuncios_bot_conversas (ultima_em desc);
create index if not exists anuncios_bot_conversas_anuncio on public.anuncios_bot_conversas (anuncio_id);
alter table public.anuncios_bot_conversas enable row level security;

create table if not exists public.anuncios_bot_mensagens (
  id bigint generated always as identity primary key,
  conversa_id bigint not null references public.anuncios_bot_conversas (id) on delete cascade,
  de text not null check (de in ('cliente', 'bot', 'equipe')),
  texto text not null,
  em timestamptz not null default now()
);
create index if not exists anuncios_bot_mensagens_conversa on public.anuncios_bot_mensagens (conversa_id, id);
alter table public.anuncios_bot_mensagens enable row level security;

-- o texto do jeito que compara: minúsculas, sem acento, sem pontuação
create or replace function public.anuncios_bot_norma(t text)
returns text language sql immutable set search_path = public as $$
  select btrim(regexp_replace(regexp_replace(translate(lower(coalesce(t, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '[^a-z0-9]+', ' ', 'g'), '\s+', ' ', 'g'));
$$;

-- o link do botão: wa.me com o número e a frase já escrita
create or replace function public.anuncios_bot_link(numero_ text, frase_ text)
returns text language sql immutable set search_path = public as $$
  select 'https://wa.me/' || numero_ || '?text=' || coalesce((
    select string_agg(case when c ~ '^[A-Za-z0-9_.~-]$' then c else upper(regexp_replace(encode(convert_to(c, 'UTF8'), 'hex'), '(..)', '%\1', 'g')) end, '' order by o)
      from regexp_split_to_table(coalesce(frase_, ''), '') with ordinality x(c, o)), '');
$$;

-- chega uma mensagem: acha (ou abre) a conversa, descobre o anúncio pela frase, grava e devolve o que o bot precisa
create or replace function public.anuncios_bot_entrada(tel_ text, texto_ text, nome_ text default null, teste_ boolean default false, anuncio_ uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cfg public.anuncios_bot_config; cv public.anuncios_bot_conversas; a public.guia_anuncios;
  k text := coalesce(public.guia_whats_chave(tel_), left(btrim(coalesce(tel_, '')), 60));
  t text := left(btrim(coalesce(texto_, '')), 4000);
  n text := public.anuncios_bot_norma(texto_);
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  achado uuid; primeira boolean := false;
begin
  if k = '' or t = '' then return jsonb_build_object('ok', false, 'motivo', 'vazio'); end if;
  select * into cfg from public.anuncios_bot_config where id = 1;
  select * into cv from public.anuncios_bot_conversas c where c.chave = k;
  if cv.id is null then
    insert into public.anuncios_bot_conversas (telefone, chave, nome, teste) values (left(tel_, 60), k, nullif(left(btrim(coalesce(nome_, '')), 80), ''), teste_)
    returning * into cv;
    primeira := true;
  end if;
  -- de qual anúncio ela veio: o que o simulador escolheu; senão a frase do botão; senão o único anúncio com bot no ar
  if anuncio_ is not null then achado := anuncio_;
  else
    select x.id into achado from public.guia_anuncios x
     where x.bot_ligado and length(public.anuncios_bot_norma(x.bot_frase)) >= 8 and n like '%' || public.anuncios_bot_norma(x.bot_frase) || '%'
     order by length(x.bot_frase) desc limit 1;
    if achado is null and cv.anuncio_id is null and (select count(*) from public.guia_anuncios x where x.bot_ligado and public.guia_anuncio_no_ar(x)) = 1 then
      select x.id into achado from public.guia_anuncios x where x.bot_ligado and public.guia_anuncio_no_ar(x);
    end if;
  end if;
  update public.anuncios_bot_conversas c set
    anuncio_id = coalesce(achado, c.anuncio_id), ultima_em = now(),
    respostas_dia = case when c.dia is distinct from hoje then 0 else c.respostas_dia end, dia = hoje
   where c.id = cv.id returning * into cv;
  insert into public.anuncios_bot_mensagens (conversa_id, de, texto) values (cv.id, 'cliente', t);
  select * into a from public.guia_anuncios x where x.id = cv.anuncio_id;
  return jsonb_build_object('ok', true,
    'config', jsonb_build_object('ligado', cfg.ligado, 'nome', cfg.nome, 'provedor', cfg.provedor, 'modelo', cfg.modelo, 'orientacao', cfg.orientacao,
                                 'numero_avisos', cfg.numero_avisos, 'instancia', cfg.instancia),
    'conversa', jsonb_build_object('id', cv.id, 'primeira', primeira, 'nome', cv.nome, 'teste', cv.teste,
                                   'calada', cv.pausada or coalesce(cv.humano_ate > now(), false),
                                   'teto', cv.respostas_dia >= cfg.teto_dia, 'pediu_humano', cv.pediu_humano_em is not null),
    'anuncio', case when a.id is null then null else jsonb_build_object('id', a.id, 'anunciante', a.anunciante, 'titulo', a.titulo, 'texto', a.texto, 'contexto', a.bot_contexto) end,
    'ofertas', coalesce((select jsonb_agg(jsonb_build_object('anunciante', x.anunciante, 'titulo', x.titulo, 'texto', x.texto) order by x.criado_em desc)
                           from public.guia_anuncios x where x.bot_ligado and public.guia_anuncio_no_ar(x)), '[]'::jsonb),
    'historico', coalesce((select jsonb_agg(jsonb_build_object('de', h.de, 'texto', h.texto) order by h.id)
                             from (select m.id, m.de, m.texto from public.anuncios_bot_mensagens m where m.conversa_id = cv.id order by m.id desc limit 24) h), '[]'::jsonb));
end;
$$;

-- o bot respondeu: grava, conta a resposta do dia e diz se é hora de avisar a equipe (uma vez a cada 12 horas)
create or replace function public.anuncios_bot_saida(conversa_ bigint, texto_ text, quer_humano_ boolean default false, nome_ text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cv public.anuncios_bot_conversas; avisar boolean := false; t text := left(btrim(coalesce(texto_, '')), 4000);
begin
  select * into cv from public.anuncios_bot_conversas c where c.id = conversa_ for update;
  if cv.id is null then return jsonb_build_object('ok', false); end if;
  if t <> '' then insert into public.anuncios_bot_mensagens (conversa_id, de, texto) values (cv.id, 'bot', t); end if;
  avisar := coalesce(quer_humano_, false) and (cv.pediu_humano_em is null or cv.pediu_humano_em < now() - interval '12 hours');
  update public.anuncios_bot_conversas c set
    respostas_dia = c.respostas_dia + case when t <> '' then 1 else 0 end, ultima_em = now(),
    nome = coalesce(c.nome, nullif(left(btrim(coalesce(nome_, '')), 80), '')),
    pediu_humano_em = case when avisar then now() else c.pediu_humano_em end
   where c.id = cv.id;
  return jsonb_build_object('ok', true, 'avisar', avisar);
end;
$$;

-- saiu uma mensagem do nosso número: é o eco do que o bot ou o painel mandou, ou alguém da equipe pelo celular do chip
create or replace function public.anuncios_bot_fromme(tel_ text, texto_ text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k text := public.guia_whats_chave(tel_); cv public.anuncios_bot_conversas;
  t text := left(btrim(coalesce(texto_, '')), 4000);
  min integer := coalesce((select silencio_min from public.anuncios_bot_config where id = 1), 120);
begin
  if k is null or t = '' then return jsonb_build_object('eco', true); end if;
  select * into cv from public.anuncios_bot_conversas c where c.chave = k;
  if cv.id is null then return jsonb_build_object('eco', true); end if;   -- a equipe escrevendo para alguém que não é conversa do bot
  if exists (select 1 from public.anuncios_bot_mensagens m where m.conversa_id = cv.id and m.de in ('bot', 'equipe') and btrim(m.texto) = t and m.em > now() - interval '5 minutes') then
    return jsonb_build_object('eco', true, 'id', cv.id);
  end if;
  insert into public.anuncios_bot_mensagens (conversa_id, de, texto) values (cv.id, 'equipe', t);
  update public.anuncios_bot_conversas c set humano_ate = now() + make_interval(mins => min), ultima_em = now() where c.id = cv.id;
  return jsonb_build_object('eco', false, 'intervencao', true, 'id', cv.id);
end;
$$;

-- a equipe respondeu pelo painel (a função Edge já mandou pelo WhatsApp): grava e o bot fica quieto
create or replace function public.anuncios_bot_equipe_mensagem(id_ bigint, texto_ text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare min integer := coalesce((select silencio_min from public.anuncios_bot_config where id = 1), 120); ate timestamptz;
begin
  insert into public.anuncios_bot_mensagens (conversa_id, de, texto) values (id_, 'equipe', left(btrim(coalesce(texto_, '')), 4000));
  update public.anuncios_bot_conversas c set humano_ate = now() + make_interval(mins => min), ultima_em = now() where c.id = id_ returning c.humano_ate into ate;
  return jsonb_build_object('ok', true, 'humano_ate', ate);
end;
$$;

create or replace function public.anuncios_bot_apagar(tel_ text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k text := coalesce(public.guia_whats_chave(tel_), left(btrim(coalesce(tel_, '')), 60)); n integer;
begin
  delete from public.anuncios_bot_conversas c where c.chave = k;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'apagadas', n);
end;
$$;

revoke execute on function public.anuncios_bot_entrada(text, text, text, boolean, uuid) from public, anon, authenticated;
revoke execute on function public.anuncios_bot_saida(bigint, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.anuncios_bot_fromme(text, text) from public, anon, authenticated;
revoke execute on function public.anuncios_bot_equipe_mensagem(bigint, text) from public, anon, authenticated;
revoke execute on function public.anuncios_bot_apagar(text) from public, anon, authenticated;
grant execute on function public.anuncios_bot_entrada(text, text, text, boolean, uuid) to service_role;
grant execute on function public.anuncios_bot_saida(bigint, text, boolean, text) to service_role;
grant execute on function public.anuncios_bot_fromme(text, text) to service_role;
grant execute on function public.anuncios_bot_equipe_mensagem(bigint, text) to service_role;
grant execute on function public.anuncios_bot_apagar(text) to service_role;

-- ---- a Plataforma ----------------------------------------------------------------------------------------------------
create or replace function public.plataforma_anuncios_bot()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare cfg public.anuncios_bot_config; hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  select * into cfg from public.anuncios_bot_config where id = 1;
  return jsonb_build_object(
    'config', to_jsonb(cfg) - 'id',
    'numeros', (select jsonb_build_object(
        'conversas', count(*), 'hoje', count(*) filter (where (c.ultima_em at time zone 'America/Sao_Paulo')::date = hoje),
        'pediram_pessoa', count(*) filter (where c.pediu_humano_em is not null),
        'esperando', count(*) filter (where c.pediu_humano_em is not null and coalesce((select m.de from public.anuncios_bot_mensagens m where m.conversa_id = c.id order by m.id desc limit 1), '') <> 'equipe'))
      from public.anuncios_bot_conversas c where not c.teste),
    'anuncios', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'anunciante', a.anunciante, 'titulo', a.titulo, 'no_ar', public.guia_anuncio_no_ar(a)) order by a.criado_em desc)
                            from public.guia_anuncios a where a.bot_ligado), '[]'::jsonb),
    'conversas', coalesce((select jsonb_agg(to_jsonb(t) order by t.ultima_em desc) from (
        select c.id, c.telefone, c.nome, c.pausada, coalesce(c.humano_ate > now(), false) as com_a_equipe, c.pediu_humano_em, c.criada_em, c.ultima_em,
               a.titulo as anuncio, a.anunciante,
               u.texto as ultima_texto, u.de as ultima_de, (select count(*) from public.anuncios_bot_mensagens m where m.conversa_id = c.id) as mensagens
          from public.anuncios_bot_conversas c
          left join public.guia_anuncios a on a.id = c.anuncio_id
          left join lateral (select m.texto, m.de from public.anuncios_bot_mensagens m where m.conversa_id = c.id order by m.id desc limit 1) u on true
         where not c.teste order by c.ultima_em desc limit 120) t), '[]'::jsonb));
end;
$$;

create or replace function public.plataforma_anuncios_bot_conversa(id_ bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  return (select jsonb_build_object('id', c.id, 'telefone', c.telefone, 'nome', c.nome, 'pausada', c.pausada, 'com_a_equipe', coalesce(c.humano_ate > now(), false),
                 'humano_ate', c.humano_ate, 'pediu_humano_em', c.pediu_humano_em, 'anuncio', a.titulo, 'anunciante', a.anunciante,
                 'mensagens', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'de', m.de, 'texto', m.texto, 'em', m.em) order by m.id) from public.anuncios_bot_mensagens m where m.conversa_id = c.id), '[]'::jsonb))
            from public.anuncios_bot_conversas c left join public.guia_anuncios a on a.id = c.anuncio_id where c.id = id_);
end;
$$;

-- salva a configuração; se o número mudou, os links dos anúncios que chamam o bot mudam junto
create or replace function public.plataforma_anuncios_bot_salvar(dados jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d jsonb := coalesce(dados, '{}'::jsonb); cfg public.anuncios_bot_config;
  numero_ text; avisos_ text; nome_ text; orient_ text; prov_ text; modelo_ text; sil_ integer; teto_ integer; ligado_ boolean;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  select * into cfg from public.anuncios_bot_config where id = 1;
  numero_ := case when d ? 'numero' then nullif(regexp_replace(coalesce(d ->> 'numero', ''), '\D', '', 'g'), '') else cfg.numero end;
  avisos_ := case when d ? 'numero_avisos' then nullif(regexp_replace(coalesce(d ->> 'numero_avisos', ''), '\D', '', 'g'), '') else cfg.numero_avisos end;
  -- número brasileiro digitado sem o 55
  if numero_ is not null and length(numero_) in (10, 11) then numero_ := '55' || numero_; end if;
  if avisos_ is not null and length(avisos_) in (10, 11) then avisos_ := '55' || avisos_; end if;
  nome_ := case when d ? 'nome' then btrim(coalesce(d ->> 'nome', '')) else cfg.nome end;
  orient_ := case when d ? 'orientacao' then btrim(coalesce(d ->> 'orientacao', '')) else cfg.orientacao end;
  prov_ := coalesce(nullif(d ->> 'provedor', ''), cfg.provedor);
  modelo_ := case when d ? 'modelo' then nullif(btrim(coalesce(d ->> 'modelo', '')), '') else cfg.modelo end;
  sil_ := coalesce(nullif(d ->> 'silencio_min', '')::integer, cfg.silencio_min);
  teto_ := coalesce(nullif(d ->> 'teto_dia', '')::integer, cfg.teto_dia);
  ligado_ := coalesce((d ->> 'ligado')::boolean, cfg.ligado);
  if numero_ is not null and numero_ !~ '^[1-9][0-9]{9,14}$' then return jsonb_build_object('ok', false, 'motivo', 'O número do bot não parece um WhatsApp válido. Use o DDD e o número.'); end if;
  if avisos_ is not null and avisos_ !~ '^[1-9][0-9]{9,14}$' then return jsonb_build_object('ok', false, 'motivo', 'O número que recebe os avisos não parece um WhatsApp válido.'); end if;
  if numero_ is not null and numero_ = avisos_ then return jsonb_build_object('ok', false, 'motivo', 'O número que recebe os avisos precisa ser outro: o bot não manda aviso para ele mesmo.'); end if;
  if length(nome_) not between 2 and 40 then return jsonb_build_object('ok', false, 'motivo', 'O nome da assistente precisa ter de 2 a 40 letras.'); end if;
  if length(orient_) not between 20 and 6000 then return jsonb_build_object('ok', false, 'motivo', 'A orientação precisa ter de 20 a 6000 letras.'); end if;
  if prov_ not in ('groq', 'claude') then return jsonb_build_object('ok', false, 'motivo', 'IA desconhecida.'); end if;
  if modelo_ is not null and modelo_ !~ '^[a-zA-Z0-9._/:-]{2,80}$' then return jsonb_build_object('ok', false, 'motivo', 'Modelo inválido.'); end if;
  if sil_ not between 5 and 1440 then return jsonb_build_object('ok', false, 'motivo', 'O silêncio depois da equipe vai de 5 minutos a 24 horas.'); end if;
  if teto_ not between 5 and 200 then return jsonb_build_object('ok', false, 'motivo', 'O teto de respostas por dia vai de 5 a 200.'); end if;
  if ligado_ and numero_ is null then return jsonb_build_object('ok', false, 'motivo', 'Informe o número do bot antes de ligar.'); end if;
  if numero_ is null and exists (select 1 from public.guia_anuncios a where a.bot_ligado) then
    return jsonb_build_object('ok', false, 'motivo', 'Há anúncios que chamam o bot. Tire o bot deles antes de apagar o número.');
  end if;
  update public.anuncios_bot_config set ligado = ligado_, nome = nome_, numero = numero_, numero_avisos = avisos_, provedor = prov_, modelo = modelo_,
         orientacao = orient_, silencio_min = sil_, teto_dia = teto_, atualizado_em = now() where id = 1;
  if numero_ is distinct from cfg.numero and numero_ is not null then
    update public.guia_anuncios a set link = public.anuncios_bot_link(numero_, a.bot_frase), atualizado_em = now() where a.bot_ligado;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- pausar o bot numa conversa, ou devolver a conversa a ele
create or replace function public.plataforma_anuncios_bot_pausar(id_ bigint, pausada_ boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  update public.anuncios_bot_conversas c set pausada = coalesce(pausada_, false), humano_ate = case when coalesce(pausada_, false) then c.humano_ate else null end where c.id = id_;
  return jsonb_build_object('ok', found);
end;
$$;

create or replace function public.plataforma_anuncios_bot_apagar(id_ bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  delete from public.anuncios_bot_conversas c where c.id = id_;
  return jsonb_build_object('ok', found);
end;
$$;

revoke execute on function public.plataforma_anuncios_bot() from public, anon;
revoke execute on function public.plataforma_anuncios_bot_conversa(bigint) from public, anon;
revoke execute on function public.plataforma_anuncios_bot_salvar(jsonb) from public, anon;
revoke execute on function public.plataforma_anuncios_bot_pausar(bigint, boolean) from public, anon;
revoke execute on function public.plataforma_anuncios_bot_apagar(bigint) from public, anon;
grant execute on function public.plataforma_anuncios_bot() to authenticated;
grant execute on function public.plataforma_anuncios_bot_conversa(bigint) to authenticated;
grant execute on function public.plataforma_anuncios_bot_salvar(jsonb) to authenticated;
grant execute on function public.plataforma_anuncios_bot_pausar(bigint, boolean) to authenticated;
grant execute on function public.plataforma_anuncios_bot_apagar(bigint) to authenticated;

-- ---- o anúncio: os campos do bot no cadastro e na lista -----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.plataforma_guia_anuncio_salvar(id_ uuid, dados jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  d jsonb := coalesce(dados, '{}'::jsonb);
  limpo text; anunciante_ text; titulo_ text; texto_ text; imagem_ text; link_ text; botao_ text;
  cidades_ text[]; categorias_ text[]; posicoes_ text[]; inicio_ date; fim_ date; novo uuid;
  bot_ boolean; frase_ text; contexto_ text; numero_bot text;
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
  -- 446: o botão chama o bot do WhatsApp. O link é montado aqui, com o número do bot e a frase que já vai escrita.
  bot_ := coalesce((d ->> 'bot_ligado')::boolean, false);
  frase_ := nullif(btrim(regexp_replace(coalesce(d ->> 'bot_frase', ''), '\s+', ' ', 'g')), '');
  contexto_ := nullif(btrim(coalesce(d ->> 'bot_contexto', '')), '');
  if bot_ then
    select numero into numero_bot from public.anuncios_bot_config where id = 1;
    if numero_bot is null then return jsonb_build_object('ok', false, 'motivo', 'Cadastre primeiro o número do bot, em Bot do WhatsApp.'); end if;
    if frase_ is null or length(public.anuncios_bot_norma(frase_)) < 8 then return jsonb_build_object('ok', false, 'motivo', 'Escreva a mensagem que já vai pronta no WhatsApp (pelo menos duas ou três palavras): é por ela que o bot sabe de qual anúncio a pessoa veio.'); end if;
    if length(frase_) > 160 then return jsonb_build_object('ok', false, 'motivo', 'A mensagem pronta passa de 160 letras.'); end if;
    if contexto_ is null or length(contexto_) < 20 then return jsonb_build_object('ok', false, 'motivo', 'Escreva o que o bot precisa saber da oferta: sem isso ele não tem o que responder.'); end if;
    if length(contexto_) > 6000 then return jsonb_build_object('ok', false, 'motivo', 'O que o bot precisa saber passa de 6000 letras.'); end if;
    if exists (select 1 from public.guia_anuncios x where x.bot_ligado and x.id is distinct from id_
                 and (public.anuncios_bot_norma(x.bot_frase) like '%' || public.anuncios_bot_norma(frase_) || '%' or public.anuncios_bot_norma(frase_) like '%' || public.anuncios_bot_norma(x.bot_frase) || '%')) then
      return jsonb_build_object('ok', false, 'motivo', 'Outro anúncio já usa uma mensagem pronta igual ou muito parecida. Mude a frase para o bot saber qual é qual.');
    end if;
    link_ := public.anuncios_bot_link(numero_bot, frase_);
  end if;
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
    insert into public.guia_anuncios (anunciante, titulo, texto, imagem_url, link, botao, cidades, categorias, posicoes, inicio, fim, ativo, criado_por, bot_ligado, bot_frase, bot_contexto)
    values (anunciante_, titulo_, texto_, imagem_, link_, botao_, cidades_, categorias_, posicoes_, inicio_, fim_, coalesce((d ->> 'ativo')::boolean, true), auth.uid(), bot_, frase_, contexto_)
    returning id into novo;
  else
    update public.guia_anuncios set anunciante = anunciante_, titulo = titulo_, texto = texto_, imagem_url = imagem_, link = link_, botao = botao_,
           cidades = cidades_, categorias = categorias_, posicoes = posicoes_, inicio = inicio_, fim = fim_,
           bot_ligado = bot_, bot_frase = frase_, bot_contexto = contexto_,
           ativo = coalesce((d ->> 'ativo')::boolean, ativo), atualizado_em = now()
     where id = id_ returning id into novo;
    if novo is null then return jsonb_build_object('ok', false, 'motivo', 'Anúncio não encontrado. Pode ter sido apagado.'); end if;
  end if;
  return jsonb_build_object('ok', true, 'id', novo);
end;
$function$;

CREATE OR REPLACE FUNCTION public.plataforma_guia_anuncios()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(t) order by t.ordem, t.criado_em desc) from (
      select a.id, a.anunciante, a.titulo, a.texto, a.imagem_url as imagem, a.link, a.botao, a.cidades, a.categorias, a.posicoes,
             a.inicio, a.fim, a.ativo, a.criado_em, a.bot_ligado, a.bot_frase, a.bot_contexto,
             (select count(*) from public.anuncios_bot_conversas c where c.anuncio_id = a.id and not c.teste) as conversas,
             case when not a.ativo then 'pausado' when a.inicio > hoje then 'agendado' when a.fim is not null and a.fim < hoje then 'encerrado' else 'no_ar' end as situacao,
             case when not a.ativo then 2 when a.inicio > hoje then 1 when a.fim is not null and a.fim < hoje then 3 else 0 end as ordem,
             coalesce(v.vistas, 0) as vistas, coalesce(v.cliques, 0) as cliques,
             coalesce(v.vistas_7, 0) as vistas_7, coalesce(v.cliques_7, 0) as cliques_7, v.ultimo_dia,
             coalesce(v.avisos, 0) as avisos, coalesce(v.cliques_aviso, 0) as cliques_aviso, coalesce(v.cliques_tira, 0) as cliques_tira
      from public.guia_anuncios a
      left join lateral (
        select count(*) as vistas, count(*) filter (where x.clicou) as cliques,
               count(*) filter (where x.dia > hoje - 7) as vistas_7, count(*) filter (where x.clicou and x.dia > hoje - 7) as cliques_7,
               max(x.dia) as ultimo_dia,
               count(*) filter (where x.viu_aviso) as avisos,
               count(*) filter (where x.clicou and x.clique_origem like 'aviso%') as cliques_aviso,
               count(*) filter (where x.clicou and x.clique_origem = 'tira') as cliques_tira
        from public.guia_anuncios_vistos x where x.anuncio_id = a.id) v on true) t), '[]'::jsonb);
end;
$function$;
