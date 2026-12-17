-- MODELO: implantação por script (5.106). Dados FICTÍCIOS: troque pelos do salão antes de usar.
-- Para o salão que já criou a conta e tem a agenda num calendário ou caderno: cria os serviços, abre a agenda da
-- dona, cadastra as clientes (sem WhatsApp, então ninguém recebe mensagem) e lança os atendimentos.
-- Rode no SQL Editor do Supabase. Com simular = true ele só mostra o que faria (a mensagem aparece como "erro": é o
-- resumo) e não grava nada. Com simular = false grava tudo de uma vez; se algo falhar, nada fica pela metade.
-- Pode rodar de novo: serviço, cliente e atendimento que já entraram não são duplicados.
-- Vale para salão em que só a dona atende. O script com dados reais de um salão NÃO vai para o repositório.

do $implantacao$
declare
  -- =====================================================================================================================
  -- 1. CONFIRA ANTES DE RODAR
  -- =====================================================================================================================
  salao_busca text    := 'Studio do Exemplo';   -- nome do salão como está na MIMO (ou o nome, e-mail ou WhatsApp da dona)
  simular     boolean := true;        -- true: mostra o que faria e NÃO grava nada. Troque para false para gravar.
  a_partir_de date    := (now() at time zone 'America/Sao_Paulo')::date;   -- atendimento antes deste dia fica de fora
  minutos     integer := 60; -- quanto cada atendimento ocupa na agenda (no calendário dela, 1 hora cada)
  por_horarios boolean := true;       -- se o salão ainda não tem horário de funcionamento, grava o sugerido abaixo

  -- =====================================================================================================================
  -- 2. OS DADOS (serviços, horários, agenda)
  -- =====================================================================================================================
  categoria_slug text := 'unhas';   -- a categoria da MIMO em que os serviços entram
  -- chave, subcategoria (fica dentro da categoria acima), nome no painel, preço, duração em minutos (a duração vale
  -- para quem marcar daqui para a frente)
  servicos jsonb := $dados$[
    {"k": "gm", "sub": "Esmaltação em gel", "nome": "Esmaltação em gel (mãos)", "preco": 80, "min": 60},
    {"k": "gp", "sub": "Esmaltação em gel", "nome": "Esmaltação em gel (pés)", "preco": 80, "min": 60},
    {"k": "pm", "sub": "", "nome": "Pé e mão (manicure e pedicure)", "preco": 70, "min": 60}
  ]$dados$;
  -- horário de funcionamento sugerido (só entra se o salão não tiver nenhum): weekday 0 = domingo
  horarios jsonb := $dados$[
    {"weekday": 0, "open": false, "start_time": "09:00", "end_time": "19:00"},
    {"weekday": 1, "open": true, "start_time": "09:00", "end_time": "19:00"},
    {"weekday": 2, "open": true, "start_time": "09:00", "end_time": "19:00"},
    {"weekday": 3, "open": true, "start_time": "09:00", "end_time": "19:00"},
    {"weekday": 4, "open": true, "start_time": "09:00", "end_time": "19:00"},
    {"weekday": 5, "open": true, "start_time": "09:00", "end_time": "19:00"},
    {"weekday": 6, "open": true, "start_time": "09:00", "end_time": "14:00"}
  ]$dados$;
  -- dia, hora, cliente, serviços (chaves, separadas por +), preço anotado (ou null), o texto como estava no calendário
  agenda jsonb := $dados$[
    ["2030-01-07", "10:00", "Marina Souza", "gm", null, "Marina esmaltação gel"],
    ["2030-01-07", "14:00", "Bia", "gm+gp", null, "Bia pé e mão gel"],
    ["2030-01-08", "09:00", "Carla Lima", "pm", 75, "Carla pé e mão 75,00"]
  ]$dados$;
  -- compromissos dela, que só fecham o horário: dia, início, fim, motivo
  bloqueios jsonb := $dados$[
    ["2030-01-08", "12:00", "13:00", "Compromisso pessoal"]
  ]$dados$;

  -- =====================================================================================================================
  -- 3. O MOTOR (não precisa mexer)
  -- =====================================================================================================================
  marca text := 'Importado do calendário';
  sem_acento text := 'áàãâäéèêëíìîïóòõôöúùûüçÁÀÃÂÄÉÈÊËÍÌÎÏÓÒÕÔÖÚÙÛÜÇ';
  para_isso  text := 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC';
  alvo text; quantos integer; nomes text;
  s public.salons; dono uuid; prof uuid; cat uuid;
  it jsonb; chaves text[]; k text; sv uuid; ids jsonb := '{}'::jsonb; sub uuid; onde uuid; n_sub integer := 0;
  cliente text; ficha uuid; appt uuid; dia date; hora time; fim time; anotado numeric;
  n_serv integer := 0; n_serv_ja integer := 0; n_cli integer := 0; n_at integer := 0; n_at_ja integer := 0; n_passado integer := 0; n_bloq integer := 0;
  conflitos text := ''; pos_horarios boolean := false; virou_prof boolean := false; total_cents bigint := 0; resumo text;
begin
  -- o salão: um só, achado pelo nome dele ou pelo nome, e-mail ou WhatsApp da dona
  alvo := lower(translate(btrim(salao_busca), sem_acento, para_isso));
  if length(alvo) < 3 then raise exception 'Escreva em salao_busca o nome do salão (ou o e-mail ou o WhatsApp da dona).'; end if;
  select count(*), string_agg(x.name, ' | ') into quantos, nomes
    from public.salons x left join public.profiles p on p.id = x.owner_id left join auth.users u on u.id = x.owner_id
   where x.owner_id is not null
     and (lower(translate(x.name, sem_acento, para_isso)) like '%' || alvo || '%'
       or lower(translate(coalesce(p.full_name, ''), sem_acento, para_isso)) like '%' || alvo || '%'
       or lower(coalesce(u.email, '')) = alvo
       or (regexp_replace(alvo, '\D', '', 'g') <> '' and length(regexp_replace(alvo, '\D', '', 'g')) >= 10
           and right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 10) = right(regexp_replace(alvo, '\D', '', 'g'), 10)));
  if quantos = 0 then raise exception 'Não achei nenhum salão com "%". Confira salao_busca.', salao_busca; end if;
  if quantos > 1 then raise exception 'Achei % salões com "%": %. Deixe salao_busca mais específico.', quantos, salao_busca, nomes; end if;
  select x.* into s
    from public.salons x left join public.profiles p on p.id = x.owner_id left join auth.users u on u.id = x.owner_id
   where x.owner_id is not null
     and (lower(translate(x.name, sem_acento, para_isso)) like '%' || alvo || '%'
       or lower(translate(coalesce(p.full_name, ''), sem_acento, para_isso)) like '%' || alvo || '%'
       or lower(coalesce(u.email, '')) = alvo
       or (regexp_replace(alvo, '\D', '', 'g') <> '' and length(regexp_replace(alvo, '\D', '', 'g')) >= 10
           and right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 10) = right(regexp_replace(alvo, '\D', '', 'g'), 10)));
  dono := s.owner_id;

  -- age em nome da dona (as funções do painel conferem que é ela) e sem disparar aviso nenhum
  perform set_config('request.jwt.claim.sub', dono::text, true);
  perform public.silenciar_gatilho();

  -- a categoria
  select id into cat from public.categorias_de_servico where salon_id is null and slug = categoria_slug;
  if cat is null then raise exception 'Categoria "%" não existe na MIMO.', categoria_slug; end if;
  if not (cat = any (coalesce(s.categorias_escolhidas, '{}'::uuid[]))) then
    update public.salons set categorias_escolhidas = coalesce(categorias_escolhidas, '{}'::uuid[]) || cat where id = s.id;
  end if;

  -- os serviços: o que ela já tiver com o mesmo nome fica como está
  for it in select value from jsonb_array_elements(servicos) loop
    -- a subcategoria do salão, dentro da categoria da MIMO (criada na primeira vez que aparece)
    onde := cat;
    if nullif(btrim(it->>'sub'), '') is not null then
      select c.id into sub from public.categorias_de_servico c where c.salon_id = s.id and c.pai_id = cat and lower(btrim(c.nome)) = lower(btrim(it->>'sub')) limit 1;
      if sub is null then
        insert into public.categorias_de_servico (salon_id, nome, pai_id) values (s.id, left(btrim(it->>'sub'), 40), cat) returning id into sub;
        n_sub := n_sub + 1;
      end if;
      onde := sub;
    end if;
    select v.id into sv from public.services v where v.salon_id = s.id and lower(btrim(v.name)) = lower(btrim(it->>'nome')) order by v.active desc limit 1;
    if sv is null then
      insert into public.services (salon_id, name, price, duration_minutes, categoria_id, active)
      values (s.id, it->>'nome', (it->>'preco')::numeric, (it->>'min')::integer, onde, true) returning id into sv;
      n_serv := n_serv + 1;
    else
      n_serv_ja := n_serv_ja + 1;
      -- o serviço que este script já tinha posto direto na categoria passa para a subcategoria dele
      update public.services set categoria_id = onde where id = sv and categoria_id = cat and onde <> cat;
    end if;
    ids := ids || jsonb_build_object(it->>'k', sv);
  end loop;

  -- a agenda da dona, com todos os serviços
  select p.id into prof from public.professionals p where p.salon_id = s.id and p.user_id = dono order by p.created_at limit 1;
  if prof is null then
    perform public.dona_atender(s.id, true);
    select p.id into prof from public.professionals p where p.salon_id = s.id and p.user_id = dono order by p.created_at limit 1;
    virou_prof := true;
  end if;
  if prof is null then raise exception 'Não consegui abrir a agenda da dona neste salão.'; end if;
  insert into public.professional_services (professional_id, service_id)
  select prof, (v.value #>> '{}')::uuid from jsonb_each(ids) v on conflict do nothing;

  -- o horário de funcionamento, só se o salão não tiver nenhum
  if por_horarios and jsonb_array_length(horarios) = 7 and not exists (select 1 from public.business_hours h where h.salon_id = s.id and h.open) then
    perform public.onboarding_horarios(s.id, horarios);
    pos_horarios := true;
  end if;

  -- os atendimentos
  for it in select value from jsonb_array_elements(agenda) loop
    dia := (it->>0)::date; hora := (it->>1)::time; cliente := btrim(it->>2); fim := hora + make_interval(mins => minutos);
    chaves := string_to_array(it->>3, '+'); anotado := nullif(it->>4, '')::numeric;
    if dia < a_partir_de then n_passado := n_passado + 1; continue; end if;
    foreach k in array chaves loop
      if not ids ? k then raise exception 'Serviço "%" (em % %, %) não está na lista de serviços.', k, dia, hora, cliente; end if;
    end loop;
    -- já lançado (rodou duas vezes)? pula. Outro atendimento no mesmo horário? anota e pula.
    if exists (select 1 from public.appointments a where a.professional_id = prof and a.date = dia and a.start_time = hora and a.status not in ('cancelado', 'faltou') and a.notes like marca || '%') then
      n_at_ja := n_at_ja + 1; continue;
    end if;
    if exists (select 1 from public.appointments a where a.professional_id = prof and a.date = dia and a.status not in ('cancelado', 'faltou') and hora < a.end_time and fim > a.start_time) then
      conflitos := conflitos || format(' %s %s %s;', to_char(dia, 'DD/MM'), to_char(hora, 'HH24:MI'), cliente); continue;
    end if;
    -- a ficha da cliente: uma por nome
    select c.id into ficha from public.salao_clientes c where c.salon_id = s.id and lower(btrim(c.nome || ' ' || coalesce(c.sobrenome, ''))) = lower(cliente) limit 1;
    if ficha is null then
      insert into public.salao_clientes (salon_id, nome, sobrenome, sem_whatsapp, criado_por, observacoes)
      values (s.id, split_part(cliente, ' ', 1), nullif(btrim(substr(cliente, length(split_part(cliente, ' ', 1)) + 1)), ''), true, dono, marca || ' da profissional. Sem WhatsApp cadastrado.')
      returning id into ficha;
      n_cli := n_cli + 1;
    end if;
    appt := public.encaixar_atendimento(prof, (ids->>chaves[1])::uuid, dia, hora, cliente, null, null, minutos);
    for i in 2 .. coalesce(array_length(chaves, 1), 1) loop
      perform public.adicionar_servico_ao_horario(appt, (ids->>chaves[i])::uuid);
    end loop;
    perform public.silenciar_gatilho();
    update public.appointments
       set ficha_id = ficha, end_time = fim, notes = marca || ': ' || (it->>5),
           price_cents = coalesce(round(anotado * 100)::integer, price_cents)
     where id = appt;
    n_at := n_at + 1;
    total_cents := total_cents + (select coalesce(a.price_cents, 0) from public.appointments a where a.id = appt);
  end loop;

  -- os compromissos dela
  for it in select value from jsonb_array_elements(bloqueios) loop
    if (it->>0)::date < a_partir_de then continue; end if;
    if not exists (select 1 from public.professional_blocks b where b.professional_id = prof and b.kind = 'data' and b.date = (it->>0)::date and b.start_time = (it->>1)::time) then
      insert into public.professional_blocks (professional_id, kind, date, all_day, start_time, end_time, reason)
      values (prof, 'data', (it->>0)::date, false, (it->>1)::time, (it->>2)::time, it->>3);
      n_bloq := n_bloq + 1;
    end if;
  end loop;

  resumo := format('Salão: %s. Subcategorias criadas: %s. Serviços criados: %s (já existiam: %s). Clientes cadastradas: %s. Atendimentos lançados: %s, somando R$ %s (já estavam: %s; antes de %s, de fora: %s). Horários bloqueados: %s.%s%s%s',
    s.name, n_sub, n_serv, n_serv_ja, n_cli, n_at, translate(to_char(total_cents / 100.0, 'FM999G990D00'), ',.', '.,'), n_at_ja, to_char(a_partir_de, 'DD/MM'), n_passado, n_bloq,
    case when virou_prof then ' A agenda da dona foi aberta.' else '' end,
    case when pos_horarios then ' Horário de funcionamento gravado.' else '' end,
    case when conflitos <> '' then ' NÃO ENTRARAM, por já haver outro atendimento no horário:' || conflitos else '' end);
  if simular then
    raise exception 'SIMULAÇÃO, NADA FOI GRAVADO. %  Para gravar, troque simular para false e rode de novo.', resumo;
  end if;
  raise notice '%', resumo;
end $implantacao$;

-- o que ficou na agenda (só aparece quando gravou de verdade)
select a.date as dia, to_char(a.start_time, 'HH24:MI') as hora, a.guest_name as cliente, coalesce(a.service_name, sv.name) as servico, a.price_cents / 100.0 as valor
  from public.appointments a left join public.services sv on sv.id = a.service_id
 where a.notes like 'Importado do calendário%' and a.status not in ('cancelado', 'faltou') and a.date >= current_date - 1
 order by a.date, a.start_time;
