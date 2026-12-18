-- 420 — O saque só é concluído depois de conferido no Asaas, e a dona é avisada em cada etapa
--
-- 1. "Pago" deixa de ser uma marcação manual. A Plataforma tinha o botão "Já paguei por fora", que concluía o saque
--    sem olhar o Asaas; o salão via "enviado" sem o Pix ter saído. Agora só conclui quem leu a transferência no Asaas
--    e viu que ela foi paga: a função sinal-pix (Conferir se já saiu) e o aviso de transferência do Asaas, os dois com
--    a chave de serviço. Saque sem transferência no Asaas não conclui.
-- 2. Avisos para a dona, no app e por push: saque pedido (com o prazo da análise), saque aprovado e sendo enviado,
--    saque concluído, saque que não saiu (o valor volta ao saldo) e saque não enviado (já existia).

CREATE OR REPLACE FUNCTION public.sinal_saque_resolver(saque uuid, novo_status text, transfer text DEFAULT NULL::text, erro_ text DEFAULT NULL::text, nota_ text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q public.sinal_saques%rowtype; dona uuid; nome text;
begin
  if not (public.eh_plataforma() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Só a Plataforma.'; end if;
  if novo_status not in ('aguardando_aprovacao', 'pago', 'falhou', 'recusado', 'solicitado') then raise exception 'Situação desconhecida.'; end if;
  select * into q from public.sinal_saques where id = saque for update;
  if q.id is null then raise exception 'Saque não encontrado.'; end if;
  if q.status in ('pago', 'recusado') then return jsonb_build_object('ok', true, 'repetido', true, 'status', q.status); end if;
  -- 420: "pago" só entra por quem leu a transferência no Asaas e viu que ela saiu (a função sinal-pix, em Conferir, e
  -- o aviso do Asaas). Ninguém conclui um saque na mão.
  if novo_status = 'pago' and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'O saque só é concluído depois de conferido no Asaas, com a transferência já paga. Use "Conferir se já saiu".';
  end if;
  if novo_status = 'pago' and coalesce(nullif(btrim(coalesce(transfer, '')), ''), q.transfer_id) is null then
    raise exception 'Este saque não tem transferência no Asaas: não há o que conferir.';
  end if;
  update public.sinal_saques
     set status = novo_status, transfer_id = coalesce(transfer, transfer_id),
         erro = case when novo_status in ('falhou', 'solicitado') then nullif(left(coalesce(erro_, ''), 300), '') else null end,
         nota = coalesce(nullif(left(coalesce(nota_, ''), 300), ''), nota),
         enviando_em = case when novo_status = 'solicitado' then null else enviando_em end,
         resolvido_em = case when novo_status in ('pago', 'falhou', 'recusado') then now() end,
         resolvido_por = case when novo_status in ('pago', 'recusado') then auth.uid() else resolvido_por end
   where id = saque;
  -- os avisos para a dona (no app e por push): aprovado e sendo enviado, concluído, não enviado, não saiu.
  -- Só quando a situação muda de verdade: conferir duas vezes não avisa duas vezes.
  if novo_status is distinct from q.status and novo_status in ('aguardando_aprovacao', 'pago', 'recusado', 'falhou') then
    select s.owner_id, s.name into dona, nome from public.salons s where s.id = q.salon_id;
    if dona is not null then
      perform public.notificar(dona,
        case novo_status when 'pago' then 'saque_pago' when 'recusado' then 'saque_recusado' when 'falhou' then 'saque_falhou' else 'saque_em_envio' end,
        case novo_status when 'pago' then 'Saque concluído' when 'recusado' then 'Seu saque não foi enviado' when 'falhou' then 'Seu saque não saiu' else 'Saque aprovado' end,
        case novo_status
          when 'pago' then format('%s foram enviados por Pix para a sua chave (saque de %s, tarifa de %s).', public.reais(q.liquido_cents), public.reais(q.valor_cents), public.reais(q.tarifa_cents))
          when 'recusado' then format('O saque de %s não foi enviado e o valor voltou para o seu saldo.%s', public.reais(q.valor_cents), coalesce(' Motivo: ' || nullif(btrim(coalesce(nota_, '')), ''), ''))
          when 'falhou' then format('O Pix do saque de %s não saiu e o valor voltou para o seu saldo. Você pode pedir de novo.', public.reais(q.valor_cents))
          else format('A MIMO aprovou o seu saque. O Pix de %s está sendo enviado para a sua chave.', public.reais(q.liquido_cents)) end,
        '/admin/sinal', jsonb_build_object('salon_id', q.salon_id, 'saque', q.id));
    end if;
  end if;
  return jsonb_build_object('ok', true, 'status', novo_status);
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
  novo uuid;
  quem record;
  nome text;
  dona uuid;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null then raise exception 'O Pix pelo app ainda não está liberado para este salão.'; end if;
  if not k.chave_confere or k.chave is null then raise exception 'Cadastre e confira a chave Pix primeiro.'; end if;
  select * into c from public.sinal_config where id = 1;
  saldo := public.sinal_saldo(salao);
  if saldo <= c.saque_tarifa_cents then raise exception 'O saldo precisa ser maior que a tarifa do saque (%).', public.reais(c.saque_tarifa_cents); end if;
  insert into public.sinal_saques (salon_id, valor_cents, tarifa_cents, liquido_cents, chave_tipo, chave, titular_nome, chave_banco, solicitado_por)
  values (salao, saldo, c.saque_tarifa_cents, saldo - c.saque_tarifa_cents, k.chave_tipo, k.chave, k.titular_nome, k.chave_banco, auth.uid())
  returning id into novo;
  -- a equipe da MIMO é avisada: o saque sai com a aprovação dela
  select s.name, s.owner_id into nome, dona from public.salons s where s.id = salao;
  for quem in select p.id from public.profiles p where p.role = 'plataforma' loop
    perform public.notificar(quem.id, 'saque_pedido', 'Saque pedido', format('%s pediu um saque de %s (vai %s para a chave Pix).', coalesce(nome, 'Um salão'), public.reais(saldo), public.reais(saldo - c.saque_tarifa_cents)),
      '/plataforma/sinal', jsonb_build_object('salon_id', salao));
  end loop;
  -- 420: a dona também fica sabendo (no app e por push) que um saque do salão foi pedido, e do prazo da análise
  if dona is not null then
    perform public.notificar(dona, 'saque_em_analise', 'Saque pedido',
      format('Recebemos o pedido de saque de %s. Ele passa por uma análise da MIMO e é aprovado em até 15 minutos; vão %s para a sua chave Pix.', public.reais(saldo), public.reais(saldo - c.saque_tarifa_cents)),
      '/admin/sinal', jsonb_build_object('salon_id', salao, 'saque', novo));
  end if;
  return public.sinal_painel(salao);
end $function$;

insert into public.push_regras (kind, envia) values ('saque_em_analise', true), ('saque_em_envio', true), ('saque_falhou', true)
on conflict (kind) do nothing;
