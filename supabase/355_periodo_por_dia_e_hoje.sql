-- 355 · Comercial: o período passa a contar por dia de calendário, e "hoje" é hoje.
-- Os painéis do WhatsApp do guia, do comercial e do onboarding contavam "os últimos N dias" como N x 24 horas para
-- trás a partir de agora. Com isso não existia "hoje": pedir 1 dia trazia as últimas 24 horas, misturando ontem.
-- Agora o período começa à meia-noite (horário de São Paulo) de N-1 dias atrás, igual à fila de salões já fazia:
-- 1 = hoje desde a meia-noite, 7 = hoje e os 6 dias anteriores. Nada mais muda nas cinco funções.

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
                         resgate_em, resgate_motivo, resgate_opcoes, resgate_de
                    from public.guia_whats_leads where criado_em >= desde order by criado_em desc limit 300) x),
    'conversas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.atualizada_em desc), '[]'::jsonb) from (
                    select c.id, c.telefone, c.estado, c.atualizada_em, c.criada_em, c.lead_id, l.nome as salao, l.cidade,
                           jsonb_array_length(c.mensagens) as n, c.mensagens -> -1 ->> 't' as ultima
                      from public.guia_whats_conversas c left join public.guia_lugares l on l.id = c.lugar_id
                     where not c.teste and c.atualizada_em >= desde order by c.atualizada_em desc limit 100) x));
end $function$;

CREATE OR REPLACE FUNCTION public.comercial_painel(dias_ integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  -- 355: dia de calendário em São Paulo (1 = hoje desde a meia-noite)
  desde timestamptz := (((now() at time zone 'America/Sao_Paulo')::date - (greatest(1, least(coalesce(dias_, 30), 365)) - 1))::timestamp) at time zone 'America/Sao_Paulo';
begin
  if not public.eh_plataforma() then raise exception 'só a plataforma vê o comercial'; end if;
  return jsonb_build_object(
    'config', (select to_jsonb(c) from public.comercial_config c where c.id = 1),
    'planos', public.comercial_planos(),
    'totais', (select jsonb_build_object(
        'conversas', count(*), 'novas', count(*) filter (where situacao = 'novo'), 'conversando', count(*) filter (where situacao = 'conversando'),
        'interessadas', count(*) filter (where situacao = 'interessada'), 'quer_comecar', count(*) filter (where situacao = 'quer_comecar'),
        'clientes', count(*) filter (where situacao = 'cliente'), 'perdidas', count(*) filter (where situacao = 'perdido'),
        'sem_interesse', count(*) filter (where situacao = 'sem_interesse'), 'no_guia', count(*) filter (where lugar_id is not null),
        'com_equipe', count(*) filter (where humano_ate > now()), 'pausadas', count(*) filter (where pausada),
        'por_origem', (select coalesce(jsonb_object_agg(origem, n), '{}'::jsonb) from (select origem, count(*) n from public.comercial_conversas where not teste and criado_em >= desde group by origem) o))
      from public.comercial_conversas where not teste and criado_em >= desde),
    'conversas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.atualizada_em desc), '[]'::jsonb) from (
        select c.id, c.telefone, c.nome_perfil, c.origem, c.situacao, c.lugar_id, l.nome as lugar_nome, l.cidade as lugar_cidade,
               c.dados ->> 'nome' as nome, c.dados ->> 'cidade' as cidade, c.dados ->> 'salao' as salao, c.dados ->> 'autonoma' as autonoma, c.dados ->> 'email' as email,
               c.dados ->> 'interesse' as interesse, c.humano_ate, c.pausada, c.cadencia_etapa, c.avisada_em, c.ultima_lead_em, c.ultima_nossa_em,
               jsonb_array_length(c.mensagens) as n, c.mensagens -> -1 ->> 't' as ultima, c.mensagens -> -1 ->> 'q' as ultima_de, c.criado_em, c.atualizada_em
          from public.comercial_conversas c left join public.guia_lugares l on l.id = c.lugar_id
         where not c.teste and (c.atualizada_em >= desde or c.situacao in ('novo', 'conversando', 'interessada', 'quer_comecar'))
         order by c.atualizada_em desc limit 400) x));
end $function$;

CREATE OR REPLACE FUNCTION public.guia_onboarding_painel(dias_ integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  -- 355: dia de calendário em São Paulo (1 = hoje desde a meia-noite)
  desde timestamptz := (((now() at time zone 'America/Sao_Paulo')::date - (greatest(1, least(coalesce(dias_, 30), 365)) - 1))::timestamp) at time zone 'America/Sao_Paulo';
begin
  if not public.eh_plataforma() then raise exception 'só a plataforma vê o onboarding'; end if;
  return jsonb_build_object(
    'config', (select to_jsonb(c) from public.guia_onboarding_config c where c.id = 1),
    'mel', (select jsonb_build_object('ligado', w.ligado, 'numero', w.numero, 'numero_avisos', w.numero_avisos) from public.guia_whats_config w where w.id = 1),
    'totais', jsonb_build_object(
      'entraram', (select count(*) from public.guia_onboarding_leads where not teste and criado_em >= desde),
      'confirmaram', (select count(*) from public.guia_onboarding_leads where not teste and criado_em >= desde and estado <> 'confirmando' and not (estado = 'encerrada' and (dados ->> 'passo') is null)),
      'link_enviado', (select count(*) from public.guia_onboarding_leads where not teste and criado_em >= desde and token_expira is not null),
      'abriram', (select count(*) from public.guia_onboarding_leads where not teste and criado_em >= desde and aberto_em is not null),
      'concluiram', (select count(*) from public.guia_onboarding_leads where not teste and criado_em >= desde and estado = 'concluido'),
      'encerradas', (select count(*) from public.guia_onboarding_leads where not teste and criado_em >= desde and estado = 'encerrada'),
      'por_origem', (select coalesce(jsonb_object_agg(origem, n), '{}'::jsonb) from (select origem, count(*) n from public.guia_onboarding_leads where not teste and criado_em >= desde group by origem) x)),
    'leads', (select coalesce(jsonb_agg(to_jsonb(x) order by x.atualizada_em desc), '[]'::jsonb) from (
                select id, telefone, origem, estado, dados ->> 'passo' as passo, dados ->> 'tipo' as tipo, dados ->> 'nome' as nome,
                       dados ->> 'cnpj' as cnpj, dados ->> 'email' as email, dados -> 'endereco' ->> 'cidade' as cidade,
                       token_expira, aberto_em, concluido_em, salao_id, jsonb_array_length(mensagens) as n, mensagens -> -1 ->> 't' as ultima,
                       criado_em, atualizada_em
                  from public.guia_onboarding_leads where not teste and atualizada_em >= desde order by atualizada_em desc limit 300) x));
end $function$;

CREATE OR REPLACE FUNCTION public.guia_whats_clientes(dias_ integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  -- 355: dia de calendário em São Paulo (1 = hoje desde a meia-noite)
  desde timestamptz := (((now() at time zone 'America/Sao_Paulo')::date - (greatest(1, least(coalesce(dias_, 30), 365)) - 1))::timestamp) at time zone 'America/Sao_Paulo';
begin
  if not public.eh_plataforma() then raise exception 'só a plataforma vê as clientes da Mel'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.pedidos desc, x.ultimo desc), '[]'::jsonb) from (
    select ld.cliente_chave as chave,
           (array_agg(ld.cliente_nome order by ld.criado_em desc) filter (where ld.cliente_nome is not null))[1] as nome,
           (array_agg(ld.cliente_tel order by ld.criado_em desc))[1] as telefone,
           count(*) as pedidos,
           count(distinct ld.lugar_id) as saloes_n,
           (select coalesce(jsonb_agg(distinct jsonb_build_object('nome', s.salao_nome, 'cidade', s.cidade)), '[]'::jsonb)
              from public.guia_whats_leads s where s.cliente_chave = ld.cliente_chave and s.criado_em >= desde) as saloes,
           max(ld.criado_em) as ultimo,
           (array_agg(ld.servico order by ld.criado_em desc) filter (where ld.servico is not null))[1] as servico,
           bool_or(ld.voto = 'sim' or ld.status = 'salao_vai_atender') as atendida,
           count(*) filter (where ld.voto = 'nao' or ld.status = 'salao_nao_atende') as recusados,
           count(*) filter (where ld.status = 'enviado' and ld.voto is null and ld.clicou_em is null and ld.salao_respondeu_em is null and ld.enviado_em > now() - interval '24 hours') as aguardando,
           count(*) filter (where ld.status in ('sem_contato', 'falhou', 'salao_saiu', 'fora_do_limite', 'salao_nao_atende')
                              or (ld.status = 'enviado' and ld.voto is null and ld.clicou_em is null and ld.salao_respondeu_em is null and ld.enviado_em <= now() - interval '24 hours')) as sem_dono,
           bool_or(ld.clicou_em is not null) as abriram
      from public.guia_whats_leads ld
     where ld.criado_em >= desde
     group by ld.cliente_chave
     order by pedidos desc, ultimo desc
     limit 300) x);
end $function$;

CREATE OR REPLACE FUNCTION public.guia_demanda_sem_dono(dias_ integer DEFAULT 30, cidade_ text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  -- 355: dia de calendário em São Paulo (1 = hoje desde a meia-noite)
  desde timestamptz := (((now() at time zone 'America/Sao_Paulo')::date - (greatest(1, least(coalesce(dias_, 30), 365)) - 1))::timestamp) at time zone 'America/Sao_Paulo';
  cid text := nullif(lower(btrim(coalesce(cidade_, ''))), '');
  r jsonb;
begin
  if not public.eh_plataforma() then raise exception 'só a plataforma vê a demanda sem dono'; end if;
  with sd as materialized (
    select ld.id, ld.cliente_chave, ld.cliente_nome, ld.cliente_tel, ld.servico, ld.preferencia, ld.salao_nome, ld.lugar_id, ld.status, ld.voto, ld.criado_em,
           coalesce(l.bairro, 'sem bairro') as bairro, coalesce(l.cidade, ld.cidade) as cidade, l.cidade_slug,
           case when ld.status = 'salao_nao_atende' or ld.voto = 'nao' then 'o salão disse que não vai atender'
                when ld.status = 'sem_contato' then 'o salão não tem WhatsApp'
                when ld.status = 'falhou' then 'o envio não saiu'
                when ld.status = 'salao_saiu' then 'o salão pediu SAIR'
                when ld.status = 'fora_do_limite' then 'fora do limite do dia'
                else 'sem resposta do salão há mais de 24 h' end as motivo
      from public.guia_whats_leads ld
      left join public.guia_lugares l on l.id = ld.lugar_id
     where ld.criado_em >= desde and (cid is null or l.cidade_slug = cid)
       and (ld.status in ('sem_contato', 'falhou', 'salao_saiu', 'fora_do_limite', 'salao_nao_atende') or ld.voto = 'nao'
            or (ld.status = 'enviado' and ld.voto is null and ld.clicou_em is null and ld.salao_respondeu_em is null and ld.enviado_em <= now() - interval '24 hours'))
  )
  select jsonb_build_object(
    'dias', greatest(1, least(coalesce(dias_, 30), 365)), 'cidade', cid,
    'pedidos_n', (select count(*) from sd),
    'clientes_n', (select count(distinct cliente_chave) from sd),
    'por_bairro', (select coalesce(jsonb_agg(to_jsonb(b) order by b.clientes desc, b.pedidos desc, b.bairro), '[]'::jsonb) from (
        select x.bairro, x.cidade, x.clientes, x.pedidos, x.saloes,
               (select string_agg(q.servico, ', ') from (
                  select s2.servico from sd s2 where s2.bairro = x.bairro and s2.cidade is not distinct from x.cidade and s2.servico is not null
                   group by s2.servico order by count(*) desc, s2.servico limit 3) q) as servicos
          from (select bairro, cidade, count(distinct cliente_chave) as clientes, count(*) as pedidos, count(distinct lugar_id) as saloes
                  from sd group by bairro, cidade) x) b),
    'pedidos', (select coalesce(jsonb_agg(to_jsonb(p) order by p.criado_em desc), '[]'::jsonb) from (
        select id, cliente_nome, cliente_tel, servico, preferencia, salao_nome, lugar_id, bairro, cidade, status, voto, motivo, criado_em
          from sd order by criado_em desc limit 40) p)
  ) into r;
  return r;
end $function$;

