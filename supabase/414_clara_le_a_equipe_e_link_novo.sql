-- 414 — A Clara lê o que a equipe escreveu, e a equipe manda um link novo pela Plataforma
--
-- 1. A implantação corre no chip de abordagem. O que a Clara lê é a memória da ficha (guia_onboarding_leads.mensagens):
--    só as mensagens que ELA atendeu e as respostas dela. O que alguém da equipe escreve na mesma conversa (pelo
--    Copiloto, pelo WhatsApp Web ou pelo celular) fica só em abordagem_mensagens, e o que a dona escreveu durante a
--    pausa também (ao retomar, implantacao_ultimo pula essas mensagens). Resultado: ao voltar, a Clara não sabia o que
--    tinha sido combinado e perguntava de novo.
--    Agora implantacao_contexto entrega a memória da ficha JUNTO com essas mensagens, na ordem em que aconteceram:
--    as da equipe com q = 'equipe', as da dona com q = 'cliente'. Nada é gravado: é uma leitura.
--
-- 2. implantacao_link_novo: a equipe gera um link novo de criar a senha para uma conversa em implantação que já
--    recebeu o primeiro link. Só a função `disparo` chama (service role); ela manda o link para a dona e grava a
--    mensagem. O link continua sem aparecer para ninguém na Plataforma (o histórico guarda "[link enviado]").

-- ---------------------------------------------------------------------------------------------------------------
-- 1. a memória da Clara, com o que ela não viu
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.implantacao_mensagens_com_equipe(conversa_ uuid, lead_ bigint)
returns jsonb
language sql
stable security definer set search_path = public
as $$
  with da_ficha as (
    select e.m, e.o, coalesce(nullif(e.m->>'em','')::timestamptz, l.criado_em) as em
      from public.guia_onboarding_leads l, jsonb_array_elements(coalesce(l.mensagens, '[]'::jsonb)) with ordinality e(m, o)
     where l.id = lead_
  ),
  comeco as (select coalesce((select min(em) from da_ficha), now()) as em),
  de_fora as (
    -- o que está na conversa e a Clara não atendeu nem escreveu. Uma bolha da Clara é um parágrafo da resposta que
    -- ficou na ficha; uma mensagem da dona que ela atendeu está (sozinha ou junto de outras) na leitura da ficha.
    select jsonb_build_object('q', case when a.direcao = 'cliente' then 'cliente' else 'equipe' end, 't', left(a.texto, 1500), 'em', a.em) as m, a.id, a.em
      from public.abordagem_mensagens a, comeco
     where a.conversa_id = conversa_
       and a.em >= comeco.em - interval '5 seconds'
       and a.texto !~ '^Se quiser, temos este tutorial'
       and not exists (
         select 1 from da_ficha d
          where d.m->>'q' = case when a.direcao = 'cliente' then 'cliente' else 'mel' end
            and position(btrim(a.texto) in coalesce(d.m->>'t', '')) > 0
            and case when a.direcao = 'cliente' then d.em between a.em - interval '10 seconds' and a.em + interval '3 minutes'
                     else a.em between d.em - interval '10 seconds' and d.em + interval '10 minutes' end)
     order by a.id desc
     limit 40
  )
  select coalesce(jsonb_agg(x.m order by x.em, x.fonte, x.o), '[]'::jsonb)
    from (select m, em, 0 as fonte, o from da_ficha
          union all
          select m, em, 1 as fonte, id as o from de_fora) x
$$;
revoke execute on function public.implantacao_mensagens_com_equipe(uuid, bigint) from public, anon, authenticated;

create or replace function public.implantacao_contexto(id_ uuid, vez_ uuid)
returns jsonb
language sql
stable security definer set search_path = public
as $$
 select jsonb_build_object('config',(select to_jsonb(o)-'atualizado_por' from public.guia_onboarding_config o where o.id=1),'mel',(select jsonb_build_object('ligado',w.ligado,'numero',w.numero,'instancia',w.instancia,'numero_avisos',w.numero_avisos,'sobre_agenda',w.sobre_agenda) from public.guia_whats_config w where w.id=1),
   'conversa',(to_jsonb(l)-'chave')||jsonb_build_object('mensagens',public.implantacao_mensagens_com_equipe(c.id,l.id)))
 from public.abordagem_conversas c join public.guia_onboarding_leads l on l.id=c.implantacao_lead
 where c.id=id_ and c.implantacao_estado='ativa' and c.implantacao_lease=vez_ and not exists(select 1 from public.guia_whats_saidas s where s.chave=public.guia_whats_chave(c.telefone))
$$;
revoke execute on function public.implantacao_contexto(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. o link novo, pela equipe
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.implantacao_link_novo(id_ uuid)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare c public.abordagem_conversas; l public.guia_onboarding_leads; t text;
begin
  select * into c from public.abordagem_conversas where id = id_ for update;
  if not found or c.arquivada_em is not null or c.implantacao_lead is null or c.implantacao_estado not in ('ativa', 'pausada') then
    return jsonb_build_object('ok', false, 'motivo', 'sem_implantacao');
  end if;
  -- a Clara está respondendo neste instante: espera ela terminar, para não saírem dois links
  if c.implantacao_lease is not null and c.implantacao_desde > now() - interval '4 minutes' then
    return jsonb_build_object('ok', false, 'motivo', 'ocupada');
  end if;
  if exists (select 1 from public.guia_whats_saidas s where s.chave = public.guia_whats_chave(c.telefone)) then
    return jsonb_build_object('ok', false, 'motivo', 'bloqueado');
  end if;
  select * into l from public.guia_onboarding_leads where id = c.implantacao_lead for update;
  if not found or l.salao_id is not null or l.estado = 'concluido' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_criou');
  end if;
  if l.estado <> 'enviado' or coalesce(l.dados->>'implantacao_v1', '') <> 'true' then
    return jsonb_build_object('ok', false, 'motivo', 'sem_link');
  end if;
  t := public.guia_onboarding_gerar_link(l.id);
  if t is null then return jsonb_build_object('ok', false, 'motivo', 'sem_link'); end if;
  -- conta como um reenvio (se ela reclamar de novo, a Clara chama a equipe em vez de mandar outro) e desfaz um
  -- pedido de cancelamento anterior
  update public.guia_onboarding_leads
     set dados = dados || jsonb_build_object('reenvios', coalesce(nullif(dados->>'reenvios', '')::integer, 0) + 1, 'pediu_cancelar', false)
   where id = l.id;
  return jsonb_build_object('ok', true, 'token', t, 'lead', l.id, 'telefone', c.telefone, 'instancia', c.instancia,
    'dias', (select link_dias from public.guia_onboarding_config where id = 1),
    'responsavel', l.dados->>'responsavel_nome');
end $$;
revoke execute on function public.implantacao_link_novo(uuid) from public, anon, authenticated;
