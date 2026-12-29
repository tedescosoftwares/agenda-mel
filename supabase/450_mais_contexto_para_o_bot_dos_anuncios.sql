-- 450: mais espaço para o contexto do bot dos anúncios.
--
-- 6000 letras por anúncio não deram para descrever uma oferta inteira (tabela de preços, regras, perguntas comuns).
--   guia_anuncios.bot_contexto      de 6000 para 40 mil letras
--   anuncios_bot_config.orientacao  de 6000 para 12 mil letras
-- O texto inteiro vai para a IA a cada mensagem. Contexto muito longo pede uma IA com limite folgado de tokens por
-- minuto: a tela avisa quando passa de 15 mil letras.

alter table public.guia_anuncios drop constraint if exists guia_anuncios_bot_contexto_check;
alter table public.guia_anuncios add constraint guia_anuncios_bot_contexto_check check (bot_contexto is null or length(bot_contexto) <= 40000);
alter table public.anuncios_bot_config drop constraint if exists anuncios_bot_config_orientacao_check;
alter table public.anuncios_bot_config add constraint anuncios_bot_config_orientacao_check check (length(orientacao) between 20 and 12000);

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
    if length(contexto_) > 40000 then return jsonb_build_object('ok', false, 'motivo', 'O que o bot precisa saber passa de 40 mil letras.'); end if;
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

CREATE OR REPLACE FUNCTION public.plataforma_anuncios_bot_salvar(dados jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  if length(orient_) not between 20 and 12000 then return jsonb_build_object('ok', false, 'motivo', 'A orientação precisa ter de 20 a 12 mil letras.'); end if;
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
$function$;
