-- 367 · A caixa de entrada do Comercial mostra quem está em implantação.
-- A implantação que o Copiloto ativa numa conversa (a assistente que faz o cadastro no mesmo WhatsApp) grava em
-- guia_onboarding_leads, ligada à conversa por abordagem_conversas.implantacao_lead. A lista de conversas
-- (abordagem_caixa) não dizia nada disso: a tela mostrava a mesma pessoa duas vezes, uma na conversa do chip e outra
-- em "Criando a conta". Agora a própria conversa traz o estado da implantação, o passo e como terminou.
-- É a mesma conta de abordagem_conversa(): implantação concluída vale "concluida" mesmo que a conversa ainda diga outra coisa.

create or replace function public.abordagem_caixa()
returns jsonb language sql stable security definer set search_path to 'public' as $$
 select case when public.eh_plataforma() then coalesce(jsonb_agg(to_jsonb(x) order by x.ultimo_em desc nulls last),'[]'::jsonb) end from (
 select c.id,c.lugar_id,c.instancia,c.telefone,c.para,coalesce(l.nome,nullif(btrim(c.nome_avulso),''),'Contato '||right(c.telefone,4)) nome,c.avulsa,s.rotulo,m.texto ultima,m.direcao,coalesce(m.em,c.criado_em) ultimo_em,m.id ultimo_id,
        l.cidade, l.bairro,
        case when o.estado='concluido' then 'concluida' else c.implantacao_estado end implantacao_estado, o.dados->>'passo' implantacao_passo, o.estado implantacao_cadastro
 from public.abordagem_conversas c left join public.guia_lugares l on l.id=c.lugar_id join public.disparo_numeros s on s.instancia=c.instancia
 left join public.guia_onboarding_leads o on o.id=c.implantacao_lead
 left join lateral(select id,texto,direcao,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 1)m on true
 where c.arquivada_em is null and (l.id is not null or c.avulsa) and (m.id is not null or c.reiniciada_de is not null)
 order by coalesce(m.em,c.criado_em) desc limit 200) x;
$$;
