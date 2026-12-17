-- Ensaio da 414: a Clara lê o que a equipe escreveu, e o link novo pela equipe. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_clara_le_a_equipe_e_link_novo.sql
begin;
set local session_replication_role = replica;
do $$
declare cv uuid := gen_random_uuid(); ld bigint; vez uuid := gen_random_uuid(); t0 timestamptz := now() - interval '20 minutes';
  tel text := '5511900004321'; m jsonb; r jsonb; h1 text; h2 text; ctx jsonb;
begin
  insert into public.guia_onboarding_leads (telefone, chave, origem, estado, dados, mensagens, teste)
  values (tel, public.guia_whats_chave(tel), 'dona', 'coletando', jsonb_build_object('implantacao_v1', true, 'passo', 'documento', 'responsavel_nome', 'Marina Souza Lima'),
    jsonb_build_array(
      jsonb_build_object('q', 'mel', 't', 'Oi! Sou a Clara, da implantação da MIMO. Qual é o CNPJ do negócio?', 'em', t0),
      jsonb_build_object('q', 'cliente', 't', 'nao tenho cnpj', 'em', t0 + interval '60 seconds'),
      jsonb_build_object('q', 'mel', 't', E'Sem problema, podemos cadastrar pelo CPF.\n\nQual é o seu CPF?', 'em', t0 + interval '60 seconds')), true)
  returning id into ld;
  insert into public.abordagem_conversas (id, instancia, telefone, lugar_id, implantacao_estado, implantacao_lead, implantacao_lease, implantacao_desde)
  values (cv, 'ensaio-414', tel, gen_random_uuid(), 'ativa', ld, vez, now());
  insert into public.abordagem_mensagens (conversa_id, msg_id, direcao, texto, em) values
    (cv, 'a0', 'equipe', 'Oi, tudo bem? Sou da MIMO, posso te apresentar a agenda?', t0 - interval '1 hour'),   -- antes da implantação: fica de fora
    (cv, 'a1', 'equipe', 'Oi! Sou a Clara, da implantação da MIMO. Qual é o CNPJ do negócio?', t0 + interval '3 seconds'),
    (cv, 'a2', 'cliente', 'nao tenho cnpj', t0 + interval '50 seconds'),
    (cv, 'a3', 'equipe', 'Sem problema, podemos cadastrar pelo CPF.', t0 + interval '65 seconds'),
    (cv, 'a4', 'equipe', 'Qual é o seu CPF?', t0 + interval '67 seconds'),
    (cv, 'a5', 'equipe', 'Se quiser, temos este tutorial para acompanhar essa etapa: Boas-vindas à MIMO', t0 + interval '70 seconds'),
    (cv, 'a6', 'cliente', 'pra que serve o cpf? tenho medo de golpe', t0 + interval '2 minutes'),             -- chegou na pausa
    (cv, 'a7', 'equipe', 'É só para identificar a responsável pelo salão. Pode ficar tranquila, aqui é a equipe da MIMO.', t0 + interval '3 minutes'),
    (cv, 'a8', 'cliente', 'nao tenho cnpj', t0 + interval '4 minutes');                                          -- mesmo texto de antes, mas fora da janela: a Clara não viu

  -- A: a memória entregue à Clara traz, em ordem, o que ela atendeu e o que ela não viu
  m := public.implantacao_mensagens_com_equipe(cv, ld);
  if jsonb_array_length(m) <> 6 then raise exception 'A: esperava 6 mensagens, vieram %: %', jsonb_array_length(m), m; end if;
  if (select string_agg(x->>'q', ',' order by o) from jsonb_array_elements(m) with ordinality e(x, o)) <> 'mel,cliente,mel,cliente,equipe,cliente' then
    raise exception 'A: ordem ou autoria erradas: %', (select string_agg(x->>'q', ',' order by o) from jsonb_array_elements(m) with ordinality e(x, o)); end if;
  if m->3->>'t' not like 'pra que serve o cpf%' or m->4->>'t' not like 'É só para identificar%' or m->5->>'t' <> 'nao tenho cnpj' then raise exception 'A: textos de fora errados: %', m; end if;
  if m::text like '%posso te apresentar a agenda%' then raise exception 'A: entrou mensagem de antes da implantação'; end if;
  if m::text like '%temos este tutorial%' then raise exception 'A: o aviso do tutorial entrou como fala da equipe'; end if;

  -- B: implantacao_contexto entrega essa memória; a ficha gravada não muda
  ctx := public.implantacao_contexto(cv, vez);
  if jsonb_array_length(ctx->'conversa'->'mensagens') <> 6 or ctx->'conversa'->'mensagens'->4->>'q' <> 'equipe' then raise exception 'B: o contexto não trouxe a equipe: %', ctx->'conversa'->'mensagens'; end if;
  if ctx->'conversa'->>'estado' <> 'coletando' or ctx->'conversa'->'dados'->>'passo' <> 'documento' then raise exception 'B: o contexto perdeu a ficha'; end if;
  if (select jsonb_array_length(mensagens) from public.guia_onboarding_leads where id = ld) <> 3 then raise exception 'B: a leitura gravou na ficha'; end if;
  if public.implantacao_contexto(cv, gen_random_uuid()) is not null then raise exception 'B: contexto entregue para outra vez'; end if;

  -- C: o link novo pela equipe
  r := public.implantacao_link_novo(cv);
  if r->>'motivo' <> 'ocupada' then raise exception 'C: com a Clara respondendo, esperava ocupada: %', r; end if;
  update public.abordagem_conversas set implantacao_lease = null, implantacao_estado = 'pausada' where id = cv;
  r := public.implantacao_link_novo(cv);
  if r->>'motivo' <> 'sem_link' then raise exception 'C: antes do primeiro link, esperava sem_link: %', r; end if;
  update public.guia_onboarding_leads set estado = 'enviado', dados = dados || '{"pediu_cancelar": true}' where id = ld;
  r := public.implantacao_link_novo(cv);
  if (r->>'ok')::boolean is not true or length(r->>'token') < 20 or r->>'telefone' <> tel or r->>'instancia' <> 'ensaio-414' or r->>'responsavel' <> 'Marina Souza Lima' then raise exception 'C: link novo: %', r; end if;
  select token_hash into h1 from public.guia_onboarding_leads where id = ld;
  if h1 is distinct from public.implantacao_token_hash(r->>'token') then raise exception 'C: o link devolvido não é o que vale'; end if;
  if (select (dados->>'reenvios')::int from public.guia_onboarding_leads where id = ld) <> 1 or (select (dados->>'pediu_cancelar')::boolean from public.guia_onboarding_leads where id = ld) then raise exception 'C: reenvio ou cancelamento não anotados'; end if;
  r := public.implantacao_link_novo(cv);
  select token_hash into h2 from public.guia_onboarding_leads where id = ld;
  if h2 = h1 or (select (dados->>'reenvios')::int from public.guia_onboarding_leads where id = ld) <> 2 then raise exception 'C: o segundo link não trocou o primeiro'; end if;
  update public.guia_onboarding_leads set estado = 'concluido' where id = ld;
  r := public.implantacao_link_novo(cv);
  if r->>'motivo' <> 'ja_criou' then raise exception 'C: com a conta criada, esperava ja_criou: %', r; end if;
  update public.abordagem_conversas set implantacao_estado = 'comercial' where id = cv;
  r := public.implantacao_link_novo(cv);
  if r->>'motivo' <> 'sem_implantacao' then raise exception 'C: fora da implantação, esperava sem_implantacao: %', r; end if;

  -- D: só o servidor chama
  if has_function_privilege('authenticated', 'public.implantacao_link_novo(uuid)', 'execute') or has_function_privilege('anon', 'public.implantacao_link_novo(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.implantacao_mensagens_com_equipe(uuid, bigint)', 'execute') then raise exception 'D: função aberta para o navegador'; end if;
  raise notice 'ensaio da 414: tudo certo';
end $$;
rollback;
