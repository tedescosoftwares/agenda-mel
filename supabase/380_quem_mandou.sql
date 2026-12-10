-- 380: quem mandou cada mensagem (item 2 do plano de produtividade do Comercial).
--
-- Cada envio feito pela MIMO já ficava gravado em guia_abordagem_envios, com a conta de quem enviou (autor) e o
-- identificador da mensagem no WhatsApp. Só que nenhuma tela lia isso: na conversa toda mensagem nossa aparecia como
-- "Equipe", e na lista de salões não dava para saber quem abordou nem por qual número.
--
-- Nada novo é gravado. As duas leituras do Copiloto passam a devolver o nome:
--   · abordagem_conversa: cada mensagem ganha por_nome (quem enviou pela MIMO; vazio quando saiu pelo celular, pela
--     assistente de implantação ou antes de existir o registro);
--   · abordagem_caixa: cada conversa ganha ultima_por (quem mandou a última mensagem, se foi nossa) e enviou_por /
--     enviou_em (o último envio da equipe para aquele contato por aquele número).

create index if not exists guia_abordagem_envios_msg on public.guia_abordagem_envios (msg_id) where msg_id is not null;
create index if not exists guia_abordagem_envios_contato on public.guia_abordagem_envios (instancia, telefone, criado_em desc);

create or replace function public.abordagem_conversa(id_ uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
 select case when public.eh_plataforma() then (select (to_jsonb(c)-'implantacao_lease')||jsonb_build_object('implantacao_estado',case when l.estado='concluido' then 'concluida' else c.implantacao_estado end,'pode_reiniciar',c.arquivada_em is null and public.telefone_e_de_teste(c.telefone),'testes_anteriores',coalesce((select jsonb_agg(to_jsonb(a) order by a.arquivada_em desc) from (select h.id,h.arquivada_em from public.abordagem_conversas h where h.instancia=c.instancia and h.telefone=c.telefone and h.arquivada_em is not null order by h.arquivada_em desc limit 50)a),'[]'::jsonb),'implantacao_passo',l.dados->>'passo','implantacao_cadastro',l.estado,'implantacao_ultimo_contato',coalesce(l.dados->>'ultimo_contato_em',l.atualizada_em::text),'implantacao_lembrete_em',l.implantacao_lembrete_em,'implantacao_lembrete_ok',l.implantacao_lembrete_ok,'digitando',coalesce(c.digitando_em>now()-interval '12 seconds',false),'mensagens',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from (
   select mm.id,mm.direcao,mm.texto,mm.em,mm.status,
          case when mm.direcao='equipe' then (select p.full_name from public.guia_abordagem_envios e join public.profiles p on p.id=e.autor
                                               where e.msg_id=mm.msg_id and e.instancia=c.instancia and e.telefone=c.telefone limit 1) end por_nome
     from public.abordagem_mensagens mm where mm.conversa_id=c.id order by mm.id desc limit 100)m),'[]'::jsonb)) from public.abordagem_conversas c left join public.guia_onboarding_leads l on l.id=c.implantacao_lead where c.id=id_) end
$$;

create or replace function public.abordagem_caixa()
returns jsonb language sql stable security definer set search_path to 'public' as $$
 select case when public.eh_plataforma() then coalesce(jsonb_agg((to_jsonb(y)-'ultimo_msg') order by y.ultimo_em desc nulls last),'[]'::jsonb) end from (
  select x.*,
         case when x.direcao='equipe' then (select p.full_name from public.guia_abordagem_envios e join public.profiles p on p.id=e.autor
                                             where e.msg_id=x.ultimo_msg and e.instancia=x.instancia and e.telefone=x.telefone limit 1) end ultima_por,
         u.nome enviou_por, u.em enviou_em
    from (
     select c.id,c.lugar_id,c.instancia,c.telefone,c.para,coalesce(l.nome,nullif(btrim(c.nome_avulso),''),'Contato '||right(c.telefone,4)) nome,c.avulsa,s.rotulo,m.texto ultima,m.direcao,coalesce(m.em,c.criado_em) ultimo_em,m.id ultimo_id,m.msg_id ultimo_msg,
            l.cidade, l.bairro,
            case when o.estado='concluido' then 'concluida' else c.implantacao_estado end implantacao_estado, o.dados->>'passo' implantacao_passo, o.estado implantacao_cadastro
     from public.abordagem_conversas c left join public.guia_lugares l on l.id=c.lugar_id join public.disparo_numeros s on s.instancia=c.instancia
     left join public.guia_onboarding_leads o on o.id=c.implantacao_lead
     left join lateral(select id,msg_id,texto,direcao,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 1)m on true
     where c.arquivada_em is null and (l.id is not null or c.avulsa) and (m.id is not null or c.reiniciada_de is not null)
     order by coalesce(m.em,c.criado_em) desc limit 200) x
    left join lateral (select p.full_name nome, e.criado_em em from public.guia_abordagem_envios e join public.profiles p on p.id=e.autor
                        where e.instancia=x.instancia and e.telefone=x.telefone and e.estado='enviado' order by e.criado_em desc limit 1) u on true
 ) y;
$$;

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('380_quem_mandou.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '380: abordagem_conversa (por_nome em cada mensagem) e abordagem_caixa (ultima_por, enviou_por, enviou_em)'; end $$;
