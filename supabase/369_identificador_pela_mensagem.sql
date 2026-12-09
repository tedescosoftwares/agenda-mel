-- 369 · O identificador interno do contato (@lid) é aprendido pela mensagem que NÓS mandamos, e a resposta perdida volta.
-- O que acontecia: o WhatsApp entrega a resposta do salão ao número de vendas só pelo identificador interno, sem o
-- telefone ao lado. A conversa do Copiloto só aprendia o par (telefone + identificador) quando um evento trazia os dois
-- juntos, e isso não vem mais: nenhuma conversa aberta tinha o identificador, e toda resposta era descartada.
-- O que muda: cada mensagem que o número de vendas envia volta da Evolution como "eco", endereçada pelo identificador
-- interno e com o MESMO id da mensagem que o app gravou ao enviar. Por esse id a conversa é achada e o par é guardado.
-- Quando o id não bate, vale o texto: a mesma mensagem enviada, sem empate entre conversas.
-- Também: abordagem_recuperar grava, com a hora original, a resposta que a Evolution guardou e o app tinha perdido.

create or replace function public.abordagem_lid_pela_mensagem(instancia_ text, lid_ text, msgs_ text[], textos_ text[] default null, minutos_ integer default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  l text := left(coalesce(lid_, ''), 80);
  cid uuid; tel text; ja text; pelo text := 'id'; n int; primeiro int; segundo int;
begin
  if l = '' or not exists (select 1 from public.disparo_numeros where instancia = instancia_) then return null; end if;
  -- 1) pelo id da mensagem que o app gravou ao enviar
  select c.id, c.telefone into cid, tel
    from public.abordagem_mensagens m join public.abordagem_conversas c on c.id = m.conversa_id
   where c.instancia = instancia_ and m.direcao = 'equipe' and m.msg_id = any(coalesce(msgs_, '{}'))
   order by (c.arquivada_em is null) desc, m.em desc limit 1;
  -- 2) pelo texto do que foi enviado: só vale sem empate, em conversa ainda sem identificador, e se o identificador
  --    não for de outra conversa
  if cid is null and coalesce(array_length(textos_, 1), 0) > 0
     and not exists (select 1 from public.abordagem_conversas x where x.instancia = instancia_ and x.lid = l) then
    pelo := 'texto';
    with t as (select distinct left(public.mascarar_link_de_acesso(x), 8000) as texto from unnest(textos_) x where coalesce(btrim(x), '') <> ''),
         c as (select c.id, c.telefone, count(distinct m.texto) as iguais
                 from public.abordagem_conversas c join public.abordagem_mensagens m on m.conversa_id = c.id join t on t.texto = m.texto
                where c.instancia = instancia_ and c.arquivada_em is null and c.lid is null and m.direcao = 'equipe'
                  and m.em > now() - make_interval(mins => least(greatest(coalesce(minutos_, 43200), 1), 43200))
                group by c.id, c.telefone),
         o as (select c.*, row_number() over (order by iguais desc, id) as pos from c)
    select (select id from o where pos = 1), (select telefone from o where pos = 1),
           (select iguais from o where pos = 1), coalesce((select iguais from o where pos = 2), 0)
      into cid, tel, primeiro, segundo;
    if cid is null or primeiro <= segundo then return null; end if;
  end if;
  if cid is null then return null; end if;
  select c.lid into ja from public.abordagem_conversas c where c.id = cid;
  -- o identificador é de um contato só: sai de qualquer outra conversa do mesmo número de vendas
  update public.abordagem_conversas set lid = null
   where instancia = instancia_ and lid = l and public.guia_whats_chave(telefone) is distinct from public.guia_whats_chave(tel);
  update public.abordagem_conversas set lid = l
   where instancia = instancia_ and lid is distinct from l
     and (id = cid or (arquivada_em is null and public.guia_whats_chave(telefone) = public.guia_whats_chave(tel)));
  get diagnostics n = row_count;
  return jsonb_build_object('telefone', tel, 'novo', n > 0 and ja is distinct from l, 'pelo', pelo);
end $$;
revoke execute on function public.abordagem_lid_pela_mensagem(text, text, text[], text[], integer) from public, anon, authenticated;
grant execute on function public.abordagem_lid_pela_mensagem(text, text, text[], text[], integer) to service_role;

-- a resposta que a Evolution guardou e o app não: entra na conversa aberta com a hora em que chegou de verdade.
-- Só o que é posterior ao início da conversa (o que é de um teste anterior, já arquivado, não entra no novo).
create or replace function public.abordagem_recuperar(instancia_ text, telefone_ text, msg_ text, texto_ text, em_ timestamptz)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare cid uuid; desde timestamptz; n int;
begin
  if not exists (select 1 from public.disparo_numeros where instancia = instancia_) or coalesce(msg_, '') = '' or coalesce(btrim(texto_), '') = ''
     or em_ is null or em_ > now() + interval '5 minutes' or em_ < now() - interval '30 days' then return false; end if;
  select id, criado_em into cid, desde from public.abordagem_conversas
   where instancia = instancia_ and public.guia_whats_chave(telefone) = public.guia_whats_chave(telefone_) and arquivada_em is null
   order by id limit 1 for update;
  if cid is null or em_ < desde then return false; end if;
  if exists (select 1 from public.abordagem_mensagens m join public.abordagem_conversas c on c.id = m.conversa_id
              where c.instancia = instancia_ and m.msg_id = msg_) then return false; end if;
  insert into public.abordagem_mensagens (conversa_id, msg_id, direcao, texto, em)
  values (cid, msg_, 'cliente', left(public.mascarar_link_de_acesso(texto_), 8000), em_)
  on conflict (conversa_id, msg_id) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke execute on function public.abordagem_recuperar(text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.abordagem_recuperar(text, text, text, text, timestamptz) to service_role;
