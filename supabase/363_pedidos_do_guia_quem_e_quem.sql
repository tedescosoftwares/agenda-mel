-- 363 · Pedidos do guia: quem é quem.
-- A tela não conseguia dizer de quem era cada conversa nem abrir a página do salão, porque o painel não devolvia isso.
-- Agora cada conversa vem com o nome da cliente, quem escreveu a última mensagem (a cliente ou a Mel) e se a pessoa é
-- a dona de um salão; e cada pedido vem com o endereço da página do salão (cidade e slug). Nada mais muda no painel.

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
