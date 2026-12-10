-- 381: separar as conversas por atendente (Comercial › Conversas).
-- A caixa já dizia o nome de quem fez o último envio (380). Para filtrar "as minhas" sem depender de nome igual,
-- passa a devolver também a conta: enviou_id. O atendente de uma conversa é quem mandou a última mensagem da equipe
-- por aquele número; conversa em que ninguém enviou pela MIMO fica sem atendente.

create or replace function public.abordagem_caixa()
returns jsonb language sql stable security definer set search_path to 'public' as $$
 select case when public.eh_plataforma() then coalesce(jsonb_agg((to_jsonb(y)-'ultimo_msg') order by y.ultimo_em desc nulls last),'[]'::jsonb) end from (
  select x.*,
         case when x.direcao='equipe' then (select p.full_name from public.guia_abordagem_envios e join public.profiles p on p.id=e.autor
                                             where e.msg_id=x.ultimo_msg and e.instancia=x.instancia and e.telefone=x.telefone limit 1) end ultima_por,
         u.nome enviou_por, u.em enviou_em, u.id enviou_id
    from (
     select c.id,c.lugar_id,c.instancia,c.telefone,c.para,coalesce(l.nome,nullif(btrim(c.nome_avulso),''),'Contato '||right(c.telefone,4)) nome,c.avulsa,s.rotulo,m.texto ultima,m.direcao,coalesce(m.em,c.criado_em) ultimo_em,m.id ultimo_id,m.msg_id ultimo_msg,
            l.cidade, l.bairro,
            case when o.estado='concluido' then 'concluida' else c.implantacao_estado end implantacao_estado, o.dados->>'passo' implantacao_passo, o.estado implantacao_cadastro
     from public.abordagem_conversas c left join public.guia_lugares l on l.id=c.lugar_id join public.disparo_numeros s on s.instancia=c.instancia
     left join public.guia_onboarding_leads o on o.id=c.implantacao_lead
     left join lateral(select id,msg_id,texto,direcao,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 1)m on true
     where c.arquivada_em is null and (l.id is not null or c.avulsa) and (m.id is not null or c.reiniciada_de is not null)
     order by coalesce(m.em,c.criado_em) desc limit 200) x
    left join lateral (select p.id, p.full_name nome, e.criado_em em from public.guia_abordagem_envios e join public.profiles p on p.id=e.autor
                        where e.instancia=x.instancia and e.telefone=x.telefone and e.estado='enviado' order by e.criado_em desc limit 1) u on true
 ) y;
$$;

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('381_atendente_da_conversa.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '381: abordagem_caixa devolve enviou_id (a conta do atendente)'; end $$;
