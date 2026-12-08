-- 348 · Copiloto: conversa aberta direto por um número, sem salão do guia ("conversa avulsa").
-- Até aqui toda conversa do Copiloto nascia de um salão da fila de Abordagem (lugar_id). Para chamar um número
-- qualquer (um teste, uma indicação), a conversa passa a poder ser avulsa: guarda o nome digitado e um lugar_id
-- próprio, que não existe no guia (as travas que comparam lugar_id continuam valendo sem mudança).
-- Não mexe em migração aplicada; as funções abaixo são as vigentes, com a diferença mínima.

alter table public.abordagem_conversas add column if not exists avulsa boolean not null default false;
alter table public.abordagem_conversas add column if not exists nome_avulso text;

-- abre (ou reencontra) a conversa de um número. Se o número já tem conversa ativa neste chip, devolve a que existe
-- (seja de salão do guia ou avulsa): nunca duas caixas para o mesmo contato.
create or replace function public.abordagem_abrir_avulsa(instancia_ text, telefone_ text, nome_ text)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare c public.abordagem_conversas;
begin
 if not exists(select 1 from public.disparo_numeros where instancia=instancia_) then raise exception 'Número não autorizado'; end if;
 if public.guia_whats_chave(telefone_) is null then raise exception 'Telefone inválido.'; end if;
 select * into c from public.abordagem_conversas where instancia=instancia_ and public.guia_whats_chave(telefone)=public.guia_whats_chave(telefone_) and arquivada_em is null order by id limit 1;
 if c.id is null then
  insert into public.abordagem_conversas(instancia,telefone,lugar_id,para,avulsa,nome_avulso) values(instancia_,telefone_,gen_random_uuid(),'dono',true,nullif(left(btrim(coalesce(nome_,'')),80),'')) on conflict(instancia,telefone) where arquivada_em is null do nothing;
  select * into c from public.abordagem_conversas where instancia=instancia_ and public.guia_whats_chave(telefone)=public.guia_whats_chave(telefone_) and arquivada_em is null order by id limit 1;
 end if;
 return c.id;
end $function$;
revoke execute on function public.abordagem_abrir_avulsa(text,text,text) from public, anon, authenticated;
grant execute on function public.abordagem_abrir_avulsa(text,text,text) to service_role;

-- a caixa de entrada mostra as avulsas (antes o join com o guia as escondia) com o nome digitado
CREATE OR REPLACE FUNCTION public.abordagem_caixa()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 select case when public.eh_plataforma() then coalesce(jsonb_agg(to_jsonb(x) order by x.ultimo_em desc nulls last),'[]'::jsonb) end from (
 select c.id,c.lugar_id,c.instancia,c.telefone,c.para,coalesce(l.nome,nullif(btrim(c.nome_avulso),''),'Contato '||right(c.telefone,4)) nome,c.avulsa,s.rotulo,m.texto ultima,m.direcao,coalesce(m.em,c.criado_em) ultimo_em,m.id ultimo_id
 from public.abordagem_conversas c left join public.guia_lugares l on l.id=c.lugar_id join public.disparo_numeros s on s.instancia=c.instancia
 left join lateral(select id,texto,direcao,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 1)m on true
 where c.arquivada_em is null and (l.id is not null or c.avulsa) and (m.id is not null or c.reiniciada_de is not null)
 order by coalesce(m.em,c.criado_em) desc limit 200) x;
$function$;

-- a Clara recebe o nome digitado como sugestão de nome do salão
CREATE OR REPLACE FUNCTION public.implantacao_iniciar(id_ uuid, ultimo_ bigint, autor_ uuid, intro_ text, sugestoes_ jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.abordagem_conversas; n bigint; k text; nome_salao text;
begin
 select * into c from public.abordagem_conversas where id=id_ for update;
 if not found or c.arquivada_em is not null or c.implantacao_estado<>'comercial' or c.implantacao_lead is not null then raise exception 'Conversa já encaminhada ou indisponível.'; end if;
 if ultimo_ is null or ultimo_ is distinct from (select max(id) from public.abordagem_mensagens where conversa_id=id_) then raise exception 'A conversa mudou. Revise antes de ativar.'; end if;
 k:=public.guia_whats_chave(c.telefone);
 if k is null then raise exception 'Telefone inválido.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(k,328));
 if not exists(select 1 from public.disparo_numeros where instancia=c.instancia) or exists(select 1 from public.guia_whats_saidas where chave=k) then raise exception 'Contato bloqueado ou chip indisponível.'; end if;
 if coalesce((public.guia_onboarding_conferir(tel_=>c.telefone)#>>'{numero,em_uso}')::boolean,false) then raise exception 'Este número já tem conta na MIMO. Encaminhe ao suporte.'; end if;
 -- Números de teste podem ter outra ficha em outro chip; esta fica isolada pelo ID da conversa.
 if not public.telefone_e_de_teste(c.telefone) and exists(select 1 from public.guia_onboarding_leads l where l.chave=k and not l.teste and l.estado not in ('encerrada','concluido') and (l.atualizada_em>now()-interval '48 hours' or exists(select 1 from public.abordagem_conversas a where a.implantacao_lead=l.id))) then raise exception 'Já há um cadastro em andamento para este número. Não duplique.'; end if;
 select nome into nome_salao from public.guia_lugares where id=c.lugar_id;
 if nome_salao is null and c.avulsa then nome_salao:=nullif(btrim(c.nome_avulso),''); end if;
 insert into public.guia_onboarding_leads(telefone,chave,origem,estado,dados,mensagens,teste)
 values(c.telefone,k,'dona','coletando',jsonb_build_object('implantacao_v1',true,'tipo','salao','passo','documento','perguntado',jsonb_build_array('documento'),'implantacao_instancia',c.instancia,'ultimo_contato_em',now(),'implantacao_contexto',left(coalesce(c.perfil_comercial->>'resumo',''),2400),'implantacao_sugestoes',coalesce(sugestoes_,'{}'::jsonb),'nome_fantasia',left(coalesce(nome_salao,''),80)),jsonb_build_array(jsonb_build_object('q','mel','t',left(intro_,1000),'em',now())),false) returning id into n;
 update public.abordagem_conversas set implantacao_estado='iniciando',implantacao_lead=n,implantacao_ultimo=ultimo_,implantacao_autor=autor_,implantacao_desde=now(),implantacao_erro=null where id=id_;
 return n;
end $function$;

-- reiniciar um teste mantém a conversa avulsa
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
 insert into public.abordagem_conversas(instancia,telefone,lugar_id,para,reiniciada_de,avulsa,nome_avulso) values(c.instancia,c.telefone,c.lugar_id,c.para,c.id,c.avulsa,c.nome_avulso) returning id into nova;
 return nova;
end $function$;

do $$ begin raise notice '348: conversa avulsa no Copiloto (abordagem_abrir_avulsa, caixa, implantação e reinício).'; end $$;
