-- 440: ações de suporte na ficha da cliente (Plataforma). Tudo só para a equipe da plataforma, e tudo
-- fica no registro (438): quem fez, quando e o que mudou.
--
--   plataforma_cliente_juntar     liga a ficha sem conta à conta da mesma pessoa. Só com o mesmo telefone.
--   plataforma_cliente_separar    desfaz a ligação (ligou a pessoa errada).
--   plataforma_cliente_corrigir   corrige nome e telefone. Telefone novo na conta volta a "não confirmado".
--   plataforma_cliente_avisos     desliga (ou religa) lembretes e e-mails a pedido dela. Ofertas só se
--                                 desligam por aqui: aceitar é com ela, no app.
--   plataforma_mensagem_reenviar  devolve à fila uma mensagem que falhou, se ainda fizer sentido mandar.
--
-- Nenhuma delas mexe nos horários nem manda nada para a cliente além da mensagem reenviada.

create or replace function public.plataforma_cliente_juntar(ficha_ uuid, conta_ uuid)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare f public.salao_clientes%rowtype; p public.profiles%rowtype; outra text; casa text;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  select * into f from public.salao_clientes where id = ficha_ for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'Ficha não encontrada. Pode ter sido apagada.'); end if;
  if f.client_id is not null then return jsonb_build_object('ok', false, 'motivo', 'Esta ficha já está ligada a uma conta.'); end if;
  select * into p from public.profiles where id = conta_ and role = 'cliente';
  if not found then return jsonb_build_object('ok', false, 'motivo', 'Conta não encontrada.'); end if;
  if f.telefone_chave is null or p.phone_chave is null or f.telefone_chave <> p.phone_chave then
    return jsonb_build_object('ok', false, 'motivo', 'Os telefones são diferentes. Só dá para juntar cadastros com o mesmo telefone.');
  end if;
  select name into casa from public.salons where id = f.salon_id;
  select btrim(x.nome || ' ' || coalesce(x.sobrenome, '')) into outra from public.salao_clientes x where x.salon_id = f.salon_id and x.client_id = conta_;
  if found then
    return jsonb_build_object('ok', false, 'motivo', format('Ela já tem uma ficha ligada à conta em %s (%s). A ficha repetida precisa ser apagada pelo painel do salão.', casa, outra));
  end if;
  update public.salao_clientes set client_id = conta_, atualizado_em = now() where id = f.id;
  perform public.plataforma_cliente_anotar('juntou', 'conta', conta_, p.full_name,
    jsonb_build_object('ficha', f.id, 'ficha_nome', btrim(f.nome || ' ' || coalesce(f.sobrenome, '')), 'salao', casa));
  return jsonb_build_object('ok', true, 'conta', conta_, 'salao', casa);
end;
$$;
revoke execute on function public.plataforma_cliente_juntar(uuid, uuid) from public, anon;
grant execute on function public.plataforma_cliente_juntar(uuid, uuid) to authenticated;

create or replace function public.plataforma_cliente_separar(ficha_ uuid)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare f public.salao_clientes%rowtype; casa text;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  select * into f from public.salao_clientes where id = ficha_ for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'Ficha não encontrada. Pode ter sido apagada.'); end if;
  if f.client_id is null then return jsonb_build_object('ok', false, 'motivo', 'Esta ficha não está ligada a nenhuma conta.'); end if;
  select name into casa from public.salons where id = f.salon_id;
  update public.salao_clientes set client_id = null, atualizado_em = now() where id = f.id;
  perform public.plataforma_cliente_anotar('separou', 'conta', f.client_id, (select full_name from public.profiles where id = f.client_id),
    jsonb_build_object('ficha', f.id, 'ficha_nome', btrim(f.nome || ' ' || coalesce(f.sobrenome, '')), 'salao', casa));
  return jsonb_build_object('ok', true, 'ficha', f.id, 'salao', casa);
end;
$$;
revoke execute on function public.plataforma_cliente_separar(uuid) from public, anon;
grant execute on function public.plataforma_cliente_separar(uuid) to authenticated;

create or replace function public.plataforma_cliente_corrigir(tipo_ text, id_ uuid, nome_ text, telefone_ text)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  novo text := btrim(regexp_replace(coalesce(nome_, ''), '\s+', ' ', 'g'));
  fone text := nullif(btrim(coalesce(telefone_, '')), '');
  chave text := public.telefone_chave(fone);
  p public.profiles%rowtype; f public.salao_clientes%rowtype; dona text; antes jsonb; mudou_fone boolean;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if novo = '' then return jsonb_build_object('ok', false, 'motivo', 'O nome não pode ficar vazio.'); end if;
  if length(novo) > 120 then return jsonb_build_object('ok', false, 'motivo', 'O nome está comprido demais.'); end if;
  if fone is not null and chave is null then return jsonb_build_object('ok', false, 'motivo', 'Telefone inválido. Use DDD e número, como (11) 98888-1234.'); end if;
  if tipo_ = 'conta' then
    select * into p from public.profiles where id = id_ for update;
    if not found then return jsonb_build_object('ok', false, 'motivo', 'Conta não encontrada.'); end if;
    mudou_fone := chave is distinct from p.phone_chave;
    if mudou_fone and chave is not null then
      select q.full_name into dona from public.profiles q where q.phone_chave = chave and q.id <> p.id and not q.de_teste limit 1;
      if found and not p.de_teste then return jsonb_build_object('ok', false, 'motivo', format('Este telefone já é de outra conta (%s).', coalesce(dona, 'sem nome'))); end if;
    end if;
    antes := jsonb_build_object('nome', p.full_name, 'telefone', p.phone);
    update public.profiles set full_name = novo, phone = fone,
           phone_verificado_em = case when mudou_fone then null else phone_verificado_em end
     where id = p.id;
  elsif tipo_ = 'ficha' then
    select * into f from public.salao_clientes where id = id_ for update;
    if not found then return jsonb_build_object('ok', false, 'motivo', 'Ficha não encontrada. Pode ter sido apagada.'); end if;
    mudou_fone := chave is distinct from f.telefone_chave;
    if mudou_fone and chave is not null then
      select btrim(x.nome || ' ' || coalesce(x.sobrenome, '')) into dona from public.salao_clientes x where x.salon_id = f.salon_id and x.telefone_chave = chave and x.id <> f.id limit 1;
      if found then return jsonb_build_object('ok', false, 'motivo', format('Este telefone já está em outra ficha deste salão (%s).', dona)); end if;
    end if;
    antes := jsonb_build_object('nome', btrim(f.nome || ' ' || coalesce(f.sobrenome, '')), 'telefone', f.telefone);
    update public.salao_clientes set nome = split_part(novo, ' ', 1),
           sobrenome = nullif(btrim(substr(novo, length(split_part(novo, ' ', 1)) + 1)), ''),
           telefone = fone, atualizado_em = now()
     where id = f.id;
  else
    raise exception 'Tipo inválido: use conta ou ficha';
  end if;
  if antes ->> 'nome' is distinct from novo or mudou_fone then
    perform public.plataforma_cliente_anotar('corrigiu', tipo_, id_, novo,
      jsonb_build_object('antes', antes, 'depois', jsonb_build_object('nome', novo, 'telefone', fone)));
  end if;
  return jsonb_build_object('ok', true, 'telefone_mudou', mudou_fone);
end;
$$;
revoke execute on function public.plataforma_cliente_corrigir(text, uuid, text, text) from public, anon;
grant execute on function public.plataforma_cliente_corrigir(text, uuid, text, text) to authenticated;

create or replace function public.plataforma_cliente_avisos(
  tipo_ text, id_ uuid, lembretes boolean default null, emails boolean default null,
  ofertas boolean default null, whatsapp boolean default null)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare p public.profiles%rowtype; f public.salao_clientes%rowtype; mudou jsonb := '{}'::jsonb;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if tipo_ = 'conta' then
    select * into p from public.profiles where id = id_ for update;
    if not found then return jsonb_build_object('ok', false, 'motivo', 'Conta não encontrada.'); end if;
    if ofertas is true and not p.marketing_ok then
      return jsonb_build_object('ok', false, 'motivo', 'Aceitar ofertas é uma escolha dela, feita no app. Por aqui só dá para desligar.');
    end if;
    if lembretes is not null and lembretes <> p.accepts_reminders then mudou := mudou || jsonb_build_object('lembretes', lembretes); end if;
    if emails is not null and emails <> p.aceita_email then mudou := mudou || jsonb_build_object('emails', emails); end if;
    if ofertas is false and p.marketing_ok then mudou := mudou || jsonb_build_object('ofertas', false); end if;
    if mudou <> '{}'::jsonb then
      update public.profiles set accepts_reminders = coalesce(lembretes, accepts_reminders), aceita_email = coalesce(emails, aceita_email),
             marketing_ok = case when ofertas is false then false else marketing_ok end,
             marketing_em = case when ofertas is false and marketing_ok then now() else marketing_em end
       where id = p.id;
      perform public.plataforma_cliente_anotar('avisos', 'conta', p.id, p.full_name, mudou);
    end if;
  elsif tipo_ = 'ficha' then
    select * into f from public.salao_clientes where id = id_ for update;
    if not found then return jsonb_build_object('ok', false, 'motivo', 'Ficha não encontrada. Pode ter sido apagada.'); end if;
    if whatsapp is not null and whatsapp = f.sem_whatsapp then
      mudou := jsonb_build_object('whatsapp', whatsapp);
      update public.salao_clientes set sem_whatsapp = not whatsapp, atualizado_em = now() where id = f.id;
      perform public.plataforma_cliente_anotar('avisos', 'ficha', f.id, btrim(f.nome || ' ' || coalesce(f.sobrenome, '')), mudou);
    end if;
  else
    raise exception 'Tipo inválido: use conta ou ficha';
  end if;
  return jsonb_build_object('ok', true, 'mudou', mudou);
end;
$$;
revoke execute on function public.plataforma_cliente_avisos(text, uuid, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.plataforma_cliente_avisos(text, uuid, boolean, boolean, boolean, boolean) to authenticated;

-- tipo_ e id_ dizem de qual ficha a equipe reenviou: servem só para o registro
create or replace function public.plataforma_mensagem_reenviar(mensagem_ uuid, tipo_ text default null, id_ uuid default null)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare o public.message_outbox%rowtype; a public.appointments%rowtype; hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  select * into o from public.message_outbox where id = mensagem_ for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'Mensagem não encontrada.'); end if;
  if o.status <> 'falhou' then return jsonb_build_object('ok', false, 'motivo', 'Só dá para reenviar mensagem que falhou.'); end if;
  if o.kind = 'codigo_whatsapp' then return jsonb_build_object('ok', false, 'motivo', 'Código de entrada vence em minutos. Peça para ela pedir um novo no app.'); end if;
  if o.criado_em < now() - interval '7 days' then return jsonb_build_object('ok', false, 'motivo', 'A mensagem tem mais de 7 dias. Reenviar agora só confundiria.'); end if;
  if o.appointment_id is not null then
    select * into a from public.appointments where id = o.appointment_id;
    if not found or a.date < hoje or a.status not in ('pendente', 'confirmado', 'aguardando_pagamento') then
      return jsonb_build_object('ok', false, 'motivo', 'O horário desta mensagem já passou ou foi cancelado. Reenviar agora só confundiria.');
    end if;
  end if;
  update public.message_outbox set status = 'na_fila', tentativas = 0, erro = null, liberado_em = now() where id = o.id;
  perform public.plataforma_cliente_anotar('reenviou', tipo_, id_, null, jsonb_build_object('mensagem', o.id, 'tipo', o.kind, 'erro_anterior', o.erro));
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.plataforma_mensagem_reenviar(uuid, text, uuid) from public, anon;
grant execute on function public.plataforma_mensagem_reenviar(uuid, text, uuid) to authenticated;
