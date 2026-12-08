-- 352 · "Digitando" que não aparecia no Copiloto.
-- A 349 só aceitava o aviso quando ele vinha com o número de telefone. O WhatsApp passou a mandar a presença, em
-- muitas conversas, com um identificador interno (terminado em @lid) no lugar do número; esses avisos eram jogados
-- fora. Aqui a conversa guarda esse identificador quando ele aparece junto de uma mensagem, e a presença é aceita
-- pelos dois caminhos. Também fica registrado o último aviso recebido por chip, para dar para conferir se ele chega.

alter table public.abordagem_conversas add column if not exists lid text;
create index if not exists abordagem_conversas_lid on public.abordagem_conversas (instancia, lid) where lid is not null;

create table if not exists public.abordagem_presenca_diag (
 instancia text primary key,
 em timestamptz not null default now(),
 tipo text,            -- 'numero' ou 'lid': como o contato veio identificado
 presenca text,        -- composing, paused, available...
 casou boolean,        -- achou a conversa?
 total bigint not null default 0
);
alter table public.abordagem_presenca_diag enable row level security;

create or replace function public.abordagem_lid(instancia_ text, telefone_ text, lid_ text)
returns boolean language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
 if coalesce(lid_,'')='' or public.guia_whats_chave(telefone_) is null then return false; end if;
 update public.abordagem_conversas set lid=left(lid_,80)
  where instancia=instancia_ and arquivada_em is null and public.guia_whats_chave(telefone)=public.guia_whats_chave(telefone_) and lid is distinct from left(lid_,80);
 get diagnostics n=row_count;
 return n>0;
end $function$;

-- jids_: os identificadores que vieram no aviso (número@s.whatsapp.net e/ou algo@lid), sem ordem definida
create or replace function public.abordagem_presenca(instancia_ text, jids_ text[], presenca_ text)
returns boolean language plpgsql security definer set search_path to 'public' as $function$
declare j text; n int:=0; ativo boolean:=presenca_ in ('composing','recording'); tipo_ text; base text;
begin
 foreach j in array coalesce(jids_,'{}') loop
  base:=split_part(split_part(j,'@',1),':',1);
  if j like '%@s.whatsapp.net' and public.guia_whats_chave(base) is not null then
   tipo_:=coalesce(tipo_,'numero');
   update public.abordagem_conversas set digitando_em=case when ativo then now() else null end
    where instancia=instancia_ and arquivada_em is null and public.guia_whats_chave(telefone)=public.guia_whats_chave(base) and (ativo or digitando_em is not null);
   get diagnostics n=row_count;
  elsif j like '%@lid' and base<>'' then
   tipo_:=coalesce(tipo_,'lid');
   update public.abordagem_conversas set digitando_em=case when ativo then now() else null end
    where instancia=instancia_ and arquivada_em is null and lid=base and (ativo or digitando_em is not null);
   get diagnostics n=row_count;
  end if;
  exit when n>0;
 end loop;
 insert into public.abordagem_presenca_diag as d (instancia,em,tipo,presenca,casou,total) values (instancia_,now(),tipo_,left(presenca_,20),n>0 or (not ativo and tipo_ is not null),1)
  on conflict (instancia) do update set em=now(),tipo=excluded.tipo,presenca=excluded.presenca,casou=excluded.casou,total=d.total+1;
 return n>0;
end $function$;

revoke execute on function public.abordagem_lid(text,text,text), public.abordagem_presenca(text,text[],text) from public, anon, authenticated;
grant execute on function public.abordagem_lid(text,text,text), public.abordagem_presenca(text,text[],text) to service_role;

do $$ begin raise notice '352: presença aceita por número ou por identificador interno; último aviso registrado por chip.'; end $$;
