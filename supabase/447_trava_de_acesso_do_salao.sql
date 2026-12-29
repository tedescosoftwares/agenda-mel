-- 447: a trava de acesso do salão, ligada pela Plataforma.
--
-- Até aqui, salão que não paga passa 7 dias com o link sem receber agendamento e depois o painel some inteiro
-- ("Painel pausado"). Faltava o meio do caminho, e na mão da equipe da MIMO: travar um salão de modo que a dona e a
-- equipe dela ENTREM e VEJAM tudo, mas não alterem nada, com um aviso grande.
--
--   salons.travado_em / travado_recado / travado_por   a trava (quem ligou, quando, e o recado que aparece para o salão)
--   salao_travas                                       o histórico: quem travou e destravou, quando
--   plataforma_salao_travar / _destravar / plataforma_travas   a Plataforma
--
-- O que a trava faz:
--   1. acesso_do_salao devolve travado = true e a fase vira 'leitura': o link para de receber agendamento novo, pelo
--      que já existia (o gatilho zz_modo_leitura e as páginas públicas). Os horários marcados continuam valendo.
--   2. Um gatilho (barrar_salao_travado) recusa, no banco, qualquer alteração feita por quem é do salão (dona, admin,
--      recepção, profissional) nas tabelas de trabalho: agenda, serviços, equipe, horários, clientes, comandas, caixa,
--      promoções, regras. Não é só a tela: quem tentar por fora também é recusado.
--   3. Continua funcionando: entrar, ver tudo, pagar a mensalidade (assinaturas e cobranças ficam de fora), aceitar
--      termos, receber avisos. A cliente continua podendo cancelar o próprio horário. O que roda sozinho (lembretes,
--      webhooks, a própria Plataforma) não é barrado.
--
-- acesso_do_salao_cru passa a ser a fase de verdade (acesso_do_salao_real, o corpo de antes, sem mudança) com a trava
-- por cima. A fila de cobrança (fase_de_cobranca) continua lendo a fase de verdade.

alter table public.salons add column if not exists travado_em timestamptz;
alter table public.salons add column if not exists travado_recado text check (travado_recado is null or length(travado_recado) <= 400);
alter table public.salons add column if not exists travado_por uuid;

create table if not exists public.salao_travas (
  id bigint generated always as identity primary key,
  salon_id uuid not null references public.salons (id) on delete cascade,
  acao text not null check (acao in ('travou', 'destravou')),
  recado text,
  por uuid,
  em timestamptz not null default now()
);
create index if not exists salao_travas_salao on public.salao_travas (salon_id, em desc);
alter table public.salao_travas enable row level security;

-- a fase de verdade: o corpo que a acesso_do_salao_cru tinha, sem mudança
CREATE OR REPLACE FUNCTION public.acesso_do_salao_real(salao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  s public.salons%rowtype;
  a public.assinaturas%rowtype;
  r jsonb := public.regras_da_assinatura();
  agora timestamptz := now();
  fim timestamptz;
  tol timestamptz;
  fase text;
  extra jsonb;
  pend record;
begin
  select * into s from public.salons where id = salao;
  if not found then return null; end if;
  if s.tipo = 'autonoma' then return jsonb_build_object('fase', 'gratis', 'tipo', s.tipo, 'recorrente', false); end if;

  select * into a from public.assinaturas where salon_id = salao;
  if a.salon_id is null then
    return jsonb_build_object(
      'fase', 'configurando', 'tipo', s.tipo, 'recorrente', false,
      'ativacao_pendente', s.ativacao_pendente_em is not null,
      'teste_dias', r ->> 'teste_dias',
      'desconto_inicial_pct', r ->> 'desconto_inicial_pct',
      'mensalidade', public.mensalidade_do_salao(salao)
    );
  end if;

  select c.id, c.copia_cola, c.total_cents, c.vencimento, c.status, c.metodo, c.periodo_fim, c.tipo
    into pend
    from public.cobrancas_mimo c
   where c.salon_id = salao and c.status in ('a_criar', 'aguardando', 'falhou')
   order by c.criado_em desc limit 1;

  extra := jsonb_build_object(
    'metodo', a.metodo,
    'recorrente', false,
    'escolha_inicial', a.escolha_inicial,
    'oferta_inicial_usada', a.oferta_inicial_usada_em is not null,
    'mensalidade', public.mensalidade_do_salao(salao),
    'pendente', case when pend.id is null then null else jsonb_build_object(
      'id', pend.id, 'tipo', pend.tipo, 'copia_cola', pend.copia_cola,
      'total_cents', pend.total_cents, 'vencimento', pend.vencimento,
      'status', pend.status, 'metodo', pend.metodo, 'periodo_fim', pend.periodo_fim
    ) end
  );

  if a.situacao = 'ativa' and a.pago_ate is null then
    return jsonb_build_object('fase', 'ativa', 'tipo', s.tipo, 'situacao', a.situacao, 'sem_prazo', true) || extra;
  end if;

  -- em teste, mas a agenda ainda não está pronta: o relógio não começou
  if a.situacao = 'teste' and a.teste_ate is null then
    return jsonb_build_object(
      'fase', 'teste', 'tipo', s.tipo, 'situacao', a.situacao,
      'ate', null, 'tolerancia_ate', null,
      'dias', (r ->> 'teste_dias')::int, 'dias_tolerancia', (r ->> 'tolerancia_dias')::int,
      'teste', true, 'aguardando_configuracao', true, 'cobrar_em', null
    ) || extra;
  end if;

  fim := case when a.situacao = 'teste' then a.teste_ate else a.pago_ate end;
  tol := fim + make_interval(days => (r ->> 'tolerancia_dias')::int);
  fase := case
    when agora < fim then case when a.situacao = 'teste' then 'teste' else 'ativa' end
    when agora < tol then 'leitura'
    else 'bloqueado'
  end;

  return jsonb_build_object(
    'fase', fase, 'tipo', s.tipo, 'situacao', a.situacao,
    'ate', fim, 'tolerancia_ate', tol,
    'dias', greatest(0, ceil(extract(epoch from (fim - agora)) / 86400.0))::int,
    'dias_tolerancia', greatest(0, ceil(extract(epoch from (tol - agora)) / 86400.0))::int,
    'teste', a.situacao = 'teste',
    'cobrar_em', null
  ) || extra;
end;
$function$;
revoke execute on function public.acesso_do_salao_real(uuid) from public, anon, authenticated;

-- a fase que o app enxerga: a de verdade, com a trava por cima
create or replace function public.acesso_do_salao_cru(salao uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb := public.acesso_do_salao_real(salao); s record;
begin
  if r is null then return null; end if;
  select travado_em, travado_recado into s from public.salons where id = salao;
  if s.travado_em is null then return r; end if;
  return r || jsonb_build_object('fase', 'leitura', 'fase_real', r ->> 'fase', 'travado', true, 'travado_em', s.travado_em, 'travado_recado', s.travado_recado);
end;
$$;
revoke execute on function public.acesso_do_salao_cru(uuid) from public, anon, authenticated;

create or replace function public.salao_travado(salao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select travado_em is not null from public.salons where id = salao), false);
$$;

-- quem chama é do salão? (dona, admin, recepção ou profissional com acesso)
create or replace function public.eh_equipe_do_salao(salao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    exists (select 1 from public.salons s where s.id = salao and s.owner_id = auth.uid())
    or exists (select 1 from public.salon_members m where m.salon_id = salao and m.user_id = auth.uid())
    or exists (select 1 from public.professionals p where p.salon_id = salao and p.user_id = auth.uid()));
$$;
revoke execute on function public.salao_travado(uuid) from public, anon;
revoke execute on function public.eh_equipe_do_salao(uuid) from public, anon;
grant execute on function public.salao_travado(uuid) to authenticated;
grant execute on function public.eh_equipe_do_salao(uuid) to authenticated;

-- o gatilho: o argumento diz por onde achar o salão da linha (salon_id, professional_id, appointment_id, service_id, ou
-- 'salons' para a própria tabela dos salões, onde só o cadastro e as regras ficam travados)
create or replace function public.barrar_salao_travado()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  por text := coalesce(tg_argv[0], 'salon_id'); j jsonb; sal uuid;
  cadastro text[] := array['name', 'slug', 'phone', 'city', 'address', 'logo_url', 'brand_color', 'descricao', 'fotos', 'instagram', 'whatsapp', 'pagamento_modo',
    'sinal_pct', 'estorno_horas', 'estorno_desconta_taxa', 'politica_cancelamento', 'cep', 'lat', 'lng', 'aceite_modo', 'minutos_para_aceitar', 'ao_expirar',
    'cota_padrao_pct', 'base_padrao', 'email', 'uf', 'bairro', 'antecedencia_min_minutos', 'permite_remarcar', 'sinal_modo', 'sinal_fixo_cents', 'subdominio',
    'ramo', 'dona_atende', 'aberto_no_guia', 'cliente_nova', 'limite_futuros', 'limite_faltas', 'casa_avisa_profissional', 'assistente_ignora_equipe',
    'so_salao_marca', 'politica_agendamento', 'redes', 'contatos', 'categorias_escolhidas', 'nome_fantasia', 'tipo', 'active'];
begin
  -- o que roda sozinho (lembretes, webhooks, o SQL Editor) e a Plataforma passam
  if auth.uid() is null or public.eh_plataforma() then return coalesce(new, old); end if;
  j := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  if por = 'salons' then sal := (j ->> 'id')::uuid;
  elsif por = 'professional_id' then select p.salon_id into sal from public.professionals p where p.id = (j ->> 'professional_id')::uuid;
  elsif por = 'appointment_id' then select coalesce(a.salon_id, p.salon_id) into sal from public.appointments a left join public.professionals p on p.id = a.professional_id where a.id = (j ->> 'appointment_id')::uuid;
  elsif por = 'service_id' then select s.salon_id into sal from public.services s where s.id = (j ->> 'service_id')::uuid;
  else sal := (j ->> 'salon_id')::uuid;
       if sal is null and j ? 'professional_id' then select p.salon_id into sal from public.professionals p where p.id = (j ->> 'professional_id')::uuid; end if;
  end if;
  if sal is null or not public.salao_travado(sal) or not public.eh_equipe_do_salao(sal) then return coalesce(new, old); end if;
  -- na tabela dos salões, só o cadastro e as regras ficam travados (a assinatura e os aceites mexem em outras colunas)
  if por = 'salons' and tg_op = 'UPDATE' and not exists (select 1 from unnest(cadastro) c where to_jsonb(new) -> c is distinct from to_jsonb(old) -> c) then return new; end if;
  raise exception 'MIMO_TRAVADO: o acesso deste salão está bloqueado. Dá para ver tudo, mas não para alterar. Regularize a mensalidade para voltar a usar.' using errcode = 'P0001';
end;
$$;

do $$
declare t text; por text; lista text[][] := array[
  ['appointments', 'salon_id'], ['appointment_services', 'appointment_id'], ['services', 'salon_id'], ['categorias_de_servico', 'salon_id'], ['capas_de_categoria', 'salon_id'],
  ['professionals', 'salon_id'], ['professional_hours', 'professional_id'], ['professional_blocks', 'professional_id'], ['professional_services', 'professional_id'],
  ['servicos_juntos', 'service_id'], ['business_hours', 'salon_id'], ['feriados_locais', 'salon_id'], ['salao_clientes', 'salon_id'], ['salon_members', 'salon_id'],
  ['comandas', 'salon_id'], ['comanda_itens', 'salon_id'], ['caixa_movimentos', 'salon_id'], ['promocoes', 'salon_id'], ['recados', 'salon_id'], ['retornos_config', 'salon_id'],
  ['parcerias', 'salon_id'], ['vinculos', 'salon_id'], ['assistentes', 'salon_id'], ['assistente_nao_responder', 'salon_id'], ['bot_pausas', 'salon_id'],
  ['contas_de_recebimento', 'salon_id'], ['sinal_contas', 'salon_id'], ['reviews', 'salon_id'], ['salons', 'salons']];
begin
  for i in 1 .. array_length(lista, 1) loop
    t := lista[i][1]; por := lista[i][2];
    if to_regclass('public.' || t) is null then continue; end if;   -- banco sem aquela tabela: segue
    execute format('drop trigger if exists zz_salao_travado on public.%I', t);
    execute format('create trigger zz_salao_travado before insert or update or delete on public.%I for each row execute function public.barrar_salao_travado(%L)', t, por);
  end loop;
end $$;

-- ---- a Plataforma ----------------------------------------------------------------------------------------------------
create or replace function public.plataforma_salao_travar(salao_ uuid, recado_ text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r text := nullif(btrim(regexp_replace(coalesce(recado_, ''), '\s+', ' ', 'g')), ''); nome text;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if length(coalesce(r, '')) > 400 then return jsonb_build_object('ok', false, 'motivo', 'O recado passa de 400 letras.'); end if;
  update public.salons set travado_em = coalesce(travado_em, now()), travado_recado = r, travado_por = auth.uid() where id = salao_ returning name into nome;
  if nome is null then return jsonb_build_object('ok', false, 'motivo', 'Salão não encontrado.'); end if;
  insert into public.salao_travas (salon_id, acao, recado, por) values (salao_, 'travou', r, auth.uid());
  return jsonb_build_object('ok', true, 'salao', nome);
end;
$$;

create or replace function public.plataforma_salao_destravar(salao_ uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare nome text;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  update public.salons set travado_em = null, travado_recado = null, travado_por = null where id = salao_ and travado_em is not null returning name into nome;
  if nome is null then return jsonb_build_object('ok', false, 'motivo', 'Este salão não está bloqueado.'); end if;
  insert into public.salao_travas (salon_id, acao, por) values (salao_, 'destravou', auth.uid());
  return jsonb_build_object('ok', true, 'salao', nome);
end;
$$;

-- os salões bloqueados agora (para marcar nas listas) e o histórico de um salão
create or replace function public.plataforma_travas(salao_ uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  return jsonb_build_object(
    'travados', coalesce((select jsonb_agg(jsonb_build_object('salon_id', s.id, 'salao', s.name, 'desde', s.travado_em, 'recado', s.travado_recado,
                                     'por', (select p.full_name from public.profiles p where p.id = s.travado_por)) order by s.travado_em desc)
                            from public.salons s where s.travado_em is not null), '[]'::jsonb),
    'historico', case when salao_ is null then null else coalesce((select jsonb_agg(jsonb_build_object('acao', t.acao, 'recado', t.recado, 'em', t.em,
                                     'por', (select p.full_name from public.profiles p where p.id = t.por)) order by t.em desc)
                            from (select * from public.salao_travas where salon_id = salao_ order by em desc limit 30) t), '[]'::jsonb) end);
end;
$$;
revoke execute on function public.plataforma_salao_travar(uuid, text) from public, anon;
revoke execute on function public.plataforma_salao_destravar(uuid) from public, anon;
revoke execute on function public.plataforma_travas(uuid) from public, anon;
grant execute on function public.plataforma_salao_travar(uuid, text) to authenticated;
grant execute on function public.plataforma_salao_destravar(uuid) to authenticated;
grant execute on function public.plataforma_travas(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.acesso_do_salao(salao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb := public.acesso_do_salao_cru(salao);
begin
  if r is null then return null; end if;
  if auth.uid() is null or public.eh_plataforma() or public.is_admin_do_salao(salao)
     or exists (select 1 from public.professionals p where p.salon_id = salao and p.user_id = auth.uid()) then
    return r;
  end if;
  -- quem é de fora (a cliente, a página pública) vê só que o salão não está recebendo agendamento: o motivo é assunto do salão
  return r - 'pendente' - 'metodo' - 'mensalidade' - 'escolha_inicial' - 'oferta_inicial_usada' - 'travado' - 'travado_em' - 'travado_recado' - 'fase_real';
end $function$;

-- a fila de cobrança continua olhando a fase de verdade (vencido, pausado), não a da trava
CREATE OR REPLACE FUNCTION public.fase_de_cobranca(salao uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when a.salon_id is not null and a.situacao = 'cancelada' then 'cancelou'
    when x.fase = 'leitura' then 'vencido'
    when x.fase = 'bloqueado' then 'pausado'
    when x.fase = 'ativa' then 'em_dia'
    else coalesce(x.fase, 'configurando') end
  from (select public.acesso_do_salao_real(salao) ->> 'fase' as fase) x
  left join public.assinaturas a on a.salon_id = salao;
$function$;
