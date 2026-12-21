-- 429: o aviso de mensalidade sai por qualquer número da MIMO conectado, e a resposta da dona não cai no robô
--
-- 1) O aviso (automático e a cobrança à mão) só saía pelo número comercial ou pelo "número da casa". Com esses dois
--    fora do ar, a fila parava ("Nenhum número da MIMO conectado"), mesmo com os outros chips conectados. A escolha
--    do remetente passou para as funções (5.122): comercial, casa e, se nenhum, qualquer outro número da MIMO de pé.
--    O banco só precisa guardar POR QUAL instância cada aviso saiu.
-- 2) Quando a dona responde ao aviso, a mensagem chega num número que pode ter robô (o do guia, o de vendas).
--    cobranca_whats_resposta() reconhece que aquele número mandou um aviso de mensalidade para aquele telefone nas
--    últimas 72 horas: guarda a resposta, avisa a equipe no sino da Plataforma e diz ao webhook para não passar a
--    conversa para o robô. Com ou sem o nono dígito (telefone_variantes, 427).

alter table public.cobranca_whats_fila add column if not exists instancia text;
alter table public.cobrancas_avisos add column if not exists instancia text;

create table if not exists public.cobranca_whats_respostas (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid references public.salons(id) on delete cascade,
  telefone text not null,
  instancia text not null,
  texto text,
  provider_id text unique,
  respondida_auto boolean not null default false,
  recebida_em timestamptz not null default now()
);
create index if not exists cobranca_whats_respostas_tel on public.cobranca_whats_respostas (telefone, recebida_em desc);
alter table public.cobranca_whats_respostas enable row level security;
revoke all on public.cobranca_whats_respostas from public, anon, authenticated;

-- a assinatura ganhou um argumento: sai a antiga (as funções que ainda chamam sem ele continuam servidas pelo padrão)
drop function if exists public.cobranca_whats_resultado(uuid, text, text, text, boolean);
CREATE OR REPLACE FUNCTION public.cobranca_whats_resultado(mensagem uuid, resultado text, remetente_ text DEFAULT NULL::text, erro_ text DEFAULT NULL::text, de_vez boolean DEFAULT false, instancia_ text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if resultado = 'enviado' then
    update public.cobranca_whats_fila set status = 'enviado', enviado_em = now(), erro = null, remetente = remetente_, instancia = instancia_ where id = mensagem;
  elsif resultado = 'esperar' then
    update public.cobranca_whats_fila set status = 'na_fila', tentativas = greatest(0, tentativas - 1), liberado_em = now() + interval '10 minutes',
           erro = coalesce(nullif(left(coalesce(erro_, ''), 300), ''), 'o número da MIMO está desconectado') where id = mensagem;
  else
    update public.cobranca_whats_fila
       set status = case when de_vez or tentativas >= 3 then 'falhou' else 'na_fila' end,
           liberado_em = now() + make_interval(mins => 5 * greatest(1, tentativas)),
           erro = nullif(left(coalesce(erro_, ''), 300), ''), remetente = remetente_
     where id = mensagem;
  end if;
end $function$;
revoke execute on function public.cobranca_whats_resultado(uuid, text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.cobranca_whats_resultado(uuid, text, text, text, boolean, text) to service_role;

drop function if exists public.plataforma_cobranca_registrar(uuid, boolean, uuid, text, text, text, text);
CREATE OR REPLACE FUNCTION public.plataforma_cobranca_registrar(salao uuid, com_pix_ boolean, cobranca uuid, whatsapp_ text, erro_ text, remetente_ text, texto_ text DEFAULT NULL::text, instancia_ text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  s public.salons%rowtype;
  novo uuid;
  valor text;
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  select * into s from public.salons where id = salao;
  if not found then raise exception 'Salão não encontrado.'; end if;
  if public.fase_de_cobranca(salao) not in ('vencido', 'pausado') then raise exception 'Este salão não está vencido.'; end if;
  if whatsapp_ not in ('enviado', 'falhou', 'sem_telefone') then raise exception 'Resultado desconhecido.'; end if;
  insert into public.cobrancas_avisos (salon_id, com_pix, cobranca_id, whatsapp, erro, remetente, enviado_por, texto, instancia)
  values (salao, coalesce(com_pix_, false), cobranca, whatsapp_, nullif(left(coalesce(erro_, ''), 300), ''), nullif(remetente_, ''), auth.uid(), nullif(left(coalesce(texto_, ''), 2000), ''), nullif(instancia_, ''))
  returning id into novo;
  if s.owner_id is not null then
    valor := public.reais((public.mensalidade_do_salao(salao) ->> 'total_cents')::int);
    perform public.notificar(s.owner_id, 'cobranca_lembrete', 'Sua mensalidade está em aberto',
      format('%s: a mensalidade de %s está em aberto. %s', s.name, valor,
        case when com_pix_ then 'O Pix já está pronto em Plano e mensalidade.' else 'Pague por Pix em Plano e mensalidade para a agenda voltar ao normal.' end),
      '/admin/assinatura', jsonb_build_object('salon_id', salao));
  end if;
  return novo;
end $function$;
revoke execute on function public.plataforma_cobranca_registrar(uuid, boolean, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.plataforma_cobranca_registrar(uuid, boolean, uuid, text, text, text, text, text) to authenticated;

-- a dona respondeu a um aviso de mensalidade? Só o servidor chama (webhook do WhatsApp).
create or replace function public.cobranca_whats_resposta(tel text, instancia_ text, texto_ text default null, id_provedor text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  vars text[] := public.telefone_variantes(tel);
  e164 text := public.telefone_e164(tel);
  sal uuid; nome_s text; responder boolean; u record; nova uuid;
begin
  if e164 is null or coalesce(instancia_, '') = '' then return jsonb_build_object('da_cobranca', false); end if;
  -- o aviso mais recente que ESTE número mandou para ESTE telefone
  select x.salon_id into sal from (
    select f.salon_id, f.enviado_em as em from public.cobranca_whats_fila f
     where f.status = 'enviado' and f.instancia = instancia_ and f.enviado_em > now() - interval '72 hours'
       and public.telefone_e164(f.telefone) = any(vars)
    union all
    select a.salon_id, a.em from public.cobrancas_avisos a
     where a.whatsapp = 'enviado' and a.instancia = instancia_ and a.em > now() - interval '72 hours'
       and public.telefone_e164(public.telefone_de_cobranca(a.salon_id)) = any(vars)
  ) x order by x.em desc limit 1;
  if sal is null then return jsonb_build_object('da_cobranca', false); end if;

  -- o WhatsApp reenvia o mesmo evento: a segunda vez não repete aviso nem resposta
  if id_provedor is not null and exists (select 1 from public.cobranca_whats_respostas r where r.provider_id = id_provedor) then
    return jsonb_build_object('da_cobranca', true, 'responder', false, 'repetida', true);
  end if;
  -- a resposta automática sai uma vez a cada 12 horas por conversa; o resto fica para a equipe
  responder := not exists (select 1 from public.cobranca_whats_respostas r
                            where r.telefone = any(vars) and r.instancia = instancia_ and r.respondida_auto and r.recebida_em > now() - interval '12 hours');
  insert into public.cobranca_whats_respostas (salon_id, telefone, instancia, texto, provider_id, respondida_auto)
  values (sal, e164, instancia_, nullif(left(coalesce(texto_, ''), 1000), ''), id_provedor, responder)
  returning id into nova;

  select s.name into nome_s from public.salons s where s.id = sal;
  -- o sino da Plataforma, no máximo um aviso a cada 30 minutos por conversa
  if not exists (select 1 from public.cobranca_whats_respostas r where r.telefone = any(vars) and r.instancia = instancia_ and r.id <> nova and r.recebida_em > now() - interval '30 minutes') then
    for u in select id from public.profiles where role = 'plataforma' loop
      perform public.notificar(u.id, 'cobranca_resposta', coalesce(nome_s, 'Um salão') || ' respondeu ao aviso de mensalidade',
        coalesce(nullif(left(btrim(coalesce(texto_, '')), 160), ''), 'Mandou uma mensagem sem texto (áudio, foto ou figurinha).') || ' Responda pelo WhatsApp do número que enviou o aviso.',
        '/plataforma/saloes/' || sal::text || '?aba=mensalidades', jsonb_build_object('salon_id', sal, 'instancia', instancia_));
    end loop;
  end if;
  return jsonb_build_object('da_cobranca', true, 'responder', responder, 'salao', nome_s);
end $$;
revoke execute on function public.cobranca_whats_resposta(text, text, text, text) from public, anon, authenticated;
grant execute on function public.cobranca_whats_resposta(text, text, text, text) to service_role;

-- ------------------------------------------------------------------------------------------------------------------
-- A fila que esperou pelo número não cobra quem já pagou. Na hora de sair, cada aviso é conferido de novo contra a
-- situação do salão: o que deixou de valer é dispensado (não sai e não conta como falha).
-- ------------------------------------------------------------------------------------------------------------------
create or replace function public.cobranca_whats_ainda_vale(f public.cobranca_whats_fila)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  ativo boolean; sit text; teste timestamptz; pago timestamptz; fim timestamptz;
  cob uuid; k_status text; k_codigo text;
begin
  select x.active, y.situacao, y.teste_ate, y.pago_ate into ativo, sit, teste, pago
    from public.salons x left join public.assinaturas y on y.salon_id = x.id where x.id = f.salon_id;
  if not found or not coalesce(ativo, false) then return false; end if;

  if f.kind in ('cobranca_pix', 'cobranca_pix_codigo') then
    begin
      select nullif(n.data ->> 'cobranca', '')::uuid into cob from public.notifications n where n.id = f.notification_id;
    exception when others then cob := null;
    end;
    if cob is null then
      -- aviso sem a mensalidade amarrada (ou apagado no app): vale enquanto ninguém pagou depois dele
      return not exists (select 1 from public.cobrancas_mimo k where k.salon_id = f.salon_id and k.status = 'pago' and k.pago_em >= f.criado_em);
    end if;
    select k.status, k.copia_cola into k_status, k_codigo from public.cobrancas_mimo k where k.id = cob and k.salon_id = f.salon_id;
    if not found then return false; end if;
    if f.kind = 'cobranca_pix_codigo' then
      -- o código só sai se ainda é o Pix em aberto, sem ter sido trocado por outro
      return k_status = 'aguardando' and btrim(coalesce(k_codigo, '')) = btrim(coalesce(f.corpo, ''));
    end if;
    return k_status in ('a_criar', 'aguardando');
  end if;

  if f.kind in ('teste_acabando', 'modo_leitura', 'painel_bloqueado') then
    fim := case when sit = 'teste' then teste else pago end;
    if fim is null then return false; end if;
    if f.kind = 'teste_acabando' then return fim > now() and fim <= now() + interval '3 days'; end if;
    return fim <= now();   -- pagou: o período andou para a frente e o aviso de vencido não vale mais
  end if;
  return true;
exception when others then
  return true;   -- na dúvida, o aviso segue como sempre seguiu
end $$;
revoke execute on function public.cobranca_whats_ainda_vale(public.cobranca_whats_fila) from public, anon, authenticated;
grant execute on function public.cobranca_whats_ainda_vale(public.cobranca_whats_fila) to service_role;

create or replace function public.cobranca_whats_puxar(quantas integer default 10)
returns table(id uuid, telefone text, corpo text)
language plpgsql security definer set search_path = public as $$
begin
  -- o que ficou "enviando" de uma execução que morreu volta para a fila
  update public.cobranca_whats_fila f set status = 'na_fila', erro = coalesce(f.erro, 'envio interrompido; devolvido para a fila')
   where f.status = 'enviando' and f.liberado_em < now() - interval '10 minutes';
  -- esperou 24 horas pelo número da MIMO: desiste (o aviso do app e o push já foram)
  update public.cobranca_whats_fila f set status = 'cancelado', erro = coalesce(f.erro, 'passou de 24 horas na fila')
   where f.status = 'na_fila' and f.criado_em < now() - interval '24 hours';
  -- a chave foi desligada com mensagens esperando: não saem
  if not coalesce((select c.whatsapp_auto from public.cobranca_config c where c.id = 1), false) then
    update public.cobranca_whats_fila f set status = 'cancelado', erro = 'os avisos pelo WhatsApp foram desligados na Plataforma' where f.status = 'na_fila';
    return;
  end if;
  -- 429: quem pagou (ou mudou de situação) enquanto o aviso esperava não é cobrada de novo
  update public.cobranca_whats_fila f set status = 'cancelado', erro = 'dispensado: o salão já pagou ou a situação mudou enquanto o aviso esperava'
   where f.status = 'na_fila' and f.liberado_em <= now() and not public.cobranca_whats_ainda_vale(f);
  return query
  with escolhidas as (
    select f.id from public.cobranca_whats_fila f
     where f.status = 'na_fila' and f.liberado_em <= now()
     order by f.liberado_em, f.criado_em
     limit greatest(1, least(coalesce(quantas, 10), 30))
     for update skip locked
  ), marcadas as (
    update public.cobranca_whats_fila f set status = 'enviando', tentativas = f.tentativas + 1
      from escolhidas e where f.id = e.id
    returning f.id, f.telefone, f.corpo, f.liberado_em, f.criado_em
  )
  select m.id, m.telefone, m.corpo from marcadas m order by m.liberado_em, m.criado_em;
end $$;

-- o que foi dispensado não é falha: conta à parte no cartão da Plataforma
create or replace function public.plataforma_cobranca_config()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then jsonb_build_object(
    'whatsapp_auto', (select c.whatsapp_auto from public.cobranca_config c where c.id = 1),
    'atualizado_em', (select c.atualizado_em from public.cobranca_config c where c.id = 1),
    'na_fila', (select count(*) from public.cobranca_whats_fila f where f.status in ('na_fila', 'enviando')),
    'esperando_numero', (select count(*) from public.cobranca_whats_fila f where f.status = 'na_fila' and f.erro like '%conectado%'),
    'enviados_7d', (select count(*) from public.cobranca_whats_fila f where f.status = 'enviado' and f.enviado_em >= now() - interval '7 days'),
    'falhas_7d', (select count(*) from public.cobranca_whats_fila f where f.status in ('falhou', 'cancelado') and coalesce(f.erro, '') not like 'dispensado:%' and f.criado_em >= now() - interval '7 days'),
    'dispensados_7d', (select count(*) from public.cobranca_whats_fila f where f.status = 'cancelado' and f.erro like 'dispensado:%' and f.criado_em >= now() - interval '7 days'),
    'ultimo_envio', (select max(f.enviado_em) from public.cobranca_whats_fila f where f.status = 'enviado')
  ) end;
$$;
