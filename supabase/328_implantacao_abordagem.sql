
-- 328: adesão autorizada no próprio chip da abordagem. O agente existente
-- prepara o cadastro; configuração operacional completa é uma etapa futura.
alter table public.abordagem_conversas add column if not exists implantacao_estado text not null default 'comercial' check (implantacao_estado in ('comercial','iniciando','ativa','pausada','concluida'));
alter table public.abordagem_conversas add column if not exists implantacao_lead bigint references public.guia_onboarding_leads(id) on delete set null;
alter table public.abordagem_conversas add column if not exists implantacao_ultimo bigint not null default 0;
alter table public.abordagem_conversas add column if not exists implantacao_lease uuid;
alter table public.abordagem_conversas add column if not exists implantacao_desde timestamptz;
alter table public.abordagem_conversas add column if not exists implantacao_autor uuid;
alter table public.abordagem_conversas add column if not exists implantacao_erro text;
alter table public.abordagem_conversas add column if not exists implantacao_videos text[] not null default '{}';
create unique index if not exists abordagem_implantacao_lead on public.abordagem_conversas(implantacao_lead) where implantacao_lead is not null;

create or replace function public.implantacao_iniciar(id_ uuid, ultimo_ bigint, autor_ uuid, intro_ text, sugestoes_ jsonb)
returns bigint language plpgsql security definer set search_path=public as $$
declare c public.abordagem_conversas; n bigint; k text; nome_salao text;
begin
 select * into c from public.abordagem_conversas where id=id_ for update;
 if not found or c.implantacao_estado<>'comercial' or c.implantacao_lead is not null then raise exception 'Conversa já encaminhada ou indisponível.'; end if;
 if ultimo_ is null or ultimo_ is distinct from (select max(id) from public.abordagem_mensagens where conversa_id=id_) then raise exception 'A conversa mudou. Revise antes de ativar.'; end if;
 k:=public.guia_whats_chave(c.telefone);
 if k is null then raise exception 'Telefone inválido.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(k,328));
 if not exists(select 1 from public.disparo_numeros where instancia=c.instancia) or exists(select 1 from public.guia_whats_saidas where chave=k) then raise exception 'Contato bloqueado ou chip indisponível.'; end if;
 if coalesce((public.guia_onboarding_conferir(tel_=>c.telefone)#>>'{numero,em_uso}')::boolean,false) then raise exception 'Este número já tem conta na MIMO. Encaminhe ao suporte.'; end if;
 if exists(select 1 from public.guia_onboarding_leads l where l.chave=k and not l.teste and l.estado not in ('encerrada','concluido') and (l.atualizada_em>now()-interval '48 hours' or exists(select 1 from public.abordagem_conversas a where a.implantacao_lead=l.id))) then raise exception 'Já há um cadastro em andamento para este número. Não duplique.'; end if;
 select nome into nome_salao from public.guia_lugares where id=c.lugar_id;
 insert into public.guia_onboarding_leads(telefone,chave,origem,estado,dados,mensagens,teste)
 values(c.telefone,k,'dona','confirmando',jsonb_build_object('implantacao_contexto',left(coalesce(c.perfil_comercial->>'resumo',''),2400),'implantacao_sugestoes',coalesce(sugestoes_,'{}'::jsonb),'nome_fantasia',left(coalesce(nome_salao,''),80)),jsonb_build_array(jsonb_build_object('q','mel','t',left(intro_,1000),'em',now())),false) returning id into n;
 update public.abordagem_conversas set implantacao_estado='iniciando',implantacao_lead=n,implantacao_ultimo=ultimo_,implantacao_autor=autor_,implantacao_desde=now(),implantacao_erro=null where id=id_;
 return n;
end $$;

-- Uma execução por conversa; a mensagem capturada já é a fila durável.
-- Se houve interrupção de uma execução, não reenvia automaticamente.
create or replace function public.implantacao_pegar(instancia_ text,tel_ text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c public.abordagem_conversas; m public.abordagem_mensagens; l public.guia_onboarding_leads; vez uuid;
begin
 select * into c from public.abordagem_conversas where instancia=instancia_ and telefone=regexp_replace(tel_,'[^0-9]','','g') for update;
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

create or replace function public.implantacao_contexto(id_ uuid,vez_ uuid)
returns jsonb language sql stable security definer set search_path=public as $$
 select jsonb_build_object('config',(select to_jsonb(o)-'atualizado_por' from public.guia_onboarding_config o where o.id=1),'mel',(select jsonb_build_object('ligado',w.ligado,'numero',w.numero,'instancia',w.instancia,'numero_avisos',w.numero_avisos,'sobre_agenda',w.sobre_agenda) from public.guia_whats_config w where w.id=1),'conversa',to_jsonb(l)-'chave')
 from public.abordagem_conversas c join public.guia_onboarding_leads l on l.id=c.implantacao_lead
 where c.id=id_ and c.implantacao_estado='ativa' and c.implantacao_lease=vez_ and not exists(select 1 from public.guia_whats_saidas s where s.chave=public.guia_whats_chave(c.telefone))
$$;
create or replace function public.implantacao_finalizar(id_ uuid,vez_ uuid,erro_ text,pausar_ boolean,video_ text default null)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 update public.abordagem_conversas c set implantacao_lease=null,implantacao_erro=left(erro_,500),implantacao_estado=case when c.implantacao_estado='pausada' or pausar_ or erro_ is not null then 'pausada' when exists(select 1 from public.guia_onboarding_leads l where l.id=c.implantacao_lead and l.estado='concluido') then 'concluida' else c.implantacao_estado end,
 implantacao_videos=case when video_ is null or video_=any(c.implantacao_videos) then c.implantacao_videos else array_append(c.implantacao_videos,video_) end
 where c.id=id_ and c.implantacao_lease=vez_;
 return found;
end $$;
create or replace function public.implantacao_controle(id_ uuid,acao_ text)
returns boolean language plpgsql security definer set search_path=public as $$
declare c public.abordagem_conversas;
begin
 select * into c from public.abordagem_conversas where id=id_ for update;
 if not found then return false; end if;
 if acao_='pausar' and c.implantacao_estado='ativa' then
 update public.abordagem_conversas set implantacao_estado='pausada' where id=id_;return true;
 elsif acao_='retomar' and c.implantacao_estado='pausada' and (c.implantacao_lease is null or c.implantacao_desde<now()-interval '4 minutes') and exists(select 1 from public.guia_onboarding_leads l where l.id=c.implantacao_lead and l.estado not in ('encerrada','concluido')) and not exists(select 1 from public.guia_whats_saidas where chave=public.guia_whats_chave(c.telefone)) then
 -- Não responder mensagens antigas após intervenção humana. A próxima mensagem inicia a retomada.
 update public.abordagem_conversas set implantacao_estado='ativa',implantacao_lease=null,implantacao_erro=null,implantacao_ultimo=coalesce((select max(id) from public.abordagem_mensagens where conversa_id=id_),c.implantacao_ultimo) where id=id_;return true;
 end if;
 return false;
end $$;
-- Isola as fichas desta implantação do roteamento original por telefone.
create or replace function public.guia_onboarding_contexto(tel_ text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k text := public.guia_whats_chave(tel_);
  cv public.guia_onboarding_leads;
begin
  if random() < 0.02 then
    delete from public.guia_onboarding_leads where (teste and atualizada_em < now() - interval '1 day')
       or (estado in ('encerrada', 'concluido') and atualizada_em < now() - interval '180 days');
  end if;
  select * into cv from public.guia_onboarding_leads c
   where c.chave = k and not exists(select 1 from public.abordagem_conversas a where a.implantacao_lead=c.id) and c.estado not in ('encerrada', 'concluido') and c.atualizada_em > now() - interval '48 hours'
   order by c.atualizada_em desc limit 1;
  return jsonb_build_object(
    'config', (select to_jsonb(c) - 'atualizado_por' from public.guia_onboarding_config c where c.id = 1),
    'mel', (select jsonb_build_object('ligado', w.ligado, 'numero', w.numero, 'instancia', w.instancia, 'numero_avisos', w.numero_avisos, 'sobre_agenda', w.sobre_agenda) from public.guia_whats_config w where w.id = 1),
    'conversa', case when cv.id is null then null else to_jsonb(cv) - 'chave' end);
end $$;
create or replace function public.abordagem_conversa(id_ uuid)
returns jsonb language sql stable security definer set search_path=public as $$
 select case when public.eh_plataforma() then (select (to_jsonb(c)-'implantacao_lease')||jsonb_build_object('implantacao_estado',case when l.estado='concluido' then 'concluida' else c.implantacao_estado end,'implantacao_passo',l.dados->>'passo','implantacao_cadastro',l.estado,'mensagens',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from (select id,direcao,texto,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 100)m),'[]'::jsonb)) from public.abordagem_conversas c left join public.guia_onboarding_leads l on l.id=c.implantacao_lead where c.id=id_) end;
$$;
revoke execute on function public.abordagem_conversa(uuid) from public,anon;
grant execute on function public.abordagem_conversa(uuid) to authenticated;
do $$ declare f text;begin
 foreach f in array array['implantacao_iniciar(uuid,bigint,uuid,text,jsonb)','implantacao_pegar(text,text)','implantacao_contexto(uuid,uuid)','implantacao_finalizar(uuid,uuid,text,boolean,text)','implantacao_controle(uuid,text)'] loop
 execute 'revoke execute on function public.'||f||' from public,anon,authenticated';
 execute 'grant execute on function public.'||f||' to service_role';
 end loop;
end $$;
notify pgrst,'reload schema';
