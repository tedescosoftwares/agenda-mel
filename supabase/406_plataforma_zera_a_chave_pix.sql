-- 406: Sinal por Pix (em teste): a Plataforma pode zerar a chave Pix de um salão.
--
-- Desde a 403 a chave do saque tem registro único: para mudar, o salão pede a troca e a Plataforma libera. Faltava o
-- caminho da própria Plataforma, para quando a chave foi cadastrada errada ou precisa sair já: zerar, com o motivo.
--   • só a Plataforma, e o motivo é obrigatório (a titular lê);
--   • com saque em aberto para aquela chave, não zera: primeiro resolve o saque (ele levaria o dinheiro à chave antiga);
--   • sai a chave e qualquer chave em conferência; o sinal do salão desliga até ele registrar outra e ligar de novo;
--   • o saldo não muda; fica no histórico das chaves; a titular é avisada.
insert into public.push_regras (kind, envia) values ('chave_pix_zerada', true) on conflict (kind) do nothing;

create or replace function public.plataforma_sinal_chave_zerar(salao uuid, motivo_ text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.sinal_contas%rowtype; dona uuid; texto text := btrim(coalesce(motivo_, ''));
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null or (k.chave is null and k.proposta_chave is null) then raise exception 'Este salão não tem chave Pix para zerar.'; end if;
  if length(texto) < 5 then raise exception 'Diga o motivo (ele aparece para o salão).'; end if;
  if exists (select 1 from public.sinal_saques q where q.salon_id = salao and q.status in ('solicitado', 'aguardando_aprovacao')) then
    raise exception 'Há um saque em aberto deste salão. Resolva o saque (pague ou recuse) antes de zerar a chave.';
  end if;
  insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, titular_nome, titular_doc, detalhe, por)
  values (salao, 'zerada', coalesce(k.chave_tipo, k.proposta_tipo), coalesce(k.chave, k.proposta_chave), coalesce(k.titular_nome, k.proposta_titular_nome),
          coalesce(k.titular_doc, k.proposta_titular_doc), left(texto, 300), auth.uid());
  update public.sinal_contas
     set chave_tipo = null, chave = null, titular_nome = null, titular_doc = null, chave_confere = false, chave_conferida_em = null, chave_conferida_por = null,
         chave_registrada_em = null, chave_registrada_por = null, troca_liberada = false,
         proposta_tipo = null, proposta_chave = null, proposta_titular_nome = null, proposta_titular_doc = null, proposta_situacao = null, proposta_em = null, proposta_declarada_em = null,
         ativo = false, atualizado_em = now()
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
end $$;
revoke execute on function public.plataforma_sinal_chave_zerar(uuid, text) from public, anon;
grant execute on function public.plataforma_sinal_chave_zerar(uuid, text) to authenticated;

-- o painel do salão conta que a chave foi retirada, com o motivo (o resto é o texto da 405, igual)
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
    proposta := jsonb_build_object('tipo', k.proposta_tipo, 'chave', k.proposta_chave, 'titular_nome', k.proposta_titular_nome, 'titular_doc', k.proposta_titular_doc,
      'situacao', k.proposta_situacao, 'em', k.proposta_em, 'declarada_em', k.proposta_declarada_em);
  end if;
  return jsonb_build_object(
    'liberado', true, 'ativo', k.ativo, 'no_ar', public.sinal_modelo_do_salao(salao) = 'mimo',
    'termo_versao', k.termo_versao, 'termo_aceito_em', k.termo_aceito_em,
    'eh_titular', s.owner_id is not null and s.owner_id = auth.uid(),
    'documento', doc, 'documento_tipo', case when length(coalesce(doc, '')) = 14 then 'CNPJ' when length(coalesce(doc, '')) = 11 then 'CPF' end,
    'chave', case when k.chave is null then null else jsonb_build_object('tipo', k.chave_tipo, 'chave', k.chave, 'titular_nome', k.titular_nome,
      'titular_doc', k.titular_doc, 'confere', k.chave_confere, 'conferida_em', k.chave_conferida_em, 'registrada_em', k.chave_registrada_em) end,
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

revoke execute on function public.sinal_painel(uuid) from public, anon;
grant execute on function public.sinal_painel(uuid) to authenticated;

do $$ begin raise notice '406: a Plataforma zera a chave Pix de um salão (plataforma_sinal_chave_zerar).'; end $$;
