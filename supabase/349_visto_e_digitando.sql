-- 349 · Copiloto: "visto" e "digitando" na conversa.
-- O WhatsApp avisa quando a mensagem foi entregue e lida (o webhook já recebia isso para os disparos) e, quando a
-- pessoa permite, que ela está digitando. Aqui isso passa a ficar na conversa do Copiloto.
-- "Lido" só chega se a pessoa não desligou a confirmação de leitura; "digitando" é melhor-esforço do WhatsApp.

alter table public.abordagem_mensagens add column if not exists status text;
do $$ begin
 if not exists(select 1 from pg_constraint where conname='abordagem_mensagens_status_check') then
  alter table public.abordagem_mensagens add constraint abordagem_mensagens_status_check check (status is null or status in ('enviado','entregue','lido'));
 end if;
end $$;
alter table public.abordagem_conversas add column if not exists digitando_em timestamptz;

-- o status só anda para a frente (enviado → entregue → lido); aviso atrasado não desfaz o "lido"
create or replace function public.abordagem_status(instancia_ text, msg_ text, status_ text)
returns boolean language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
 if status_ not in ('enviado','entregue','lido') or coalesce(msg_,'')='' then return false; end if;
 update public.abordagem_mensagens m set status=status_
   from public.abordagem_conversas c
  where c.id=m.conversa_id and c.instancia=instancia_ and m.msg_id=msg_ and m.direcao='equipe'
    and array_position(array['enviado','entregue','lido'],status_) > coalesce(array_position(array['enviado','entregue','lido'],m.status),0);
 get diagnostics n=row_count;
 return n>0;
end $function$;

create or replace function public.abordagem_digitando(instancia_ text, telefone_ text, ativo_ boolean)
returns boolean language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
 if public.guia_whats_chave(telefone_) is null then return false; end if;
 update public.abordagem_conversas set digitando_em=case when ativo_ then now() else null end
  where instancia=instancia_ and arquivada_em is null and public.guia_whats_chave(telefone)=public.guia_whats_chave(telefone_)
    and (ativo_ or digitando_em is not null);
 get diagnostics n=row_count;
 return n>0;
end $function$;
revoke execute on function public.abordagem_status(text,text,text), public.abordagem_digitando(text,text,boolean) from public, anon, authenticated;
grant execute on function public.abordagem_status(text,text,text), public.abordagem_digitando(text,text,boolean) to service_role;

-- quando a mensagem dela chega, ela parou de digitar
create or replace function public.tg_abordagem_parou_de_digitar() returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
 if new.direcao='cliente' then update public.abordagem_conversas set digitando_em=null where id=new.conversa_id and digitando_em is not null; end if;
 return new;
end $function$;
drop trigger if exists abordagem_parou_de_digitar on public.abordagem_mensagens;
create trigger abordagem_parou_de_digitar after insert on public.abordagem_mensagens for each row execute function public.tg_abordagem_parou_de_digitar();

-- a conversa devolve o status de cada mensagem e se a cliente está digitando agora
CREATE OR REPLACE FUNCTION public.abordagem_conversa(id_ uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 select case when public.eh_plataforma() then (select (to_jsonb(c)-'implantacao_lease')||jsonb_build_object('implantacao_estado',case when l.estado='concluido' then 'concluida' else c.implantacao_estado end,'pode_reiniciar',c.arquivada_em is null and public.telefone_e_de_teste(c.telefone),'testes_anteriores',coalesce((select jsonb_agg(to_jsonb(a) order by a.arquivada_em desc) from (select h.id,h.arquivada_em from public.abordagem_conversas h where h.instancia=c.instancia and h.telefone=c.telefone and h.arquivada_em is not null order by h.arquivada_em desc limit 50)a),'[]'::jsonb),'implantacao_passo',l.dados->>'passo','implantacao_cadastro',l.estado,'implantacao_ultimo_contato',coalesce(l.dados->>'ultimo_contato_em',l.atualizada_em::text),'implantacao_lembrete_em',l.implantacao_lembrete_em,'implantacao_lembrete_ok',l.implantacao_lembrete_ok,'digitando',coalesce(c.digitando_em>now()-interval '12 seconds',false),'mensagens',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from (select id,direcao,texto,em,status from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 100)m),'[]'::jsonb)) from public.abordagem_conversas c left join public.guia_onboarding_leads l on l.id=c.implantacao_lead where c.id=id_) end
$function$;

do $$ begin raise notice '349: visto e digitando no Copiloto (abordagem_status, abordagem_digitando).'; end $$;
