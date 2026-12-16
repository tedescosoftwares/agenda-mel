-- 408: Sinal por Pix (em teste): a consulta da chave não trava a equipe da MIMO, e zerar a chave devolve as consultas.
--
-- Cada salão pode consultar o titular de 5 chaves por dia (cada consulta gasta da cota da MIMO no Asaas). Testando
-- pelo modo master, o limite acabava e o botão "Consultar o titular" passava a responder só com um erro. Agora:
--   • a equipe da MIMO (modo master) não é contada nem barrada;
--   • quando a Plataforma zera a chave de um salão, as consultas do dia dele voltam a zero (ele vai precisar delas
--     para registrar a chave nova).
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
  if k.salon_id is null or not k.liberado then raise exception 'O sinal por Pix ainda não está liberado para este salão.'; end if;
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

revoke execute on function public.sinal_chave_preparar(uuid) from public, anon;
grant execute on function public.sinal_chave_preparar(uuid) to authenticated;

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
  insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, titular_nome, titular_doc, detalhe, por)
  values (salao, 'zerada', coalesce(k.chave_tipo, k.proposta_tipo), coalesce(k.chave, k.proposta_chave), coalesce(k.titular_nome, k.proposta_titular_nome),
          coalesce(k.titular_doc, k.proposta_titular_doc), left(texto, 300), auth.uid());
  update public.sinal_contas
     set chave_tipo = null, chave = null, titular_nome = null, titular_doc = null, chave_confere = false, chave_conferida_em = null, chave_conferida_por = null,
         chave_registrada_em = null, chave_registrada_por = null, troca_liberada = false,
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

revoke execute on function public.plataforma_sinal_chave_zerar(uuid, text) from public, anon;
grant execute on function public.plataforma_sinal_chave_zerar(uuid, text) to authenticated;

do $$ begin raise notice '408: a consulta de chave não barra a equipe da MIMO; zerar a chave devolve as consultas do dia.'; end $$;
