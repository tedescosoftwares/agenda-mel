-- 403: Sinal por Pix (em teste): o valor do sinal livre, a política "não devolvo" e a chave Pix com registro
-- único e formal.
--
-- O que estava errado na 402:
--   • a dona não conseguia gravar o sinal em valor fixo: a tela escrevia direto na tabela de salões, e as colunas
--     sinal_modo e sinal_fixo_cents não têm permissão de escrita para quem está logada. Agora é uma função
--     (sinal_regras_salvar), que confere tudo e grava.
--   • a porcentagem só aceitava 30, 50 ou 100. Agora vai de 1 a 100.
--   • faltava a política "não devolvo o sinal".
--   • a chave Pix podia ser trocada a qualquer hora, com um toque. Agora:
--       1. a dona (só a titular da conta do salão) informa a chave e o banco diz quem é o titular;
--       2. se o titular tem o mesmo CPF/CNPJ do cadastro, ela lê os dados, declara que a chave é dela e registra;
--       3. registrou, travou. Para trocar, ela pede à MIMO, com o motivo; a Plataforma libera ou recusa;
--       4. tudo fica num histórico (quem, quando, qual chave).
--     Quando o banco não deixa consultar o titular, a chave vai para conferência da Plataforma, que confirma ou não.

-- ---------------------------------------------------------------------------
-- 1. O valor do sinal e a política
-- ---------------------------------------------------------------------------
alter table public.salons drop constraint if exists salons_sinal_pct_check;
alter table public.salons add constraint salons_sinal_pct_check check (sinal_pct between 1 and 100);
alter table public.salons drop constraint if exists salons_politica_cancelamento_check;
alter table public.salons add constraint salons_politica_cancelamento_check check (politica_cancelamento in ('flexivel', 'moderada', 'rigorosa', 'sem_devolucao'));
-- 'sem_devolucao' só é oferecida na tela do sinal recebido pela MIMO (onde quem devolve é o salão). No Pix antigo
-- (subconta, desligado) ela não aparece; se chegasse lá, horas_da_politica a trata como a moderada.

-- a dona grava como cobra o sinal. Só para o salão liberado, e só o que foi mandado.
create or replace function public.sinal_regras_salvar(salao uuid, regras jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  modo text := regras ->> 'pagamento_modo';
  jeito text := regras ->> 'sinal_modo';
  pct integer := (regras ->> 'sinal_pct')::integer;
  fixo integer := (regras ->> 'sinal_fixo_cents')::integer;
  pol text := regras ->> 'politica_cancelamento';
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  if not exists (select 1 from public.sinal_contas k where k.salon_id = salao and k.liberado) then raise exception 'O sinal por Pix ainda não está liberado para este salão.'; end if;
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
end $$;
revoke execute on function public.sinal_regras_salvar(uuid, jsonb) from public, anon;
grant execute on function public.sinal_regras_salvar(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. A chave Pix: proposta, registro, troca e histórico
-- ---------------------------------------------------------------------------
alter table public.sinal_contas add column if not exists proposta_tipo text;
alter table public.sinal_contas add column if not exists proposta_chave text;
alter table public.sinal_contas add column if not exists proposta_titular_nome text;
alter table public.sinal_contas add column if not exists proposta_titular_doc text;
alter table public.sinal_contas add column if not exists proposta_situacao text;
alter table public.sinal_contas add column if not exists proposta_em timestamptz;
alter table public.sinal_contas add column if not exists proposta_declarada_em timestamptz;
alter table public.sinal_contas add column if not exists chave_registrada_em timestamptz;
alter table public.sinal_contas add column if not exists chave_registrada_por uuid references public.profiles(id) on delete set null;
alter table public.sinal_contas add column if not exists troca_liberada boolean not null default false;
alter table public.sinal_contas drop constraint if exists sinal_contas_proposta_situacao_check;
alter table public.sinal_contas add constraint sinal_contas_proposta_situacao_check check (proposta_situacao is null or proposta_situacao in ('conferida', 'analise'));

create table if not exists public.sinal_chave_eventos (
  id bigint generated always as identity primary key,
  salon_id uuid not null references public.salons(id) on delete cascade,
  evento text not null,
  chave_tipo text,
  chave text,
  titular_nome text,
  titular_doc text,
  detalhe text,
  por uuid references public.profiles(id) on delete set null,
  em timestamptz not null default now()
);
create index if not exists sinal_chave_eventos_salao on public.sinal_chave_eventos (salon_id, em desc);
alter table public.sinal_chave_eventos enable row level security;
revoke all on public.sinal_chave_eventos from public, anon, authenticated;

create table if not exists public.sinal_chave_trocas (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  motivo text not null,
  status text not null default 'pedido' check (status in ('pedido', 'liberado', 'recusado', 'concluido')),
  nota text,
  pedido_por uuid references public.profiles(id) on delete set null,
  pedido_em timestamptz not null default now(),
  resolvido_por uuid references public.profiles(id) on delete set null,
  resolvido_em timestamptz
);
create unique index if not exists sinal_chave_trocas_uma_aberta on public.sinal_chave_trocas (salon_id) where status in ('pedido', 'liberado');
alter table public.sinal_chave_trocas enable row level security;
revoke all on public.sinal_chave_trocas from public, anon, authenticated;

-- o que já existia da 402: a chave conferida vale como registrada; a que não conferiu sai (ela cadastra de novo)
insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, titular_nome, titular_doc, detalhe)
select k.salon_id, 'retirada', k.chave_tipo, k.chave, k.titular_nome, k.titular_doc, 'não conferia com o cadastro (regra nova de registro)'
  from public.sinal_contas k where k.chave is not null and not k.chave_confere;
update public.sinal_contas set chave_tipo = null, chave = null, titular_nome = null, titular_doc = null, chave_conferida_em = null, chave_conferida_por = null
 where chave is not null and not chave_confere;
insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, titular_nome, titular_doc, detalhe, em)
select k.salon_id, 'registrada', k.chave_tipo, k.chave, k.titular_nome, k.titular_doc, 'cadastrada antes do registro formal', coalesce(k.chave_conferida_em, now())
  from public.sinal_contas k where k.chave is not null and k.chave_confere and k.chave_registrada_em is null;
update public.sinal_contas set chave_registrada_em = coalesce(chave_conferida_em, now()) where chave is not null and chave_confere and chave_registrada_em is null;

insert into public.push_regras (kind, envia) values ('chave_pix_registrada', true), ('chave_em_analise', true), ('chave_analise_recusada', true),
  ('chave_troca_pedida', true), ('chave_troca_liberada', true), ('chave_troca_recusada', true)
on conflict (kind) do nothing;

-- só a titular da conta do salão mexe na chave do saque
create or replace function public.sinal_eh_titular(salao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.salons s where s.id = salao and s.owner_id is not null and s.owner_id = auth.uid());
$$;
revoke execute on function public.sinal_eh_titular(uuid) from public, anon;
grant execute on function public.sinal_eh_titular(uuid) to authenticated;

-- a chave escrita sem mostrar tudo (para os avisos)
create or replace function public.sinal_chave_escondida(tipo text, chave_ text)
returns text language sql immutable as $$
  select case
    when chave_ is null then null
    when tipo = 'EMAIL' then left(chave_, 2) || '•••' || substring(chave_ from position('@' in chave_))
    when length(chave_) <= 6 then '•••'
    else left(chave_, 3) || '•••' || right(chave_, 2) end;
$$;

create or replace function public.sinal_avisar_plataforma(tipo text, titulo text, texto text, salao uuid)
returns void language plpgsql security definer set search_path = public as $$
declare quem record;
begin
  for quem in select p.id from public.profiles p where p.role = 'plataforma' loop
    perform public.notificar(quem.id, tipo, titulo, texto, '/plataforma/saloes', jsonb_build_object('salon_id', salao));
  end loop;
end $$;
revoke execute on function public.sinal_avisar_plataforma(text, text, text, uuid) from public, anon, authenticated;

-- antes de consultar o banco: é a titular? pode cadastrar agora? ainda há consulta hoje? (5 por dia por salão)
create or replace function public.sinal_chave_preparar(salao uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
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
  if k.consultas_dia = hoje and k.consultas >= 5 then return jsonb_build_object('ok', false, 'motivo', 'Você já conferiu 5 chaves hoje. Tente de novo amanhã.'); end if;
  update public.sinal_contas set consultas_dia = hoje, consultas = case when consultas_dia = hoje then consultas + 1 else 1 end where salon_id = salao;
  return jsonb_build_object('ok', true, 'documento', doc);
end $$;
revoke execute on function public.sinal_chave_preparar(uuid) from public, anon;
grant execute on function public.sinal_chave_preparar(uuid) to authenticated;

-- só a função sinal-pix (chave de serviço) grava o resultado da consulta ao banco:
--   'conferida'  o titular tem o mesmo CPF/CNPJ do cadastro: vira proposta, esperando a declaração da dona
--   'analise'    não deu para consultar o titular: vira proposta para a Plataforma conferir
--   'recusada'   o titular é outro: nada é guardado, só o histórico
drop function if exists public.sinal_chave_guardar(uuid, text, text, text, text, boolean, text);
create or replace function public.sinal_chave_propor(salao uuid, tipo text, chave_ text, titular_nome_ text, titular_doc_ text, situacao text, quem uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if tipo not in ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP') then raise exception 'Tipo de chave desconhecido.'; end if;
  if situacao not in ('conferida', 'analise', 'recusada') then raise exception 'Situação desconhecida.'; end if;
  if situacao = 'recusada' then
    insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, titular_nome, titular_doc, detalhe, por)
    values (salao, 'recusada', tipo, left(chave_, 120), left(titular_nome_, 120), left(titular_doc_, 30), 'o titular não tem o CPF/CNPJ do cadastro', quem);
    return;
  end if;
  update public.sinal_contas
     set proposta_tipo = tipo, proposta_chave = left(chave_, 120), proposta_titular_nome = nullif(left(titular_nome_, 120), ''),
         proposta_titular_doc = nullif(left(titular_doc_, 30), ''), proposta_situacao = situacao, proposta_em = now(), proposta_declarada_em = null, atualizado_em = now()
   where salon_id = salao;
end $$;
revoke execute on function public.sinal_chave_propor(uuid, text, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.sinal_chave_propor(uuid, text, text, text, text, text, uuid) to service_role;

-- a proposta vira a chave do saque (uso interno: quem chama já conferiu a permissão)
create or replace function public.sinal_chave_efetivar(salao uuid, por_ text)
returns void language plpgsql security definer set search_path = public as $$
declare k public.sinal_contas%rowtype; dona uuid;
begin
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.proposta_chave is null then raise exception 'Não há chave para registrar.'; end if;
  select s.owner_id into dona from public.salons s where s.id = salao;
  insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, titular_nome, titular_doc, detalhe, por)
  values (salao, 'registrada', k.proposta_tipo, k.proposta_chave, k.proposta_titular_nome, k.proposta_titular_doc,
          case when k.chave is not null then 'no lugar de ' || k.chave_tipo || ' ' || k.chave || '; ' else '' end || 'conferida por: ' || por_, auth.uid());
  update public.sinal_contas
     set chave_tipo = proposta_tipo, chave = proposta_chave, titular_nome = proposta_titular_nome, titular_doc = proposta_titular_doc,
         chave_confere = true, chave_conferida_em = now(), chave_conferida_por = left(por_, 40),
         chave_registrada_em = now(), chave_registrada_por = dona, troca_liberada = false,
         proposta_tipo = null, proposta_chave = null, proposta_titular_nome = null, proposta_titular_doc = null, proposta_situacao = null, proposta_em = null, proposta_declarada_em = null,
         atualizado_em = now()
   where salon_id = salao;
  update public.sinal_chave_trocas set status = 'concluido' where salon_id = salao and status = 'liberado';
  if dona is not null then
    perform public.notificar(dona, 'chave_pix_registrada', 'Chave Pix do saque registrada',
      'A chave ' || public.sinal_chave_escondida(k.proposta_tipo, k.proposta_chave) || ' foi registrada para receber os saques do salão. Não foi você? Fale com a MIMO agora.',
      '/admin/sinal', jsonb_build_object('salon_id', salao));
  end if;
end $$;
revoke execute on function public.sinal_chave_efetivar(uuid, text) from public, anon, authenticated;

-- a dona leu os dados do titular e declara que a chave é dela. Conferida pelo banco: registra na hora.
-- Sem consulta do banco: vai para a conferência da Plataforma.
create or replace function public.sinal_chave_registrar(salao uuid, declaro boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.sinal_contas%rowtype; nome text;
begin
  if not public.sinal_eh_titular(salao) then raise exception 'Só a titular da conta do salão registra a chave Pix do saque.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null or not k.liberado then raise exception 'O sinal por Pix ainda não está liberado para este salão.'; end if;
  if k.proposta_chave is null then raise exception 'Confira a chave primeiro.'; end if;
  if k.chave is not null and not k.troca_liberada then raise exception 'A chave Pix do saque já está registrada. Para trocar, peça a troca à MIMO.'; end if;
  if not coalesce(declaro, false) then raise exception 'Marque a declaração de que a chave é sua.'; end if;
  if k.proposta_declarada_em is not null then raise exception 'Esta chave já foi enviada para conferência.'; end if;
  if k.proposta_em < now() - interval '30 minutes' then
    update public.sinal_contas set proposta_tipo = null, proposta_chave = null, proposta_titular_nome = null, proposta_titular_doc = null, proposta_situacao = null, proposta_em = null where salon_id = salao;
    return public.sinal_painel(salao) || jsonb_build_object('venceu', true);
  end if;
  if k.proposta_situacao = 'conferida' then
    perform public.sinal_chave_efetivar(salao, 'banco');
  else
    update public.sinal_contas set proposta_declarada_em = now(), atualizado_em = now() where salon_id = salao;
    insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, detalhe, por)
    values (salao, 'em_analise', k.proposta_tipo, k.proposta_chave, 'o banco não informou o titular; enviada para a Plataforma', auth.uid());
    select s.name into nome from public.salons s where s.id = salao;
    perform public.sinal_avisar_plataforma('chave_em_analise', 'Chave Pix para conferir',
      coalesce(nome, 'Um salão') || ' informou a chave Pix do saque e o banco não mostrou o titular. Confira e confirme.', salao);
  end if;
  return public.sinal_painel(salao);
end $$;
revoke execute on function public.sinal_chave_registrar(uuid, boolean) from public, anon;
grant execute on function public.sinal_chave_registrar(uuid, boolean) to authenticated;

-- desistiu da chave que estava conferindo (ou do pedido de conferência): pode informar outra
create or replace function public.sinal_chave_desistir(salao uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.sinal_eh_titular(salao) then raise exception 'Só a titular da conta do salão mexe na chave Pix do saque.'; end if;
  update public.sinal_contas set proposta_tipo = null, proposta_chave = null, proposta_titular_nome = null, proposta_titular_doc = null, proposta_situacao = null,
         proposta_em = null, proposta_declarada_em = null, atualizado_em = now()
   where salon_id = salao and proposta_chave is not null;
  return public.sinal_painel(salao);
end $$;
revoke execute on function public.sinal_chave_desistir(uuid) from public, anon;
grant execute on function public.sinal_chave_desistir(uuid) to authenticated;

-- trocar a chave registrada: um pedido à MIMO, com o motivo. A chave atual continua valendo até a nova ser registrada.
create or replace function public.sinal_chave_troca_pedir(salao uuid, motivo_ text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.sinal_contas%rowtype; nome text; texto text := btrim(coalesce(motivo_, ''));
begin
  if not public.sinal_eh_titular(salao) then raise exception 'Só a titular da conta do salão pede a troca da chave Pix.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null or not k.liberado then raise exception 'O sinal por Pix ainda não está liberado para este salão.'; end if;
  if k.chave is null then raise exception 'Ainda não há chave registrada.'; end if;
  if exists (select 1 from public.sinal_chave_trocas t where t.salon_id = salao and t.status in ('pedido', 'liberado')) then raise exception 'Já existe um pedido de troca em andamento.'; end if;
  if length(texto) < 10 then raise exception 'Conte o motivo da troca (pelo menos uma frase).'; end if;
  insert into public.sinal_chave_trocas (salon_id, motivo, pedido_por) values (salao, left(texto, 400), auth.uid());
  insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, detalhe, por) values (salao, 'troca_pedida', k.chave_tipo, k.chave, left(texto, 400), auth.uid());
  select s.name into nome from public.salons s where s.id = salao;
  perform public.sinal_avisar_plataforma('chave_troca_pedida', 'Pedido de troca de chave Pix', coalesce(nome, 'Um salão') || ' pediu para trocar a chave Pix do saque: ' || left(texto, 160), salao);
  return public.sinal_painel(salao);
end $$;
revoke execute on function public.sinal_chave_troca_pedir(uuid, text) from public, anon;
grant execute on function public.sinal_chave_troca_pedir(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. O painel do salão, com o estado da chave
-- ---------------------------------------------------------------------------
create or replace function public.sinal_painel(salao uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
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
    'troca_liberada', k.troca_liberada,
    'troca', case when t.id is null then null else jsonb_build_object('id', t.id, 'status', t.status, 'motivo', t.motivo, 'nota', t.nota, 'pedido_em', t.pedido_em, 'resolvido_em', t.resolvido_em) end,
    'taxa', jsonb_build_object('modo', c.taxa_modo, 'pct', c.taxa_pct, 'fixo_cents', c.taxa_fixo_cents),
    'saque_tarifa_cents', c.saque_tarifa_cents,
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
end $$;
revoke execute on function public.sinal_painel(uuid) from public, anon;
grant execute on function public.sinal_painel(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. A Plataforma: conferir a chave em análise, liberar ou recusar a troca, ver o histórico
-- ---------------------------------------------------------------------------
create or replace function public.plataforma_sinal()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then jsonb_build_object(
    'config', (select jsonb_build_object('taxa_modo', c.taxa_modo, 'taxa_pct', c.taxa_pct, 'taxa_fixo_cents', c.taxa_fixo_cents, 'saque_tarifa_cents', c.saque_tarifa_cents, 'atualizado_em', c.atualizado_em) from public.sinal_config c where c.id = 1),
    'saloes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'nome', s.name, 'liberado', coalesce(k.liberado, false), 'ativo', coalesce(k.ativo, false),
        'termo_aceito_em', k.termo_aceito_em, 'chave_tipo', k.chave_tipo, 'chave', k.chave, 'chave_confere', coalesce(k.chave_confere, false), 'titular_nome', k.titular_nome,
        'chave_registrada_em', k.chave_registrada_em, 'troca_liberada', coalesce(k.troca_liberada, false),
        'documento', case when k.liberado then public.sinal_documento_do_salao(s.id) end,
        'analise', case when k.proposta_situacao = 'analise' and k.proposta_declarada_em is not null then
          jsonb_build_object('tipo', k.proposta_tipo, 'chave', k.proposta_chave, 'declarada_em', k.proposta_declarada_em) end,
        'no_ar', public.sinal_modelo_do_salao(s.id) = 'mimo' and s.pagamento_modo <> 'nao', 'saldo_cents', public.sinal_saldo(s.id)) order by coalesce(k.liberado, false) desc, s.name)
      from public.salons s left join public.sinal_contas k on k.salon_id = s.id where s.active and s.tipo <> 'autonoma' or k.liberado), '[]'::jsonb),
    'saques', coalesce((select jsonb_agg(to_jsonb(x) order by x.solicitado_em desc) from (
      select q.id, q.salon_id, s.name as salao, q.valor_cents, q.tarifa_cents, q.liquido_cents, q.chave_tipo, q.chave, q.titular_nome, q.status,
             q.transfer_id, q.erro, q.nota, q.solicitado_em, q.resolvido_em
        from public.sinal_saques q join public.salons s on s.id = q.salon_id
       order by (q.status in ('solicitado', 'aguardando_aprovacao')) desc, q.solicitado_em desc limit 60) x), '[]'::jsonb),
    'trocas', coalesce((select jsonb_agg(to_jsonb(x) order by x.pedido_em) from (
      select t.id, t.salon_id, s.name as salao, t.motivo, t.status, t.pedido_em, k.chave_tipo, k.chave, k.titular_nome, k.chave_registrada_em,
             coalesce(nullif(btrim(pf.full_name), ''), 'a titular') as pedido_por
        from public.sinal_chave_trocas t join public.salons s on s.id = t.salon_id
        left join public.sinal_contas k on k.salon_id = t.salon_id left join public.profiles pf on pf.id = t.pedido_por
       where t.status = 'pedido' order by t.pedido_em) x), '[]'::jsonb),
    'eventos', coalesce((select jsonb_agg(to_jsonb(x) order by x.em desc) from (
      select e.id, s.name as salao, e.evento, e.chave_tipo, e.chave, e.titular_nome, e.titular_doc, e.detalhe, e.em
        from public.sinal_chave_eventos e join public.salons s on s.id = e.salon_id order by e.em desc limit 40) x), '[]'::jsonb),
    'saldo_total_cents', coalesce((select sum(public.sinal_saldo(k.salon_id)) from public.sinal_contas k), 0)
  ) end;
$$;
revoke execute on function public.plataforma_sinal() from public, anon;
grant execute on function public.plataforma_sinal() to authenticated;

-- a chave que o banco não deixou consultar: a Plataforma conferiu por fora e confirma (vira a chave do saque) ou
-- recusa (a dona é avisada e informa outra)
create or replace function public.plataforma_sinal_chave_confirmar(salao uuid, confere boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.sinal_contas%rowtype; dona uuid;
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.proposta_chave is null or k.proposta_situacao <> 'analise' or k.proposta_declarada_em is null then raise exception 'Este salão não tem chave esperando conferência.'; end if;
  if coalesce(confere, false) then
    perform public.sinal_chave_efetivar(salao, 'plataforma');
  else
    insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, detalhe, por)
    values (salao, 'analise_recusada', k.proposta_tipo, k.proposta_chave, 'a Plataforma não confirmou o titular', auth.uid());
    update public.sinal_contas set proposta_tipo = null, proposta_chave = null, proposta_titular_nome = null, proposta_titular_doc = null, proposta_situacao = null,
           proposta_em = null, proposta_declarada_em = null, atualizado_em = now() where salon_id = salao;
    select s.owner_id into dona from public.salons s where s.id = salao;
    if dona is not null then
      perform public.notificar(dona, 'chave_analise_recusada', 'A chave Pix não foi aceita',
        'A MIMO não conseguiu confirmar que a chave informada é do mesmo CPF ou CNPJ do cadastro do salão. Informe outra chave.', '/admin/sinal', jsonb_build_object('salon_id', salao));
    end if;
  end if;
  return public.plataforma_sinal();
end $$;
revoke execute on function public.plataforma_sinal_chave_confirmar(uuid, boolean) from public, anon;
grant execute on function public.plataforma_sinal_chave_confirmar(uuid, boolean) to authenticated;

-- o pedido de troca: liberar (a dona registra a chave nova, uma vez) ou recusar, com o motivo
create or replace function public.plataforma_sinal_troca_resolver(troca uuid, liberar boolean, nota_ text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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
        'A MIMO liberou a troca. Abra o Sinal por Pix e registre a chave nova. Até lá, os saques continuam indo para a chave atual.', '/admin/sinal', jsonb_build_object('salon_id', t.salon_id));
    else
      perform public.notificar(dona, 'chave_troca_recusada', 'Troca da chave Pix não liberada', 'A MIMO não liberou a troca: ' || left(texto, 200), '/admin/sinal', jsonb_build_object('salon_id', t.salon_id));
    end if;
  end if;
  return public.plataforma_sinal();
end $$;
revoke execute on function public.plataforma_sinal_troca_resolver(uuid, boolean, text) from public, anon;
grant execute on function public.plataforma_sinal_troca_resolver(uuid, boolean, text) to authenticated;
