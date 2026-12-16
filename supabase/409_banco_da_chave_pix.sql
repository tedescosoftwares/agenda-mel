-- 409: Sinal por Pix (em teste): o banco da chave Pix aparece na conferência e fica guardado.
--
-- A consulta do titular no Asaas (GET /pix/addressKeys/external) devolve também a instituição da chave
-- (financialInstitution / ispbName). Até aqui só o nome e o documento eram guardados. Agora a dona lê, antes de
-- registrar, "Banco: tal", e o banco acompanha a chave: no cadastro, no histórico e no saque que a Plataforma envia.
alter table public.sinal_contas add column if not exists proposta_banco text;
alter table public.sinal_contas add column if not exists chave_banco text;
alter table public.sinal_chave_eventos add column if not exists banco text;
alter table public.sinal_saques add column if not exists chave_banco text;

-- a função sinal-pix passa o banco (oitavo argumento). A de sete argumentos continua, para a função publicada antes
-- desta migração não quebrar: ela só repassa, sem banco.
CREATE OR REPLACE FUNCTION public.sinal_chave_propor(salao uuid, tipo text, chave_ text, titular_nome_ text, titular_doc_ text, situacao text, quem uuid, banco_ text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tipo not in ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP') then raise exception 'Tipo de chave desconhecido.'; end if;
  if situacao not in ('conferida', 'analise', 'recusada') then raise exception 'Situação desconhecida.'; end if;
  if situacao = 'recusada' then
    insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, titular_nome, titular_doc, banco, detalhe, por)
    values (salao, 'recusada', tipo, left(chave_, 120), left(titular_nome_, 120), left(titular_doc_, 30), nullif(left(btrim(coalesce(banco_, '')), 120), ''), 'o titular não tem o CPF/CNPJ do cadastro', quem);
    return;
  end if;
  update public.sinal_contas
     set proposta_tipo = tipo, proposta_chave = left(chave_, 120), proposta_titular_nome = nullif(left(titular_nome_, 120), ''),
         proposta_titular_doc = nullif(left(titular_doc_, 30), ''), proposta_banco = nullif(left(btrim(coalesce(banco_, '')), 120), ''), proposta_situacao = situacao, proposta_em = now(), proposta_declarada_em = null, atualizado_em = now()
   where salon_id = salao;
end $function$;

revoke execute on function public.sinal_chave_propor(uuid, text, text, text, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.sinal_chave_propor(uuid, text, text, text, text, text, uuid, text) to service_role;

create or replace function public.sinal_chave_propor(salao uuid, tipo text, chave_ text, titular_nome_ text, titular_doc_ text, situacao text, quem uuid)
returns void language sql security definer set search_path = public as $$
  select public.sinal_chave_propor(salao, tipo, chave_, titular_nome_, titular_doc_, situacao, quem, null::text);
$$;
revoke execute on function public.sinal_chave_propor(uuid, text, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.sinal_chave_propor(uuid, text, text, text, text, text, uuid) to service_role;

-- as funções abaixo são as de antes (403 a 408), levando o banco junto (o resto é o texto de antes, igual)
CREATE OR REPLACE FUNCTION public.sinal_chave_efetivar(salao uuid, por_ text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k public.sinal_contas%rowtype; dona uuid;
begin
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.proposta_chave is null then raise exception 'Não há chave para registrar.'; end if;
  select s.owner_id into dona from public.salons s where s.id = salao;
  insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, titular_nome, titular_doc, banco, detalhe, por)
  values (salao, 'registrada', k.proposta_tipo, k.proposta_chave, k.proposta_titular_nome, k.proposta_titular_doc, k.proposta_banco,
          case when k.chave is not null then 'no lugar de ' || k.chave_tipo || ' ' || k.chave || '; ' else '' end || 'conferida por: ' || por_, auth.uid());
  update public.sinal_contas
     set chave_tipo = proposta_tipo, chave = proposta_chave, titular_nome = proposta_titular_nome, titular_doc = proposta_titular_doc, chave_banco = proposta_banco, proposta_banco = null,
         chave_confere = true, chave_conferida_em = now(), chave_conferida_por = left(por_, 40),
         chave_registrada_em = now(), chave_registrada_por = dona, troca_liberada = false,
         proposta_tipo = null, proposta_chave = null, proposta_titular_nome = null, proposta_titular_doc = null, proposta_situacao = null, proposta_em = null, proposta_declarada_em = null,
         atualizado_em = now()
   where salon_id = salao;
  update public.sinal_chave_trocas set status = 'concluido' where salon_id = salao and status = 'liberado';
  if dona is not null then
    perform public.notificar(dona, 'chave_pix_registrada', 'Chave Pix do saque registrada',
      'A chave ' || public.sinal_chave_escondida(k.proposta_tipo, k.proposta_chave) || coalesce(' (' || k.proposta_banco || ')', '') || ' foi registrada para receber os saques do salão. Não foi você? Fale com a MIMO agora.',
      '/admin/sinal', jsonb_build_object('salon_id', salao));
  end if;
end $function$;

revoke execute on function public.sinal_chave_efetivar(uuid, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sinal_painel(salao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k public.sinal_contas%rowtype;
  s public.salons%rowtype;
  c public.sinal_config%rowtype;
  t public.sinal_chave_trocas%rowtype;
  saldo integer;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  doc text;
  motivo text;
  proposta jsonb;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao;
  if k.salon_id is null or not k.liberado then return jsonb_build_object('liberado', false); end if;
  select * into s from public.salons where id = salao;
  select * into c from public.sinal_config where id = 1;
  -- o último pedido de troca: aparece enquanto está aberto, ou por 7 dias se foi recusado (para ela ler o motivo)
  select * into t from public.sinal_chave_trocas x where x.salon_id = salao order by (x.status in ('pedido', 'liberado')) desc, x.pedido_em desc limit 1;
  if t.id is not null and not (t.status in ('pedido', 'liberado') or (t.status = 'recusado' and t.resolvido_em > now() - interval '7 days')) then t := null; end if;
  saldo := public.sinal_saldo(salao);
  doc := public.sinal_documento_do_salao(salao);
  motivo := case
    when not k.chave_confere then 'Registre a chave Pix do saque primeiro.'
    when exists (select 1 from public.sinal_saques q where q.salon_id = salao and q.dia = hoje and q.status not in ('falhou', 'recusado')) then 'Você já pediu um saque hoje. É um por dia.'
    when saldo <= c.saque_tarifa_cents then 'O saldo precisa ser maior que a tarifa do saque.'
  end;
  -- a proposta que ela ainda não declarou vale 30 minutos (os dados do titular têm de estar frescos)
  if k.proposta_chave is not null and (k.proposta_declarada_em is not null or k.proposta_em > now() - interval '30 minutes') then
    proposta := jsonb_build_object('tipo', k.proposta_tipo, 'chave', k.proposta_chave, 'titular_nome', k.proposta_titular_nome, 'titular_doc', k.proposta_titular_doc, 'banco', k.proposta_banco,
      'situacao', k.proposta_situacao, 'em', k.proposta_em, 'declarada_em', k.proposta_declarada_em);
  end if;
  return jsonb_build_object(
    'liberado', true, 'ativo', k.ativo, 'no_ar', public.sinal_modelo_do_salao(salao) = 'mimo',
    'termo_versao', k.termo_versao, 'termo_aceito_em', k.termo_aceito_em,
    -- quem pode registrar a chave: a titular, ou a equipe da MIMO pelo modo master (407)
    'eh_titular', public.sinal_eh_titular(salao),
    'pela_plataforma', public.eh_plataforma() and not (s.owner_id is not null and s.owner_id = auth.uid()),
    'documento', doc, 'documento_tipo', case when length(coalesce(doc, '')) = 14 then 'CNPJ' when length(coalesce(doc, '')) = 11 then 'CPF' end,
    'chave', case when k.chave is null then null else jsonb_build_object('tipo', k.chave_tipo, 'chave', k.chave, 'titular_nome', k.titular_nome,
      'titular_doc', k.titular_doc, 'banco', k.chave_banco, 'confere', k.chave_confere, 'conferida_em', k.chave_conferida_em, 'registrada_em', k.chave_registrada_em) end,
    'proposta', proposta,
    -- a Plataforma retirou a chave: a titular lê o motivo enquanto não registra outra
    'chave_zerada', case when k.chave is null and k.proposta_chave is null then (select jsonb_build_object('em', e.em, 'motivo', e.detalhe)
        from public.sinal_chave_eventos e where e.salon_id = salao and e.evento = 'zerada' and e.em > now() - interval '30 days' order by e.em desc limit 1) end,
    'troca_liberada', k.troca_liberada,
    'troca', case when t.id is null then null else jsonb_build_object('id', t.id, 'status', t.status, 'motivo', t.motivo, 'nota', t.nota, 'pedido_em', t.pedido_em, 'resolvido_em', t.resolvido_em) end,
    'taxa', jsonb_build_object('modo', c.taxa_modo, 'pct', c.taxa_pct, 'fixo_cents', c.taxa_fixo_cents),
    'saque_tarifa_cents', c.saque_tarifa_cents,
    'pix_tarifa_cents', c.pix_tarifa_cents,
    'saldo_cents', saldo, 'pode_sacar', motivo is null, 'motivo_saque', motivo,
    'sinal', jsonb_build_object('pagamento_modo', s.pagamento_modo, 'sinal_modo', coalesce(s.sinal_modo, 'pct'), 'sinal_pct', s.sinal_pct,
      'sinal_fixo_cents', s.sinal_fixo_cents, 'politica', coalesce(s.politica_cancelamento, 'moderada')),
    'saques', coalesce((select jsonb_agg(to_jsonb(x) order by x.solicitado_em desc) from (
      select q.id, q.valor_cents, q.tarifa_cents, q.liquido_cents, q.status, q.solicitado_em, q.resolvido_em, q.nota,
             case when q.status = 'falhou' then q.erro end as erro
        from public.sinal_saques q where q.salon_id = salao order by q.solicitado_em desc limit 20) x), '[]'::jsonb),
    'extrato', coalesce((select jsonb_agg(to_jsonb(x) order by x.quando desc) from (
      select p.id, p.status, coalesce(p.pago_em, p.criado_em) as quando, p.valor_cents,
             greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents)) as tarifa_pix_cents,
             coalesce(p.mimo_cents, 0) as taxa_mimo_cents,
             coalesce(p.liquido_cents, p.valor_cents) - coalesce(p.mimo_cents, 0) as liquido_cents,
             p.devolucao_com_salao_em is not null as cancelado,
             coalesce(nullif(btrim(pf.full_name), ''), 'Cliente') as cliente, a.service_name as servico, a.date as dia, a.start_time as hora
        from public.pagamentos p
        left join public.appointments a on a.id = p.appointment_id
        left join public.profiles pf on pf.id = p.client_id
       where p.salon_id = salao and p.modelo = 'mimo' and p.status in ('pago', 'estorno_pendente', 'estornado')
       order by coalesce(p.pago_em, p.criado_em) desc limit 60) x), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.plataforma_sinal()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.eh_plataforma() then jsonb_build_object(
    'config', (select jsonb_build_object('taxa_modo', c.taxa_modo, 'taxa_pct', c.taxa_pct, 'taxa_fixo_cents', c.taxa_fixo_cents, 'saque_tarifa_cents', c.saque_tarifa_cents, 'pix_tarifa_cents', c.pix_tarifa_cents, 'atualizado_em', c.atualizado_em) from public.sinal_config c where c.id = 1),
    'saloes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'nome', s.name, 'liberado', coalesce(k.liberado, false), 'ativo', coalesce(k.ativo, false),
        'termo_aceito_em', k.termo_aceito_em, 'chave_tipo', k.chave_tipo, 'chave', k.chave, 'chave_confere', coalesce(k.chave_confere, false), 'titular_nome', k.titular_nome, 'chave_banco', k.chave_banco,
        'chave_registrada_em', k.chave_registrada_em, 'troca_liberada', coalesce(k.troca_liberada, false),
        'documento', case when k.liberado then public.sinal_documento_do_salao(s.id) end,
        'analise', case when k.proposta_situacao = 'analise' and k.proposta_declarada_em is not null then
          jsonb_build_object('tipo', k.proposta_tipo, 'chave', k.proposta_chave, 'banco', k.proposta_banco, 'declarada_em', k.proposta_declarada_em) end,
        'no_ar', public.sinal_modelo_do_salao(s.id) = 'mimo' and s.pagamento_modo <> 'nao', 'saldo_cents', public.sinal_saldo(s.id)) order by coalesce(k.liberado, false) desc, s.name)
      from public.salons s left join public.sinal_contas k on k.salon_id = s.id where s.active and s.tipo <> 'autonoma' or k.liberado), '[]'::jsonb),
    'saques', coalesce((select jsonb_agg(to_jsonb(x) order by x.solicitado_em desc) from (
      select q.id, q.salon_id, s.name as salao, q.valor_cents, q.tarifa_cents, q.liquido_cents, q.chave_tipo, q.chave, q.titular_nome, q.chave_banco, q.status,
             q.transfer_id, q.erro, q.nota, q.solicitado_em, q.resolvido_em
        from public.sinal_saques q join public.salons s on s.id = q.salon_id
       order by (q.status in ('solicitado', 'aguardando_aprovacao')) desc, q.solicitado_em desc limit 60) x), '[]'::jsonb),
    'trocas', coalesce((select jsonb_agg(to_jsonb(x) order by x.pedido_em) from (
      select t.id, t.salon_id, s.name as salao, t.motivo, t.status, t.pedido_em, k.chave_tipo, k.chave, k.titular_nome, k.chave_banco, k.chave_registrada_em,
             coalesce(nullif(btrim(pf.full_name), ''), 'a titular') as pedido_por
        from public.sinal_chave_trocas t join public.salons s on s.id = t.salon_id
        left join public.sinal_contas k on k.salon_id = t.salon_id left join public.profiles pf on pf.id = t.pedido_por
       where t.status = 'pedido' order by t.pedido_em) x), '[]'::jsonb),
    'eventos', coalesce((select jsonb_agg(to_jsonb(x) order by x.em desc) from (
      select e.id, s.name as salao, e.evento, e.chave_tipo, e.chave, e.titular_nome, e.titular_doc, e.banco, e.detalhe, e.em
        from public.sinal_chave_eventos e join public.salons s on s.id = e.salon_id order by e.em desc limit 40) x), '[]'::jsonb),
    'saldo_total_cents', coalesce((select sum(public.sinal_saldo(k.salon_id)) from public.sinal_contas k), 0)
  ) end;
$function$;

CREATE OR REPLACE FUNCTION public.plataforma_sinal_chave_zerar(salao uuid, motivo_ text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k public.sinal_contas%rowtype; dona uuid; texto text := btrim(coalesce(motivo_, ''));
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null or (k.chave is null and k.proposta_chave is null) then raise exception 'Este salão não tem chave Pix para zerar.'; end if;
  if length(texto) < 5 then raise exception 'Diga o motivo (ele aparece para o salão).'; end if;
  if exists (select 1 from public.sinal_saques q where q.salon_id = salao and q.status in ('solicitado', 'aguardando_aprovacao')) then
    raise exception 'Há um saque em aberto deste salão. Resolva o saque (pague ou recuse) antes de zerar a chave.';
  end if;
  insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, titular_nome, titular_doc, banco, detalhe, por)
  values (salao, 'zerada', coalesce(k.chave_tipo, k.proposta_tipo), coalesce(k.chave, k.proposta_chave), coalesce(k.titular_nome, k.proposta_titular_nome),
          coalesce(k.titular_doc, k.proposta_titular_doc), coalesce(k.chave_banco, k.proposta_banco), left(texto, 300), auth.uid());
  update public.sinal_contas
     set chave_tipo = null, chave = null, titular_nome = null, titular_doc = null, chave_confere = false, chave_conferida_em = null, chave_conferida_por = null,
         chave_registrada_em = null, chave_registrada_por = null, troca_liberada = false, chave_banco = null, proposta_banco = null,
         proposta_tipo = null, proposta_chave = null, proposta_titular_nome = null, proposta_titular_doc = null, proposta_situacao = null, proposta_em = null, proposta_declarada_em = null,
         ativo = false, consultas = 0, atualizado_em = now()
   where salon_id = salao;
  update public.sinal_chave_trocas set status = 'concluido', nota = 'a chave foi zerada pela MIMO', resolvido_por = auth.uid(), resolvido_em = now()
   where salon_id = salao and status in ('pedido', 'liberado');
  select s.owner_id into dona from public.salons s where s.id = salao;
  if dona is not null then
    perform public.notificar(dona, 'chave_pix_zerada', 'A chave Pix do saque foi retirada',
      'A MIMO retirou a chave Pix do saque do seu salão: ' || left(texto, 200) || ' O sinal por Pix fica desligado até você registrar outra chave e ligar de novo. O seu saldo não mudou.',
      '/admin/sinal', jsonb_build_object('salon_id', salao));
  end if;
  return public.plataforma_sinal();
end $function$;

CREATE OR REPLACE FUNCTION public.sinal_saque_pedir(salao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k public.sinal_contas%rowtype;
  c public.sinal_config%rowtype;
  saldo integer;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  novo uuid;
  quem record;
  nome text;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null then raise exception 'O sinal por Pix ainda não está liberado para este salão.'; end if;
  if not k.chave_confere or k.chave is null then raise exception 'Cadastre e confira a chave Pix primeiro.'; end if;
  select * into c from public.sinal_config where id = 1;
  if exists (select 1 from public.sinal_saques q where q.salon_id = salao and q.dia = hoje and q.status not in ('falhou', 'recusado')) then
    raise exception 'Você já pediu um saque hoje. É um por dia.';
  end if;
  saldo := public.sinal_saldo(salao);
  if saldo <= c.saque_tarifa_cents then raise exception 'O saldo precisa ser maior que a tarifa do saque (%).', public.reais(c.saque_tarifa_cents); end if;
  insert into public.sinal_saques (salon_id, valor_cents, tarifa_cents, liquido_cents, chave_tipo, chave, titular_nome, chave_banco, solicitado_por)
  values (salao, saldo, c.saque_tarifa_cents, saldo - c.saque_tarifa_cents, k.chave_tipo, k.chave, k.titular_nome, k.chave_banco, auth.uid())
  returning id into novo;
  -- a equipe da MIMO é avisada: o saque sai com a aprovação dela
  select s.name into nome from public.salons s where s.id = salao;
  for quem in select p.id from public.profiles p where p.role = 'plataforma' loop
    perform public.notificar(quem.id, 'saque_pedido', 'Saque pedido', format('%s pediu um saque de %s (vai %s para a chave Pix).', coalesce(nome, 'Um salão'), public.reais(saldo), public.reais(saldo - c.saque_tarifa_cents)),
      '/plataforma/saloes', jsonb_build_object('salon_id', salao));
  end loop;
  return public.sinal_painel(salao);
end $function$;

revoke execute on function public.sinal_painel(uuid), public.plataforma_sinal(), public.plataforma_sinal_chave_zerar(uuid, text), public.sinal_saque_pedir(uuid) from public, anon;
grant execute on function public.sinal_painel(uuid), public.plataforma_sinal(), public.plataforma_sinal_chave_zerar(uuid, text), public.sinal_saque_pedir(uuid) to authenticated;

do $$ begin raise notice '409: o banco da chave Pix é guardado e mostrado (conferência, cadastro, histórico e saque).'; end $$;
