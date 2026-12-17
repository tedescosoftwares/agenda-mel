-- 416 — "Sinal por Pix" virou "Pix pelo app"
--
-- O recurso cobra tanto um sinal quanto o serviço inteiro, e o nome antigo só falava do sinal. As telas mudaram na
-- 5.105; aqui mudam os textos que saem do banco e citavam o nome antigo: o aviso à dona quando a Plataforma libera a
-- troca da chave ou retira a chave, e a mensagem de "ainda não está liberado". As funções são as mesmas, com o texto
-- trocado; nenhuma regra muda. (create or replace mantém as permissões de cada uma.)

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
      'A MIMO retirou a chave Pix do saque do seu salão: ' || left(texto, 200) || ' A cobrança pelo app fica desligada até você registrar outra chave e ligar de novo. O seu saldo não mudou.',
      '/admin/sinal', jsonb_build_object('salon_id', salao));
  end if;
  return public.plataforma_sinal();
end $function$;

CREATE OR REPLACE FUNCTION public.plataforma_sinal_troca_resolver(troca uuid, liberar boolean, nota_ text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t public.sinal_chave_trocas%rowtype; dona uuid; texto text := nullif(btrim(coalesce(nota_, '')), '');
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  select * into t from public.sinal_chave_trocas where id = troca for update;
  if t.id is null or t.status <> 'pedido' then raise exception 'Este pedido já foi resolvido.'; end if;
  if not coalesce(liberar, false) and texto is null then raise exception 'Diga o motivo da recusa (aparece para o salão).'; end if;
  update public.sinal_chave_trocas set status = case when coalesce(liberar, false) then 'liberado' else 'recusado' end, nota = left(texto, 300),
         resolvido_por = auth.uid(), resolvido_em = now() where id = troca;
  update public.sinal_contas set troca_liberada = coalesce(liberar, false), atualizado_em = now() where salon_id = t.salon_id;
  insert into public.sinal_chave_eventos (salon_id, evento, detalhe, por)
  values (t.salon_id, case when coalesce(liberar, false) then 'troca_liberada' else 'troca_recusada' end, left(texto, 300), auth.uid());
  select s.owner_id into dona from public.salons s where s.id = t.salon_id;
  if dona is not null then
    if coalesce(liberar, false) then
      perform public.notificar(dona, 'chave_troca_liberada', 'Troca da chave Pix liberada',
        'A MIMO liberou a troca. Abra o Pix pelo app e registre a chave nova. Até lá, os saques continuam indo para a chave atual.', '/admin/sinal', jsonb_build_object('salon_id', t.salon_id));
    else
      perform public.notificar(dona, 'chave_troca_recusada', 'Troca da chave Pix não liberada', 'A MIMO não liberou a troca: ' || left(texto, 200), '/admin/sinal', jsonb_build_object('salon_id', t.salon_id));
    end if;
  end if;
  return public.plataforma_sinal();
end $function$;

CREATE OR REPLACE FUNCTION public.sinal_ativar(salao uuid, ligar boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k public.sinal_contas%rowtype;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao;
  if k.salon_id is null or not k.liberado then raise exception 'O Pix pelo app ainda não está liberado para este salão.'; end if;
  if coalesce(ligar, false) then
    if k.termo_aceito_em is null then raise exception 'Aceite o termo primeiro.'; end if;
    if not k.chave_confere then raise exception 'Cadastre uma chave Pix no mesmo CPF ou CNPJ do cadastro primeiro.'; end if;
  end if;
  update public.sinal_contas set ativo = coalesce(ligar, false), atualizado_em = now() where salon_id = salao;
  return public.sinal_painel(salao);
end $function$;

CREATE OR REPLACE FUNCTION public.sinal_chave_preparar(salao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k public.sinal_contas%rowtype; hoje date := (now() at time zone 'America/Sao_Paulo')::date; doc text;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao;
  if k.salon_id is null or not k.liberado then raise exception 'O Pix pelo app ainda não está liberado para este salão.'; end if;
  if not public.sinal_eh_titular(salao) then return jsonb_build_object('ok', false, 'motivo', 'Só a titular da conta do salão cadastra a chave Pix do saque.'); end if;
  if k.termo_aceito_em is null then return jsonb_build_object('ok', false, 'motivo', 'Aceite o termo primeiro.'); end if;
  if k.chave is not null and not k.troca_liberada then return jsonb_build_object('ok', false, 'motivo', 'A chave Pix do saque já está registrada. Para trocar, peça a troca à MIMO nesta tela.'); end if;
  if k.proposta_situacao = 'analise' and k.proposta_declarada_em is not null then return jsonb_build_object('ok', false, 'motivo', 'Sua chave está em conferência pela MIMO. Espere a resposta ou cancele o pedido.'); end if;
  doc := public.sinal_documento_do_salao(salao);
  if doc is null then return jsonb_build_object('ok', false, 'motivo', 'O cadastro do salão está sem CPF ou CNPJ. Preencha em Dados do salão primeiro.'); end if;
  -- o limite de 5 consultas por dia protege a cota da MIMO no Asaas contra um salão que fica tentando; a equipe da
  -- MIMO (modo master) não é contada nem barrada
  if not public.eh_plataforma() then
    if k.consultas_dia = hoje and k.consultas >= 5 then
      return jsonb_build_object('ok', false, 'motivo', 'Você já fez 5 consultas de chave hoje, que é o limite por dia. Tente de novo amanhã ou fale com a MIMO.');
    end if;
    update public.sinal_contas set consultas_dia = hoje, consultas = case when consultas_dia = hoje then consultas + 1 else 1 end where salon_id = salao;
  end if;
  return jsonb_build_object('ok', true, 'documento', doc);
end $function$;

CREATE OR REPLACE FUNCTION public.sinal_chave_registrar(salao uuid, declaro boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k public.sinal_contas%rowtype; nome text;
begin
  if not public.sinal_eh_titular(salao) then raise exception 'Só a titular da conta do salão registra a chave Pix do saque.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null or not k.liberado then raise exception 'O Pix pelo app ainda não está liberado para este salão.'; end if;
  if k.proposta_chave is null then raise exception 'Confira a chave primeiro.'; end if;
  if k.chave is not null and not k.troca_liberada then raise exception 'A chave Pix do saque já está registrada. Para trocar, peça a troca à MIMO.'; end if;
  if not coalesce(declaro, false) then raise exception 'Marque a declaração de que a chave é sua.'; end if;
  if k.proposta_declarada_em is not null then raise exception 'Esta chave já foi enviada para conferência.'; end if;
  if k.proposta_em < now() - interval '30 minutes' then
    update public.sinal_contas set proposta_tipo = null, proposta_chave = null, proposta_titular_nome = null, proposta_titular_doc = null, proposta_situacao = null, proposta_em = null where salon_id = salao;
    return public.sinal_painel(salao) || jsonb_build_object('venceu', true);
  end if;
  if k.proposta_situacao = 'conferida' then
    perform public.sinal_chave_efetivar(salao, case when exists (select 1 from public.salons s where s.id = salao and s.owner_id = auth.uid()) then 'banco' else 'banco (pela equipe MIMO)' end);
  else
    update public.sinal_contas set proposta_declarada_em = now(), atualizado_em = now() where salon_id = salao;
    insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, detalhe, por)
    values (salao, 'em_analise', k.proposta_tipo, k.proposta_chave, 'o banco não informou o titular; enviada para a Plataforma', auth.uid());
    select s.name into nome from public.salons s where s.id = salao;
    perform public.sinal_avisar_plataforma('chave_em_analise', 'Chave Pix para conferir',
      coalesce(nome, 'Um salão') || ' informou a chave Pix do saque e o banco não mostrou o titular. Confira e confirme.', salao);
  end if;
  return public.sinal_painel(salao);
end $function$;

CREATE OR REPLACE FUNCTION public.sinal_chave_troca_pedir(salao uuid, motivo_ text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k public.sinal_contas%rowtype; nome text; texto text := btrim(coalesce(motivo_, ''));
begin
  if not public.sinal_eh_titular(salao) then raise exception 'Só a titular da conta do salão pede a troca da chave Pix.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null or not k.liberado then raise exception 'O Pix pelo app ainda não está liberado para este salão.'; end if;
  if k.chave is null then raise exception 'Ainda não há chave registrada.'; end if;
  if exists (select 1 from public.sinal_chave_trocas t where t.salon_id = salao and t.status in ('pedido', 'liberado')) then raise exception 'Já existe um pedido de troca em andamento.'; end if;
  if length(texto) < 10 then raise exception 'Conte o motivo da troca (pelo menos uma frase).'; end if;
  insert into public.sinal_chave_trocas (salon_id, motivo, pedido_por) values (salao, left(texto, 400), auth.uid());
  insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, detalhe, por) values (salao, 'troca_pedida', k.chave_tipo, k.chave, left(texto, 400), auth.uid());
  select s.name into nome from public.salons s where s.id = salao;
  perform public.sinal_avisar_plataforma('chave_troca_pedida', 'Pedido de troca de chave Pix', coalesce(nome, 'Um salão') || ' pediu para trocar a chave Pix do saque: ' || left(texto, 160), salao);
  return public.sinal_painel(salao);
end $function$;

CREATE OR REPLACE FUNCTION public.sinal_regras_salvar(salao uuid, regras jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  modo text := regras ->> 'pagamento_modo';
  jeito text := regras ->> 'sinal_modo';
  pct integer := (regras ->> 'sinal_pct')::integer;
  fixo integer := (regras ->> 'sinal_fixo_cents')::integer;
  pol text := regras ->> 'politica_cancelamento';
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  if not exists (select 1 from public.sinal_contas k where k.salon_id = salao and k.liberado) then raise exception 'O Pix pelo app ainda não está liberado para este salão.'; end if;
  if modo is not null and modo not in ('nao', 'opcional', 'obrigatorio') then raise exception 'Escolha como cobrar o sinal.'; end if;
  if jeito is not null and jeito not in ('pct', 'fixo') then raise exception 'Escolha porcentagem ou valor fixo.'; end if;
  if pct is not null and (pct < 1 or pct > 100) then raise exception 'A porcentagem do sinal vai de 1 a 100.'; end if;
  if fixo is not null and (fixo < 100 or fixo > 1000000) then raise exception 'O valor fixo do sinal vai de R$ 1,00 a R$ 10.000,00.'; end if;
  if jeito = 'fixo' and fixo is null and not exists (select 1 from public.salons s where s.id = salao and coalesce(s.sinal_fixo_cents, 0) >= 100) then
    raise exception 'Diga o valor fixo do sinal.';
  end if;
  if pol is not null and pol not in ('flexivel', 'moderada', 'rigorosa', 'sem_devolucao') then raise exception 'Escolha a política de devolução.'; end if;
  update public.salons s
     set pagamento_modo = coalesce(modo, s.pagamento_modo),
         sinal_modo = coalesce(jeito, s.sinal_modo),
         sinal_pct = coalesce(pct, s.sinal_pct)::smallint,
         sinal_fixo_cents = coalesce(fixo, s.sinal_fixo_cents),
         politica_cancelamento = coalesce(pol, s.politica_cancelamento)
   where s.id = salao;
  return public.sinal_painel(salao);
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
  if k.salon_id is null then raise exception 'O Pix pelo app ainda não está liberado para este salão.'; end if;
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
      '/plataforma/sinal', jsonb_build_object('salon_id', salao));
  end loop;
  return public.sinal_painel(salao);
end $function$;

CREATE OR REPLACE FUNCTION public.sinal_termo_aceitar(salao uuid, versao text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  if coalesce(btrim(versao), '') = '' then raise exception 'Qual versão do termo?'; end if;
  update public.sinal_contas set termo_versao = left(versao, 40), termo_aceito_em = now(), termo_aceito_por = auth.uid(), atualizado_em = now()
   where salon_id = salao and liberado;
  if not found then raise exception 'O Pix pelo app ainda não está liberado para este salão.'; end if;
  return public.sinal_painel(salao);
end $function$;
