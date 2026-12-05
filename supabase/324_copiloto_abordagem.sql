-- 324: copiloto humano de abordagem. Nenhum gatilho envia mensagens.
create table if not exists public.abordagem_conversas (
 id uuid primary key default gen_random_uuid(), instancia text not null, telefone text not null,
 lugar_id uuid not null, para text not null default 'salao' check(para in ('salao','dono')),
 criado_em timestamptz not null default now(), unique(instancia,telefone)
);
create table if not exists public.abordagem_mensagens (
 id bigint generated always as identity primary key, conversa_id uuid not null references public.abordagem_conversas(id) on delete cascade,
 msg_id text not null, direcao text not null check(direcao in ('equipe','cliente')), texto text not null,
 em timestamptz not null default now(), unique(conversa_id,msg_id)
);
alter table public.abordagem_conversas enable row level security;
alter table public.abordagem_mensagens enable row level security;
revoke all on public.abordagem_conversas, public.abordagem_mensagens from public,anon,authenticated;
grant select,insert,update on public.abordagem_conversas,public.abordagem_mensagens to service_role;
grant usage,select on sequence public.abordagem_mensagens_id_seq to service_role;
create index if not exists abordagem_mensagens_conversa on public.abordagem_mensagens(conversa_id,id desc);
create or replace function public.abordagem_abrir_conversa(instancia_ text, telefone_ text,lugar_ uuid,para_ text)
returns uuid language plpgsql security definer set search_path=public as $$
declare c public.abordagem_conversas;
begin
 if not exists(select 1 from public.disparo_numeros where instancia=instancia_) then raise exception 'Número não autorizado'; end if;
 insert into public.abordagem_conversas(instancia,telefone,lugar_id,para) values(instancia_,telefone_,lugar_,para_) on conflict(instancia,telefone) do nothing;
 select * into c from public.abordagem_conversas where instancia=instancia_ and telefone=telefone_;
 if c.lugar_id<>lugar_ then raise exception 'Número já vinculado a outro salão na caixa de entrada'; end if;
 return c.id;
end $$;
revoke execute on function public.abordagem_abrir_conversa(text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.abordagem_abrir_conversa(text,text,uuid,text) to service_role;
create or replace function public.abordagem_capturar(instancia_ text, telefone_ text,msg_ text,direcao_ text,texto_ text)
returns boolean language plpgsql security definer set search_path=public as $$
declare cid uuid;
begin
 if not exists(select 1 from public.disparo_numeros where instancia=instancia_) or coalesce(msg_,'')='' or coalesce(texto_,'')='' then return false; end if;
 select id into cid from public.abordagem_conversas where instancia=instancia_ and telefone=regexp_replace(telefone_,'[^0-9]','','g');
 if cid is null then return false; end if;
 insert into public.abordagem_mensagens(conversa_id,msg_id,direcao,texto) values(cid,msg_,direcao_,left(texto_,8000)) on conflict(conversa_id,msg_id) do nothing;
 return true;
end $$;
revoke execute on function public.abordagem_capturar(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.abordagem_capturar(text,text,text,text,text) to service_role;
create or replace function public.abordagem_caixa()
returns jsonb language sql stable security definer set search_path=public as $$
 select case when public.eh_plataforma() then coalesce(jsonb_agg(to_jsonb(x) order by x.ultimo_em desc nulls last),'[]'::jsonb) end from (
 select c.id,c.lugar_id,c.instancia,c.telefone,c.para,l.nome,s.rotulo,m.texto ultima,m.direcao,m.em ultimo_em,m.id ultimo_id
 from public.abordagem_conversas c join public.guia_lugares l on l.id=c.lugar_id join public.disparo_numeros s on s.instancia=c.instancia
 join lateral(select id,texto,direcao,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 1)m on true
 order by m.em desc limit 200) x;
$$;
revoke execute on function public.abordagem_caixa() from public,anon;
grant execute on function public.abordagem_caixa() to authenticated;
create or replace function public.abordagem_conversa(id_ uuid)
returns jsonb language sql stable security definer set search_path=public as $$
 select case when public.eh_plataforma() then (select to_jsonb(c)||jsonb_build_object('mensagens',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from (select id,direcao,texto,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 100)m),'[]'::jsonb)) from public.abordagem_conversas c where c.id=id_) end;
$$;
revoke execute on function public.abordagem_conversa(uuid) from public,anon;
grant execute on function public.abordagem_conversa(uuid) to authenticated;
notify pgrst,'reload schema';
