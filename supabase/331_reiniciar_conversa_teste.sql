-- 331: reinício de teste, com histórico intacto e nova conversa.
alter table public.abordagem_conversas add column if not exists arquivada_em timestamptz;
alter table public.abordagem_conversas add column if not exists reiniciada_de uuid references public.abordagem_conversas(id) on delete set null;
-- A restrição original veio da 324. Apenas uma sessão ativa por chip/telefone.
alter table public.abordagem_conversas drop constraint if exists abordagem_conversas_instancia_telefone_key;
create unique index if not exists abordagem_conversa_ativa_unica on public.abordagem_conversas(instancia,telefone) where arquivada_em is null;
create index if not exists abordagem_conversa_historico on public.abordagem_conversas(instancia,telefone,arquivada_em);
alter table public.guia_abordagem_envios add column if not exists conversa_id uuid references public.abordagem_conversas(id) on delete set null;

-- Uma reserva nova e um reinício não podem passar pelo mesmo lock simultaneamente.
create or replace function public.tg_abordagem_reserva_ativa()
returns trigger language plpgsql security definer set search_path=public as $$
declare c public.abordagem_conversas;
begin
 if new.conversa_id is null then return new; end if;
 select * into c from public.abordagem_conversas where id=new.conversa_id for update;
 if not found or c.arquivada_em is not null or c.instancia<>new.instancia or c.telefone<>new.telefone or c.lugar_id<>new.lugar_id or c.implantacao_lease is not null or c.implantacao_estado in ('ativa','iniciando') then
  raise exception 'Conversa mudou ou está em implantação. Atualize antes de enviar.';
 end if;
 return new;
end $$;
drop trigger if exists abordagem_reserva_ativa on public.guia_abordagem_envios;
create trigger abordagem_reserva_ativa before insert on public.guia_abordagem_envios for each row execute function public.tg_abordagem_reserva_ativa();

create or replace function public.abordagem_abrir_conversa(instancia_ text, telefone_ text,lugar_ uuid,para_ text)
returns uuid language plpgsql security definer set search_path=public as $$
declare c public.abordagem_conversas;
begin
 if not exists(select 1 from public.disparo_numeros where instancia=instancia_) then raise exception 'Número não autorizado'; end if;
 insert into public.abordagem_conversas(instancia,telefone,lugar_id,para) values(instancia_,telefone_,lugar_,para_) on conflict(instancia,telefone) where arquivada_em is null do nothing;
 select * into c from public.abordagem_conversas where instancia=instancia_ and telefone=telefone_ and arquivada_em is null;
 if c.lugar_id<>lugar_ then raise exception 'Número já vinculado a outro salão na caixa de entrada'; end if;
 return c.id;
end $$;
create or replace function public.abordagem_capturar(instancia_ text, telefone_ text,msg_ text,direcao_ text,texto_ text)
returns boolean language plpgsql security definer set search_path=public as $$
declare cid uuid; direcao_real text;
begin
 if not exists(select 1 from public.disparo_numeros where instancia=instancia_) or coalesce(msg_,'')='' or coalesce(texto_,'')='' or direcao_ not in ('cliente','equipe') then return false; end if;
 -- Serializa captura com reinício; ecos antigos não entram no novo teste.
 select id into cid from public.abordagem_conversas where instancia=instancia_ and telefone=regexp_replace(telefone_,'[^0-9]','','g') and arquivada_em is null for update;
 if exists(select 1 from public.abordagem_mensagens m join public.abordagem_conversas c on c.id=m.conversa_id where c.instancia=instancia_ and c.telefone=regexp_replace(telefone_,'[^0-9]','','g') and c.arquivada_em is not null and m.msg_id=msg_) then return false;end if;
 if cid is null then return false; end if;
 direcao_real:=case when exists(select 1 from public.guia_abordagem_envios e where e.instancia=instancia_ and e.telefone=regexp_replace(telefone_,'[^0-9]','','g') and e.msg_id=msg_ and e.estado='enviado') then 'equipe' else direcao_ end;
 insert into public.abordagem_mensagens(conversa_id,msg_id,direcao,texto) values(cid,msg_,direcao_real,left(texto_,8000))
 on conflict(conversa_id,msg_id) do update set direcao='equipe'
 where excluded.direcao='equipe' and abordagem_mensagens.direcao='cliente';
 if found and direcao_real='equipe' then
  update public.abordagem_conversas set perfil_ultimo_id=null where id=cid;
 end if;
 return true;
end $$;
create or replace function public.abordagem_caixa()
returns jsonb language sql stable security definer set search_path=public as $$
 select case when public.eh_plataforma() then coalesce(jsonb_agg(to_jsonb(x) order by x.ultimo_em desc nulls last),'[]'::jsonb) end from (
 select c.id,c.lugar_id,c.instancia,c.telefone,c.para,l.nome,s.rotulo,m.texto ultima,m.direcao,coalesce(m.em,c.criado_em) ultimo_em,m.id ultimo_id
 from public.abordagem_conversas c join public.guia_lugares l on l.id=c.lugar_id join public.disparo_numeros s on s.instancia=c.instancia
 left join lateral(select id,texto,direcao,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 1)m on true
 where c.arquivada_em is null and (m.id is not null or c.reiniciada_de is not null)
 order by coalesce(m.em,c.criado_em) desc limit 200) x;
$$;
create or replace function public.abordagem_conversa(id_ uuid)
returns jsonb language sql stable security definer set search_path=public as $$
 select case when public.eh_plataforma() then (select (to_jsonb(c)-'implantacao_lease')||jsonb_build_object('implantacao_estado',case when l.estado='concluido' then 'concluida' else c.implantacao_estado end,'pode_reiniciar',c.arquivada_em is null and public.telefone_e_de_teste(c.telefone),'testes_anteriores',coalesce((select jsonb_agg(to_jsonb(a) order by a.arquivada_em desc) from (select h.id,h.arquivada_em from public.abordagem_conversas h where h.instancia=c.instancia and h.telefone=c.telefone and h.arquivada_em is not null order by h.arquivada_em desc limit 50)a),'[]'::jsonb),'implantacao_passo',l.dados->>'passo','implantacao_cadastro',l.estado,'mensagens',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from (select id,direcao,texto,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 100)m),'[]'::jsonb)) from public.abordagem_conversas c left join public.guia_onboarding_leads l on l.id=c.implantacao_lead where c.id=id_) end;
$$;
create or replace function public.implantacao_pegar(instancia_ text,tel_ text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c public.abordagem_conversas; m public.abordagem_mensagens; l public.guia_onboarding_leads; vez uuid;
begin
 select * into c from public.abordagem_conversas where instancia=instancia_ and telefone=regexp_replace(tel_,'[^0-9]','','g') and arquivada_em is null for update;
 if not found or c.implantacao_estado<>'ativa' then return null; end if;
 if c.implantacao_lease is not null then
  if c.implantacao_desde<now()-interval '4 minutes' then update public.abordagem_conversas set implantacao_estado='pausada',implantacao_lease=null,implantacao_erro='Execução interrompida; confira a conversa antes de retomar.' where id=c.id; end if;
  return null;
 end if;
 select * into l from public.guia_onboarding_leads where id=c.implantacao_lead;
 if l.id is null or l.estado in ('encerrada','concluido') then update public.abordagem_conversas set implantacao_estado=case when l.estado='concluido' then 'concluida' else 'pausada' end where id=c.id; return null; end if;
 if exists(select 1 from public.guia_whats_saidas where chave=public.guia_whats_chave(c.telefone)) then update public.abordagem_conversas set implantacao_estado='pausada',implantacao_erro='Contato bloqueado.' where id=c.id;return null;end if;
 select * into m from public.abordagem_mensagens where conversa_id=c.id and id>c.implantacao_ultimo and direcao='cliente' order by id limit 1;
 if not found then return null;end if;
 vez:=gen_random_uuid();
 update public.abordagem_conversas set implantacao_lease=vez,implantacao_desde=now(),implantacao_ultimo=m.id where id=c.id;
 return jsonb_build_object('id',c.id,'lead',l.id,'vez',vez,'telefone',c.telefone,'texto',m.texto,'msg_id',m.id,'videos',c.implantacao_videos);
end $$;
create or replace function public.implantacao_iniciar(id_ uuid, ultimo_ bigint, autor_ uuid, intro_ text, sugestoes_ jsonb)
returns bigint language plpgsql security definer set search_path=public as $$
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
 insert into public.guia_onboarding_leads(telefone,chave,origem,estado,dados,mensagens,teste)
 values(c.telefone,k,'dona','confirmando',jsonb_build_object('implantacao_contexto',left(coalesce(c.perfil_comercial->>'resumo',''),2400),'implantacao_sugestoes',coalesce(sugestoes_,'{}'::jsonb),'nome_fantasia',left(coalesce(nome_salao,''),80)),jsonb_build_array(jsonb_build_object('q','mel','t',left(intro_,1000),'em',now())),false) returning id into n;
 update public.abordagem_conversas set implantacao_estado='iniciando',implantacao_lead=n,implantacao_ultimo=ultimo_,implantacao_autor=autor_,implantacao_desde=now(),implantacao_erro=null where id=id_;
 return n;
end $$;
create or replace function public.implantacao_controle(id_ uuid,acao_ text)
returns boolean language plpgsql security definer set search_path=public as $$
declare c public.abordagem_conversas; l public.guia_onboarding_leads;
begin
 select * into c from public.abordagem_conversas where id=id_ for update;
 if not found or c.arquivada_em is not null then return false; end if;
 if acao_='pausar' and c.implantacao_estado='ativa' then
  update public.abordagem_conversas set implantacao_estado='pausada' where id=id_;return true;
 elsif acao_='retomar' and c.implantacao_estado='pausada'
   and (c.implantacao_lease is null or c.implantacao_desde<now()-interval '4 minutes')
   and exists(select 1 from public.disparo_numeros where instancia=c.instancia)
   and not exists(select 1 from public.guia_whats_saidas where chave=public.guia_whats_chave(c.telefone)) then
   select * into l from public.guia_onboarding_leads where id=c.implantacao_lead for update;
   if not found or l.estado='concluido' or l.salao_id is not null then return false; end if;
   if l.estado='encerrada' then
    -- Reabre somente a ficha bloqueada por documento duplicado, antes do link.
    -- Preserva a memória, o tipo do negócio e os dados comerciais.
    if l.dados->>'encerrada_por' is distinct from 'ja_cadastrado'
       or l.dados->>'passo' is distinct from 'documento'
       or l.token_expira is not null then return false; end if;
    -- O operador deve autorizar a retomada; a próxima mensagem traz o documento.
    update public.guia_onboarding_leads set estado='coletando',
     dados=(dados - array['encerrada_por','cnpj','cpf','sem_cnpj','confirmando','erros','erros_cnpj','erros_consulta','sem_avanco']) || jsonb_build_object('passo','documento'),
     atualizada_em=now() where id=l.id;
   end if;
   update public.abordagem_conversas set implantacao_estado='ativa',implantacao_lease=null,implantacao_erro=null,
    implantacao_ultimo=coalesce((select max(id) from public.abordagem_mensagens where conversa_id=id_),c.implantacao_ultimo) where id=id_;
   return true;
 end if;
 return false;
end $$;
create or replace function public.abordagem_salvar_perfil(id_ uuid,ultimo_ bigint,perfil_ jsonb)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 if jsonb_typeof(perfil_) is distinct from 'object' or length(perfil_::text)>24000 then return false; end if;
 update public.abordagem_conversas c set perfil_comercial=perfil_,perfil_ultimo_id=ultimo_,perfil_atualizado_em=now()
 where c.id=id_ and c.arquivada_em is null and (c.perfil_ultimo_id is null or c.perfil_ultimo_id<=ultimo_)
 and ultimo_=(select max(m.id) from public.abordagem_mensagens m where m.conversa_id=c.id);
 return found;
end $$;

create or replace function public.abordagem_reiniciar_teste(id_ uuid,ultimo_ bigint)
returns uuid language plpgsql security definer set search_path=public as $$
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
 insert into public.abordagem_conversas(instancia,telefone,lugar_id,para,reiniciada_de) values(c.instancia,c.telefone,c.lugar_id,c.para,c.id) returning id into nova;
 return nova;
end $$;
revoke execute on function public.abordagem_reiniciar_teste(uuid,bigint) from public,anon;
grant execute on function public.abordagem_reiniciar_teste(uuid,bigint) to authenticated;
-- CREATE OR REPLACE preserva os grants das funções existentes.
notify pgrst,'reload schema';
