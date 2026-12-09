-- 372 · Quem já foi abordado aparece como abordado: na lista de Pedidos do guia e na aba Salões.
-- Dois buracos:
--  1) A lista de Pedidos do guia não dizia se a equipe já tinha abordado o salão: dava para abordar duas vezes.
--     guia_whats_painel passa a devolver, em cada pedido, a situação do salão na abordagem e o último contato.
--  2) Responder uma solicitação (reivindicação ou correção) pelo WhatsApp abria uma conversa "por número", solta do
--     salão: o salão continuava "A abordar", com zero contatos, e sem conversa na ficha. A partir da 5.61.2 a resposta
--     abre a conversa já ligada ao salão. Aqui, as conversas soltas que nasceram de uma solicitação são ligadas ao
--     salão dela, e o salão que ainda estava "A abordar" vira "Abordado", com o registro no histórico.

-- 1) a situação do salão na abordagem, em cada pedido
CREATE OR REPLACE FUNCTION public.guia_whats_painel(dias_ integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  -- 355: dia de calendário em São Paulo (1 = hoje desde a meia-noite)
  desde timestamptz := (((now() at time zone 'America/Sao_Paulo')::date - (greatest(1, least(coalesce(dias_, 7), 90)) - 1))::timestamp) at time zone 'America/Sao_Paulo';
  hoje_ini timestamptz := ((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo';
begin
  if not public.eh_plataforma() then raise exception 'só a plataforma vê o WhatsApp do guia'; end if;
  return jsonb_build_object(
    'config', (select to_jsonb(c) from public.guia_whats_config c where c.id = 1),
    'totais', jsonb_build_object(
      'conversas', (select count(*) from public.guia_whats_conversas where not teste and criada_em >= desde),
      'pedidos', (select count(*) from public.guia_whats_leads where criado_em >= desde),
      'enviados', (select count(*) from public.guia_whats_leads where criado_em >= desde and enviado_em is not null),
      'falhas', (select count(*) from public.guia_whats_leads where criado_em >= desde and status in ('falhou', 'fora_do_limite')),
      'sem_contato', (select count(*) from public.guia_whats_leads where criado_em >= desde and status = 'sem_contato'),
      'responderam', (select count(*) from public.guia_whats_leads where criado_em >= desde and salao_respondeu_em is not null),
      'querem', (select count(*) from public.guia_whats_leads where criado_em >= desde and status = 'salao_quer_conhecer'),
      'abriram', (select count(*) from public.guia_whats_leads where criado_em >= desde and clicou_em is not null),
      'vao_atender', (select count(*) from public.guia_whats_leads where criado_em >= desde and voto = 'sim'),
      'nao_atendem', (select count(*) from public.guia_whats_leads where criado_em >= desde and voto = 'nao'),
      'demoraram', (select count(*) from public.guia_whats_leads where criado_em >= desde and aviso_demora_em is not null),
      -- 222: para quantas a Mel ofereceu outro salão, e quantas fizeram o pedido num deles (recuperadas)
      'resgatados', (select count(*) from public.guia_whats_leads where criado_em >= desde and resgate_em is not null),
      'recuperados', (select count(*) from public.guia_whats_leads where criado_em >= desde and resgate_de is not null),
      'enviados_hoje', (select count(*) from public.guia_whats_leads where enviado_em >= hoje_ini and status <> 'falhou'),
      'saloes_sairam', (select count(*) from public.guia_whats_saidas where quem = 'salao')),
    'pedidos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.criado_em desc), '[]'::jsonb) from (
                  select id, conversa_id, lugar_id, salao_nome, cidade, cliente_nome, cliente_tel, servico, preferencia, observacao, salao_tel, status,
                         erro, enviado_em, salao_respondeu_em, resposta_salao, salao_mensagens, atendido, clicou_em, cliques,
                         enquete_id is not null as com_enquete, voto, voto_origem, votou_em, voto_atual, voto_mudou_em, aviso_demora_em, cutucado_em, criado_em,
                         resgate_em, resgate_motivo, resgate_opcoes, resgate_de,
                         -- 372: o que a equipe já fez com este salão na abordagem (a lista de pedidos marca quem já foi abordado)
                         (select ab.status from public.guia_abordagens ab where ab.lugar_id = guia_whats_leads.lugar_id) as abordagem_status,
                         (select ab.ultimo_contato_em from public.guia_abordagens ab where ab.lugar_id = guia_whats_leads.lugar_id) as abordado_em,
                         -- 363: para o link da página do salão
                         (select g.cidade_slug from public.guia_lugares g where g.id = guia_whats_leads.lugar_id) as cidade_slug,
                         (select g.slug from public.guia_lugares g where g.id = guia_whats_leads.lugar_id) as lugar_slug,
                         (select g.status from public.guia_lugares g where g.id = guia_whats_leads.lugar_id) as lugar_status
                    from public.guia_whats_leads where criado_em >= desde order by criado_em desc limit 300) x),
    'conversas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.atualizada_em desc), '[]'::jsonb) from (
                    select c.id, c.telefone, c.estado, c.atualizada_em, c.criada_em, c.lead_id, l.nome as salao, l.cidade,
                           jsonb_array_length(c.mensagens) as n, c.mensagens -> -1 ->> 't' as ultima,
                           -- 363: quem é a pessoa, quem escreveu por último e se é a dona de um salão
                           nullif(left(c.dados ->> 'nome', 80), '') as cliente_nome, c.mensagens -> -1 ->> 'q' as ultima_de,
                           (c.dados ->> 'dona') = 'true' as dona, c.lugar_id
                      from public.guia_whats_conversas c left join public.guia_lugares l on l.id = c.lugar_id
                     where not c.teste and c.atualizada_em >= desde order by c.atualizada_em desc limit 100) x));
end $function$;


-- 2) as conversas soltas que nasceram de uma solicitação do próprio salão (reivindicação ou correção)
create temp table _alvo_372 on commit drop as
  select distinct on (c.id) c.id as conversa_id, i.lugar_id
    from public.guia_interesse_contatos k
    join public.guia_interesses i on i.id = k.interesse_id and i.tipo in ('sou_dono', 'corrigir')
    join public.abordagem_conversas c on c.id = k.conversa_id and c.avulsa and c.arquivada_em is null
    join public.guia_lugares l on l.id = i.lugar_id and l.status <> 'removido'
   order by c.id, k.criado_em;

update public.abordagem_conversas c set lugar_id = a.lugar_id, avulsa = false, para = 'dono'
  from _alvo_372 a where c.id = a.conversa_id;

-- o primeiro texto que a equipe mandou em cada uma (um registro por salão: o mais antigo)
create temp table _feito_372 on commit drop as
  select distinct on (a.lugar_id) a.lugar_id, a.conversa_id, m.texto, m.em
    from _alvo_372 a
    join lateral (select texto, em from public.abordagem_mensagens where conversa_id = a.conversa_id and direcao = 'equipe' order by id limit 1) m on true
   order by a.lugar_id, m.em;

insert into public.guia_abordagem_acoes (lugar_id, tipo, de_status, para_status, texto, dados, em)
  select f.lugar_id, 'whatsapp', coalesce(ab.status, 'a_abordar'), case when coalesce(ab.status, 'a_abordar') = 'a_abordar' then 'abordado' else ab.status end,
         left(f.texto, 2000), jsonb_build_object('origem', 'solicitacao', 'conversa', f.conversa_id, 'retroativo', true), f.em
    from _feito_372 f left join public.guia_abordagens ab on ab.lugar_id = f.lugar_id;

insert into public.guia_abordagens (lugar_id, status, ultimo_contato_em)
  select f.lugar_id, 'abordado', f.em from _feito_372 f
on conflict (lugar_id) do update
   set status = case when public.guia_abordagens.status = 'a_abordar' then 'abordado' else public.guia_abordagens.status end,
       ultimo_contato_em = greatest(coalesce(public.guia_abordagens.ultimo_contato_em, excluded.ultimo_contato_em), excluded.ultimo_contato_em),
       atualizado_em = now();
