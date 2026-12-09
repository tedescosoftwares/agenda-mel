-- 368 · A resposta que chega só com o identificador interno do WhatsApp (@lid) acha a conversa do Copiloto.
-- O WhatsApp passou a endereçar parte dos contatos por um identificador interno em vez do número. A função que recebe
-- as mensagens (whatsapp-webhook) agora usa o número que a Evolution manda ao lado; quando ele não vem, pergunta aqui
-- qual é o número daquele identificador. A conversa guarda o par desde a 352 (abordagem_lid).
-- Também: reiniciar a conversa de teste criava a conversa nova sem o identificador; agora ela herda.

create or replace function public.abordagem_tel_do_lid(instancia_ text, lid_ text)
returns text language sql stable security definer set search_path to 'public' as $$
  select c.telefone
    from public.abordagem_conversas c
   where coalesce(lid_, '') <> '' and c.instancia = instancia_ and c.lid = left(lid_, 80)
   order by (c.arquivada_em is null) desc, c.criado_em desc
   limit 1
$$;
revoke execute on function public.abordagem_tel_do_lid(text, text) from public, anon, authenticated;
grant execute on function public.abordagem_tel_do_lid(text, text) to service_role;

CREATE OR REPLACE FUNCTION public.abordagem_reiniciar_teste(id_ uuid, ultimo_ bigint)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.abordagem_conversas; nova uuid; l public.guia_onboarding_leads;
begin
 if public.eh_plataforma() is not true then raise exception 'Somente a Plataforma.'; end if;
 select * into c from public.abordagem_conversas where id=id_ for update;
 if not found or c.arquivada_em is not null then raise exception 'Conversa já reiniciada. Atualize a caixa de entrada.';end if;
 if not public.telefone_e_de_teste(c.telefone) then raise exception 'Reinício disponível apenas para números de teste autorizados.';end if;
 if ultimo_ is distinct from (select max(id) from public.abordagem_mensagens where conversa_id=c.id) then raise exception 'A conversa mudou. Revise antes de reiniciar.';end if;
 if c.implantacao_estado='iniciando' or c.implantacao_lease is not null then raise exception 'Há uma implantação processando. Pause e aguarde a execução terminar antes de reiniciar.';end if;
 if exists(select 1 from public.guia_abordagem_envios e where e.instancia=c.instancia and e.telefone=c.telefone and e.estado='enviando' and e.criado_em>now()-interval '5 minutes') then raise exception 'Existe um envio em andamento. Confira o WhatsApp antes de reiniciar.';end if;
 if c.implantacao_lead is not null then
  select * into l from public.guia_onboarding_leads where id=c.implantacao_lead for update;
  -- Invalida somente o link da ficha não concluída; não altera contas ou salões existentes.
  if found and l.estado<>'concluido' and l.salao_id is null then
   update public.guia_onboarding_leads set estado='encerrada',token_expira=null,dados=dados||jsonb_build_object('encerrada_por','reinicio_teste'),atualizada_em=now() where id=l.id;
  end if;
 end if;
 update public.abordagem_conversas set arquivada_em=now(),implantacao_estado=case when implantacao_estado='concluida' then 'concluida' else 'pausada' end,implantacao_lease=null where id=c.id;
 -- 368: a conversa nova herda o identificador interno do contato (sem ele, a resposta que vem só com o @lid não acha a conversa)
 insert into public.abordagem_conversas(instancia,telefone,lugar_id,para,reiniciada_de,avulsa,nome_avulso,lid) values(c.instancia,c.telefone,c.lugar_id,c.para,c.id,c.avulsa,c.nome_avulso,c.lid) returning id into nova;
 return nova;
end $function$;

-- as conversas abertas que nasceram de um reinício sem o identificador pegam o da conversa anterior
update public.abordagem_conversas n set lid = v.lid
  from public.abordagem_conversas v
 where n.reiniciada_de = v.id and n.lid is null and v.lid is not null and n.arquivada_em is null;
