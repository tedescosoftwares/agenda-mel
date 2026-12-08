-- 353 · Mais de um número de WhatsApp no guia.
-- O número do guia recebe a cliente e avisa o salão. Com muita procura, um número só abre conversas demais com
-- salões no mesmo dia e o WhatsApp o restringe (e desconecta). Aqui o guia passa a ter uma LISTA de números:
--   · cada contato (cliente ou salão) fala sempre com o mesmo número: a rota fica gravada;
--   · quem escreve para um número fica nele; o salão avisado pela primeira vez vai para o número menos carregado;
--   · cada número tem um teto diário de conversas NOVAS abertas por ele (quem já escreveu não conta);
--   · número que cai sai da fila e os contatos dele são reatribuídos na mensagem seguinte.
-- O número principal continua em guia_whats_config; esta tabela guarda os extras e o estado de todos.

create table if not exists public.guia_whats_numeros (
 instancia text primary key,
 numero text not null,
 ativo boolean not null default true,
 limite_dia integer not null default 30 check (limite_dia between 1 and 500),
 estado text,                 -- open | connecting | close | nao_existe | caiu (null = ainda não conferido)
 estado_em timestamptz,
 caiu_em timestamptz,
 criado_em timestamptz not null default now()
);
alter table public.guia_whats_numeros enable row level security;
comment on table public.guia_whats_numeros is 'Guia (353): números extras do WhatsApp do guia e o estado de todos. O principal fica em guia_whats_config.';

create table if not exists public.guia_whats_rotas (
 chave text primary key,
 instancia text not null,
 tipo text not null check (tipo in ('entrada','saida')),   -- entrada: o contato escreveu primeiro; saida: o guia abriu a conversa
 criada_em timestamptz not null default now(),
 atualizada_em timestamptz not null default now()
);
create index if not exists guia_whats_rotas_instancia on public.guia_whats_rotas (instancia, criada_em);
alter table public.guia_whats_rotas enable row level security;
comment on table public.guia_whats_rotas is 'Guia (353): por qual número do guia cada contato é atendido.';

-- todos os números do guia: o principal (da configuração) e os extras
create or replace function public.guia_whats_pool()
returns table (instancia text, numero text, principal boolean, ativo boolean, limite_dia integer, estado text, estado_em timestamptz, caiu_em timestamptz)
language sql stable security definer set search_path to 'public' as $function$
 select c.instancia, c.numero, true, coalesce(n.ativo,true), coalesce(n.limite_dia,30), n.estado, n.estado_em, n.caiu_em
   from public.guia_whats_config c left join public.guia_whats_numeros n on n.instancia=c.instancia where c.id=1
 union all
 select n.instancia, n.numero, false, n.ativo, n.limite_dia, n.estado, n.estado_em, n.caiu_em
   from public.guia_whats_numeros n where n.instancia<>(select instancia from public.guia_whats_config where id=1)
$function$;

create or replace function public.guia_whats_instancias()
returns text[] language sql stable security definer set search_path to 'public' as $function$
 select coalesce(array_agg(instancia),'{}') from public.guia_whats_pool()
$function$;

create or replace function public.guia_whats_numero_estado(instancia_ text, estado_ text)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare num text;
begin
 select numero into num from public.guia_whats_pool() where instancia=instancia_;
 if not found then return; end if;
 insert into public.guia_whats_numeros as n (instancia,numero,estado,estado_em,caiu_em) values (instancia_,coalesce(num,''),left(estado_,20),now(),case when estado_='caiu' then now() end)
 on conflict (instancia) do update set estado=excluded.estado, estado_em=now(), caiu_em=case when excluded.estado='caiu' then now() when excluded.estado='open' then null else n.caiu_em end
  where n.estado is distinct from excluded.estado or n.estado_em<now()-interval '5 minutes';
end $function$;

-- Por qual número falar com este contato. recebida_: o número em que ele acabou de escrever (fica nele).
create or replace function public.guia_whats_rota(tel_ text, recebida_ text default null)
returns text language plpgsql security definer set search_path to 'public' as $function$
declare k text:=public.guia_whats_chave(tel_); principal_ text; r public.guia_whats_rotas; escolhida text;
 hoje timestamptz:=date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
 select instancia into principal_ from public.guia_whats_config where id=1;
 if k is null then return coalesce(recebida_,principal_); end if;
 if recebida_ is not null and exists(select 1 from public.guia_whats_pool() p where p.instancia=recebida_) then
  insert into public.guia_whats_rotas as x (chave,instancia,tipo) values (k,recebida_,'entrada')
  on conflict (chave) do update set instancia=excluded.instancia, atualizada_em=now(),
     tipo=case when x.instancia=excluded.instancia then x.tipo else 'entrada' end;
  perform public.guia_whats_numero_estado(recebida_,'open');   -- se chegou mensagem por ele, está de pé
  return recebida_;
 end if;
 select * into r from public.guia_whats_rotas where chave=k for update;
 if found and exists(select 1 from public.guia_whats_pool() p where p.instancia=r.instancia and p.ativo and coalesce(p.estado,'open') not in ('close','nao_existe','caiu')) then
  return r.instancia;
 end if;
 -- conversa nova (ou o número dela caiu): o disponível com menos conversas abertas hoje, respeitando o teto de cada um
 select p.instancia into escolhida
   from public.guia_whats_pool() p
   left join lateral (select count(*) n from public.guia_whats_rotas x where x.instancia=p.instancia and x.tipo='saida' and x.criada_em>=hoje) q on true
  where p.ativo and coalesce(p.estado,'open') not in ('close','nao_existe','caiu')
  order by (q.n>=p.limite_dia), q.n::numeric/p.limite_dia, p.principal desc, p.instancia limit 1;
 if escolhida is null then return coalesce(r.instancia,principal_); end if;   -- nenhum de pé: tenta pelo de sempre
 insert into public.guia_whats_rotas as x (chave,instancia,tipo) values (k,escolhida,'saida')
 on conflict (chave) do update set instancia=excluded.instancia, tipo='saida', criada_em=now(), atualizada_em=now();
 return escolhida;
end $function$;

-- o número que o site mostra à cliente: o disponível que recebeu menos conversas novas hoje
create or replace function public.guia_whats_numero_de_entrada()
returns text language sql stable security definer set search_path to 'public' as $function$
 select p.numero from public.guia_whats_pool() p
   left join lateral (select count(*) n from public.guia_whats_rotas x where x.instancia=p.instancia and x.tipo='entrada'
        and x.criada_em>=(date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')) q on true
  where p.ativo and coalesce(p.numero,'')<>'' and coalesce(p.estado,'open') not in ('close','nao_existe','caiu')
  order by q.n, p.principal desc, p.instancia limit 1
$function$;

CREATE OR REPLACE FUNCTION public.guia_contato_config()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when c.ligado and c.numero is not null
              then jsonb_build_object('ligado', true, 'numero', coalesce(public.guia_whats_numero_de_entrada(), c.numero), 'botoes', to_jsonb(c.botoes), 'msg_cliente', c.msg_cliente)
              else jsonb_build_object('ligado', false) end
    from public.guia_whats_config c where c.id = 1
$function$;

-- Plataforma: a lista com os números de hoje
create or replace function public.guia_whats_numeros_listar()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare hoje timestamptz:=date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
 if not public.eh_plataforma() then raise exception 'só a Plataforma' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('instancia',p.instancia,'numero',p.numero,'principal',p.principal,'ativo',p.ativo,'limite_dia',p.limite_dia,
   'estado',p.estado,'estado_em',p.estado_em,'caiu_em',p.caiu_em,
   'novas_hoje',(select count(*) from public.guia_whats_rotas x where x.instancia=p.instancia and x.tipo='saida' and x.criada_em>=hoje),
   'recebidas_hoje',(select count(*) from public.guia_whats_rotas x where x.instancia=p.instancia and x.tipo='entrada' and x.criada_em>=hoje),
   'contatos',(select count(*) from public.guia_whats_rotas x where x.instancia=p.instancia)) order by p.principal desc, p.instancia) from public.guia_whats_pool() p),'[]'::jsonb);
end $function$;

create or replace function public.guia_whats_numero_salvar(d jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare inst text:=nullif(btrim(d->>'instancia'),''); num text:=regexp_replace(coalesce(d->>'numero',''),'\D','','g'); principal_ text; lim int:=least(500,greatest(1,coalesce(nullif(d->>'limite_dia','')::int,30))); n int;
begin
 if not public.eh_plataforma() then raise exception 'só a Plataforma' using errcode='42501'; end if;
 select instancia into principal_ from public.guia_whats_config where id=1;
 if inst is null then
  if length(num) not between 12 and 13 then raise exception 'Informe o número com DDI e DDD (ex.: 5513999990000).'; end if;
  if exists(select 1 from public.guia_whats_pool() p where regexp_replace(coalesce(p.numero,''),'\D','','g')=num) then raise exception 'Esse número já está na lista.'; end if;
  if (select count(*) from public.guia_whats_numeros)>=20 then raise exception 'Limite de 20 números.'; end if;
  select coalesce(max(nullif(regexp_replace(instancia,'^.*-(\d+)$','\1'),instancia)::int),1)+1 into n from public.guia_whats_numeros where instancia like principal_||'-%';
  inst:=principal_||'-'||n;
  insert into public.guia_whats_numeros(instancia,numero,limite_dia) values(inst,num,lim);
 else
  if not exists(select 1 from public.guia_whats_pool() p where p.instancia=inst) then raise exception 'Número não encontrado.'; end if;
  insert into public.guia_whats_numeros as x (instancia,numero,ativo,limite_dia)
   values(inst,(select coalesce(numero,'') from public.guia_whats_pool() where instancia=inst),coalesce((d->>'ativo')::boolean,true),lim)
  on conflict (instancia) do update set ativo=coalesce((d->>'ativo')::boolean,x.ativo), limite_dia=case when d ? 'limite_dia' then lim else x.limite_dia end;
 end if;
 return jsonb_build_object('ok',true,'instancia',inst);
end $function$;

create or replace function public.guia_whats_numero_remover(instancia_ text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
begin
 if not public.eh_plataforma() then raise exception 'só a Plataforma' using errcode='42501'; end if;
 if instancia_=(select instancia from public.guia_whats_config where id=1) then raise exception 'O número principal não pode ser removido; troque-o na configuração.'; end if;
 delete from public.guia_whats_numeros where instancia=instancia_;
 delete from public.guia_whats_rotas where instancia=instancia_;   -- os contatos dele são reatribuídos na próxima mensagem
 return jsonb_build_object('ok',true);
end $function$;

revoke execute on function public.guia_whats_pool(), public.guia_whats_instancias(), public.guia_whats_numero_estado(text,text), public.guia_whats_rota(text,text), public.guia_whats_numero_de_entrada() from public, anon, authenticated;
grant execute on function public.guia_whats_pool(), public.guia_whats_instancias(), public.guia_whats_numero_estado(text,text), public.guia_whats_rota(text,text), public.guia_whats_numero_de_entrada() to service_role;
revoke execute on function public.guia_whats_numeros_listar(), public.guia_whats_numero_salvar(jsonb), public.guia_whats_numero_remover(text) from public, anon;
grant execute on function public.guia_whats_numeros_listar(), public.guia_whats_numero_salvar(jsonb), public.guia_whats_numero_remover(text) to authenticated, service_role;

do $$ begin raise notice '353: o guia aceita vários números; cada contato fica preso a um e os novos vão para o menos carregado.'; end $$;
