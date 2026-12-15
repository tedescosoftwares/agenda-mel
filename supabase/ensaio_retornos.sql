-- Ensaio da 394 (5.90.0): Retornos. Quem entra na lista e quem fica de fora, quem pode ser chamada, o chamado com
-- e sem o WhatsApp do salão conectado, o lembrete automático (hora, limite, uma vez por retorno, sem disparar para a
-- base antiga), a segunda tentativa, a pergunta ao concluir e a marcação da volta. Dados fictícios. Desfaz no fim.
begin;
do $$
declare
  hoje date := public.agora_local()::date;
  salao uuid; dona uuid; prof uuid; prof_user uuid; c1 uuid; c2 uuid; c3 uuid;
  sv21 uuid := gen_random_uuid(); sv45 uuid := gen_random_uuid(); sv0 uuid := gen_random_uuid();
  f1 uuid := gen_random_uuid(); f2 uuid := gen_random_uuid(); f3 uuid := gen_random_uuid(); f4 uuid := gen_random_uuid();
  f5 uuid := gen_random_uuid(); f6 uuid := gen_random_uuid(); f7 uuid := gen_random_uuid(); f8 uuid := gen_random_uuid(); f9 uuid := gen_random_uuid();
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); a4 uuid := gen_random_uuid(); a5 uuid := gen_random_uuid();
  a6 uuid := gen_random_uuid(); a7 uuid := gen_random_uuid(); a8 uuid := gen_random_uuid(); a9 uuid := gen_random_uuid(); a10 uuid := gen_random_uuid();
  a10b uuid := gen_random_uuid(); a11 uuid := gen_random_uuid(); a12 uuid := gen_random_uuid(); a13 uuid := gen_random_uuid(); fut uuid := gen_random_uuid();
  r jsonb; x jsonb; n integer; ids text[]; d date; h time; novo uuid; txt text; ev uuid;
  dez timestamp := (public.agora_local()::date + time '10:30');
  tem boolean;
begin
  select s.id, s.owner_id into salao, dona from public.salons s where s.owner_id is not null and exists (select 1 from public.professionals p where p.salon_id = s.id and p.user_id is not null) limit 1;
  select p.id, p.user_id into prof, prof_user from public.professionals p where p.salon_id = salao and p.user_id is not null and p.user_id <> dona
     and (select count(*) from public.professional_hours h where h.professional_id = p.id and h.open) >= 4 limit 1;
  select array_agg(v.client_id::text order by v.client_id) into ids from public.vinculos v where v.salon_id = salao and v.saiu_em is null;
  if salao is null or prof is null or coalesce(cardinality(ids), 0) < 3 then raise exception 'faltam dados de teste no banco (salão com dona, profissional com conta e 3 clientes ligadas)'; end if;
  c1 := ids[1]::uuid; c2 := ids[2]::uuid; c3 := ids[3]::uuid;

  -- ---- cenário (sem gatilhos: é só montar o passado) ----
  set local session_replication_role = replica;
  update public.appointments set status = 'cancelado' where salon_id = salao;   -- a agenda de teste que já existia sai do caminho
  delete from public.retornos_eventos where salon_id = salao; delete from public.retornos_config where salon_id = salao;
  update public.services set return_days = null where salon_id = salao;
  update public.salons set subdominio = null where id = salao;
  update public.profiles set phone = '(13) 98888-0001', accepts_reminders = true, full_name = 'Marina Lopes' where id = c1;
  update public.profiles set phone = '(13) 98888-0002', accepts_reminders = false, full_name = 'Bianca Rocha' where id = c2;
  update public.profiles set phone = '(13) 98888-0003', accepts_reminders = true, full_name = 'Helena Duarte' where id = c3;
  insert into public.whatsapp_channels (salon_id, canal, ativo) values (salao, 'manual', true)
    on conflict (salon_id) do update set canal = 'manual', ativo = true, identificador = null, numero_exibicao = null, numero_proprio = false, teto_diario = 300, silencio_inicio = '21:00', silencio_fim = '08:00';
  insert into public.services (id, salon_id, name, duration_minutes, price, active, return_days) values
    (sv21, salao, 'Esmaltação em gel de teste', 60, 75, true, 21), (sv45, salao, 'Corte de teste', 60, 80, true, 45), (sv0, salao, 'Serviço sem prazo de teste', 30, 40, true, null);
  insert into public.salao_clientes (id, salon_id, nome, sobrenome, telefone, sem_whatsapp) values
    (f1, salao, 'Sabrina', 'Melo', '(13) 98888-1001', false),
    (f2, salao, 'Tatiane', 'Prado', null, true),
    (f3, salao, 'Paula', 'Nogueira', '(13) 98888-1003', false),
    (f4, salao, 'Lívia', 'Barros', '(13) 98888-1004', false),
    (f5, salao, 'Renata', 'Vidal', '(13) 98888-1005', false),
    (f6, salao, 'Aline', 'Castro', '(13) 98888-1006', false),
    (f7, salao, 'Débora', 'Paes', '(13) 98888-1007', false),
    (f8, salao, 'Camila', 'Reis', '(13) 98888-1008', false),
    (f9, salao, 'Roberta', 'Lima', '(13) 98888-1009', false);
  insert into public.whatsapp_inbox (telefone, texto, acao) values (public.telefone_e164('(13) 98888-1003'), 'SAIR', 'sair');
  insert into public.appointments (id, salon_id, professional_id, service_id, client_id, ficha_id, guest_name, guest_phone, date, start_time, end_time, status, price_cents, service_name) values
    (a1,  salao, prof, sv21, c1,   null, null, null, hoje - 21, '14:07', '15:07', 'concluido', 7500, 'Esmaltação em gel de teste'),   -- conta: é hoje
    (a2,  salao, prof, sv21, null, f1,   'Sabrina Melo', '(13) 98888-1001', hoje - 19, '10:07', '11:07', 'concluido', 7500, 'Esmaltação em gel de teste'),   -- ficha: em 2 dias
    (a3,  salao, prof, sv21, null, f2,   'Tatiane Prado', null, hoje - 30, '10:07', '11:07', 'concluido', 7500, 'x'),   -- ficha sem WhatsApp: aparece, não pode chamar
    (a4,  salao, prof, sv21, c2,   null, null, null, hoje - 21, '11:07', '12:07', 'concluido', 7500, 'x'),   -- conta que desligou os avisos
    (a5,  salao, prof, sv21, null, f3,   'Paula Nogueira', '(13) 98888-1003', hoje - 21, '12:07', '13:07', 'concluido', 7500, 'x'),   -- respondeu SAIR
    (a6,  salao, prof, sv0,  c3,   null, null, null, hoje - 50, '10:07', '10:37', 'concluido', 4000, 'x'),   -- serviço sem prazo
    (a7,  salao, prof, sv21, null, null, 'Avulsa Sem Contato', null, hoje - 21, '16:07', '17:07', 'concluido', 7500, 'x'),   -- sem conta, sem ficha, sem telefone
    (a8,  salao, prof, sv21, null, f4,   'Lívia Barros', '(13) 98888-1004', hoje - 21, '17:07', '18:07', 'concluido', 7500, 'x'),   -- já tem horário marcado
    (a9,  salao, prof, sv21, null, f5,   'Renata Vidal', '(13) 98888-1005', hoje - 100, '10:07', '11:07', 'concluido', 7500, 'x'),   -- prazo passou há mais de 60 dias
    (a10, salao, prof, sv21, null, f6,   'Aline Castro', '(13) 98888-1006', hoje - 40, '10:07', '11:07', 'concluido', 7500, 'x'),   -- voltou depois (a10b)
    (a10b, salao, prof, sv21, null, f6,  'Aline Castro', '(13) 98888-1006', hoje - 3, '10:07', '11:07', 'concluido', 7500, 'x'),
    (a11, salao, prof, sv45, null, f7,   'Débora Paes', '(13) 98888-1007', hoje - 40, '12:07', '13:07', 'concluido', 8000, 'Corte de teste'),   -- 45 dias: em 5 dias
    (a12, salao, prof, sv21, null, f8,   'Camila Reis', '(13) 98888-1008', hoje - 30, '13:07', '14:07', 'concluido', 7500, 'x'),   -- atrasada 9 dias (base antiga)
    (a13, salao, prof, sv21, null, f9,   'Roberta Lima', '(13) 98888-1009', hoje - 21, '15:07', '16:07', 'concluido', 7500, 'x'),   -- é hoje
    (fut, salao, prof, sv0,  null, f4,   'Lívia Barros', '(13) 98888-1004', hoje + 3, '10:07', '10:37', 'confirmado', 4000, 'x');
  set local session_replication_role = origin;

  -- ---- A. quem vê ----
  perform set_config('request.jwt.claim.sub', c1::text, true);
  begin perform public.retornos_do_salao(salao); raise exception 'A1: a cliente leu os retornos'; exception when insufficient_privilege then null; end;
  begin perform public.retorno_chamar(a2); raise exception 'A2: a cliente chamou'; exception when insufficient_privilege then null; end;
  begin perform public.retorno_sugerir(a1); raise exception 'A3: a cliente pediu sugestão'; exception when insufficient_privilege then null; end;
  begin perform public.retorno_marcar(a1, hoje + 5, '10:00'); raise exception 'A4: a cliente marcou'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', prof_user::text, true);
  begin perform public.retornos_do_salao(salao); raise exception 'A5: a profissional leu a tela do salão'; exception when insufficient_privilege then null; end;
  begin perform public.retornos_config_salvar(salao, '{"ligado":true}'); raise exception 'A6: a profissional ligou o automático'; exception when insufficient_privilege then null; end;
  raise notice 'A só o salão vê e ajusta os retornos; cliente não chama, não pede sugestão e não marca';

  -- ---- B. a lista ----
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.retornos_do_salao(salao);
  select array_agg(e ->> 'id') into ids from jsonb_array_elements(r -> 'para_chamar') e;
  if not (ids @> array[a1, a2, a3, a4, a5, a11, a12, a13]::text[]) then raise exception 'B1: faltou gente na lista: %', ids; end if;
  if ids && array[a6, a7, a8, a9, a10, a10b]::text[] then raise exception 'B2: entrou quem não devia (sem prazo, sem contato, com horário, antiga demais, ou que já voltou): %', ids; end if;
  if cardinality(ids) <> 8 then raise exception 'B3: a lista deveria ter 8, tem %', cardinality(ids); end if;
  select e into x from jsonb_array_elements(r -> 'para_chamar') e where e ->> 'id' = a1::text;
  if (x ->> 'faltam')::int <> 0 or (x ->> 'atraso')::int <> 0 or (x ->> 'dias')::int <> 21 or x ->> 'nome' <> 'Marina Lopes' or (x ->> 'pode')::boolean is not true then raise exception 'B4: a de hoje veio errada: %', x; end if;
  select e into x from jsonb_array_elements(r -> 'para_chamar') e where e ->> 'id' = a2::text;
  if (x ->> 'faltam')::int <> 2 or x ->> 'nome' <> 'Sabrina Melo' or (x ->> 'pode')::boolean is not true then raise exception 'B5: a ficha sem conta veio errada: %', x; end if;
  select e into x from jsonb_array_elements(r -> 'para_chamar') e where e ->> 'id' = a3::text;
  if (x ->> 'pode')::boolean or x ->> 'motivo' <> 'sem_whatsapp' or (x ->> 'atraso')::int <> 9 then raise exception 'B6: a sem WhatsApp veio errada: %', x; end if;
  if (select (e ->> 'pode')::boolean or e ->> 'motivo' <> 'pediu_para_nao_receber' from jsonb_array_elements(r -> 'para_chamar') e where e ->> 'id' = a4::text) then raise exception 'B7: quem desligou os avisos aparece como chamável'; end if;
  if (select (e ->> 'pode')::boolean or e ->> 'motivo' <> 'pediu_para_nao_receber' from jsonb_array_elements(r -> 'para_chamar') e where e ->> 'id' = a5::text) then raise exception 'B8: quem respondeu SAIR aparece como chamável'; end if;
  if (select (e ->> 'faltam')::int from jsonb_array_elements(r -> 'para_chamar') e where e ->> 'id' = a11::text) <> 5 then raise exception 'B9: o prazo de 45 dias não foi respeitado'; end if;
  if (r -> 'resumo' ->> 'semana')::int <> 6 or (r -> 'resumo' ->> 'atrasadas')::int <> 2 or (r -> 'resumo' ->> 'chamadas')::int <> 0 or (r -> 'resumo' ->> 'voltaram')::int <> 0 then raise exception 'B10: resumo errado: %', r -> 'resumo'; end if;
  if (r -> 'config' ->> 'ligado')::boolean or (r -> 'config' ->> 'canal_ok')::boolean or (r -> 'config' ->> 'servicos_com_prazo')::int <> 2 then raise exception 'B11: config inicial errada: %', r -> 'config'; end if;
  if exists (select 1 from jsonb_array_elements(r -> 'para_chamar') e where e ->> 'auto' is not null) then raise exception 'B12: prometeu lembrete automático com ele desligado'; end if;
  if (r -> 'para_chamar' -> 7 ->> 'atraso')::int = 0 or (r -> 'para_chamar' -> 0 ->> 'faltam')::int <> 0 then raise exception 'B13: ordem errada (hoje primeiro, atrasadas no fim)'; end if;
  raise notice 'B a lista: conta e ficha sem conta entram; sem prazo, sem contato, com horário marcado, antiga demais e quem já voltou ficam de fora';

  -- ---- C. ajustes ----
  r := public.retornos_config_salvar(salao, '{"dias_antes":3,"limite":10,"segunda":true}');
  if (r ->> 'ligado')::boolean or (r ->> 'dias_antes')::int <> 3 or (r ->> 'limite')::int <> 10 or not (r ->> 'segunda')::boolean then raise exception 'C1: não gravou: %', r; end if;
  r := public.retornos_config_salvar(salao, '{"dias_antes":5,"limite":500}');
  if (r ->> 'dias_antes')::int <> 3 or (r ->> 'limite')::int <> 10 then raise exception 'C2: aceitou valor fora da regra: %', r; end if;
  r := public.retornos_config_salvar(salao, '{"dias_antes":0,"limite":20,"segunda":false}');
  raise notice 'C os ajustes gravam um a um; valor fora da regra é ignorado; nasce desligado';

  -- ---- D. chamar sem o WhatsApp do salão conectado: devolve o texto pronto ----
  r := public.retorno_chamar(a1);
  if not (r ->> 'ok')::boolean or (r ->> 'enviado')::boolean or r ->> 'telefone' is null then raise exception 'D1: %', r; end if;
  txt := r ->> 'texto';
  if txt not like 'Oi, Marina!%' or txt not like '%21 dias%' or txt not like '%Esmaltação em gel de teste%' or txt not like '%https://mimo.com.vc/v/%' or txt ilike '%SAIR%' then raise exception 'D2: texto errado: %', txt; end if;
  if exists (select 1 from public.message_outbox o where o.salon_id = salao and o.kind = 'convite_retorno') then raise exception 'D3: pôs na fila sem WhatsApp conectado'; end if;
  r := public.retorno_chamar(a1);
  if (r ->> 'ok')::boolean then raise exception 'D4: chamou duas vezes no mesmo dia'; end if;
  if (public.retorno_chamar(a3) ->> 'ok')::boolean or (public.retorno_chamar(a4) ->> 'ok')::boolean or (public.retorno_chamar(a5) ->> 'ok')::boolean then raise exception 'D5: chamou quem não tem WhatsApp ou pediu para não receber'; end if;
  if (public.retorno_chamar(a8) ->> 'ok')::boolean then raise exception 'D6: chamou quem já tem horário'; end if;
  r := public.retornos_do_salao(salao);
  if exists (select 1 from jsonb_array_elements(r -> 'para_chamar') e where e ->> 'id' = a1::text) or (r -> 'chamadas' -> 0 ->> 'id') <> a1::text or (r -> 'chamadas' -> 0 ->> 'como') <> 'manual' then raise exception 'D7: a chamada não passou para "Já chamadas": %', r -> 'chamadas'; end if;
  raise notice 'D sem WhatsApp conectado o chamado devolve o texto pronto (sem SAIR), uma vez por dia, e ela passa para "Já chamadas"';

  -- ---- E. com o WhatsApp do salão conectado: entra na fila ----
  update public.whatsapp_channels set canal = 'evolution', identificador = 'teste', numero_proprio = true, numero_exibicao = '(13) 97777-0000' where salon_id = salao;
  r := public.retorno_chamar(a2);
  if not (r ->> 'enviado')::boolean then raise exception 'E1: %', r; end if;
  select count(*) into n from public.message_outbox o where o.salon_id = salao and o.kind = 'convite_retorno' and o.telefone = public.telefone_e164('(13) 98888-1001') and o.status = 'na_fila' and o.corpo like 'Oi, Sabrina!%';
  if n <> 1 then raise exception 'E2: a mensagem da ficha sem conta não entrou na fila (%).', n; end if;
  raise notice 'E com o WhatsApp conectado a mensagem entra na fila, também para a cliente sem conta';

  -- ---- F. o lembrete automático ----
  if public.retornos_enviar(dez) <> 0 then raise exception 'F1: mandou com o lembrete desligado'; end if;
  perform public.retornos_config_salvar(salao, '{"ligado":true,"limite":1}');
  if public.retornos_enviar(hoje + time '09:30') <> 0 then raise exception 'F2: mandou antes da hora'; end if;
  if public.retornos_enviar(hoje + time '20:30') <> 0 then raise exception 'F3: mandou à noite'; end if;
  update public.whatsapp_channels set canal = 'manual' where salon_id = salao;
  if public.retornos_enviar(dez) <> 0 then raise exception 'F4: mandou sem WhatsApp conectado'; end if;
  update public.whatsapp_channels set canal = 'evolution' where salon_id = salao;
  r := public.retornos_do_salao(salao);
  if (select e ->> 'auto' from jsonb_array_elements(r -> 'para_chamar') e where e ->> 'id' = a13::text) is null then raise exception 'F5: a tela não avisa que o lembrete sai hoje'; end if;
  if (select e ->> 'auto' from jsonb_array_elements(r -> 'para_chamar') e where e ->> 'id' = a12::text) is not null then raise exception 'F6: prometeu lembrete para a base antiga'; end if;
  if (select e ->> 'auto' from jsonb_array_elements(r -> 'para_chamar') e where e ->> 'id' = a3::text) is not null then raise exception 'F7: prometeu lembrete para quem não tem WhatsApp'; end if;
  n := public.retornos_enviar(dez);
  if n <> 1 then raise exception 'F8: com limite 1 deveria mandar 1, mandou %', n; end if;
  if not exists (select 1 from public.retornos_eventos e where e.origem_id = a13 and e.tipo = 'auto') then raise exception 'F9: quem recebeu não foi a que chegou no prazo hoje'; end if;
  if public.retornos_enviar(dez) <> 0 then raise exception 'F10: rodou duas vezes no mesmo dia'; end if;
  -- no dia seguinte, com limite folgado: só sobra quem ainda está dentro da janela e pode receber
  update public.retornos_config set rodou_em = hoje - 1, limite = 20, dias_antes = 3 where salon_id = salao;
  n := public.retornos_enviar(dez);
  -- com 3 dias antes: a11 ainda não (faltam 5), a2 já foi chamada à mão, a12 é base antiga; ninguém novo
  if n <> 0 then raise exception 'F11: mandou para quem não devia (%): %', n, (select array_agg(e.origem_id) from public.retornos_eventos e where e.tipo = 'auto'); end if;
  update public.retornos_config set rodou_em = hoje - 1, dias_antes = 7 where salon_id = salao;
  n := public.retornos_enviar(dez);
  if n <> 1 or not exists (select 1 from public.retornos_eventos e where e.origem_id = a11 and e.tipo = 'auto') then raise exception 'F12: com 7 dias antes, a de 5 dias deveria receber (mandou %)', n; end if;
  select count(*) into n from public.retornos_eventos e where e.salon_id = salao and e.tipo = 'auto';
  if n <> 2 then raise exception 'F13: deveriam ser 2 automáticos no total, são %', n; end if;
  if exists (select 1 from public.retornos_eventos e where e.tipo = 'auto' and e.origem_id in (a3, a4, a5, a8, a9, a12, a1, a2)) then raise exception 'F14: o automático chamou quem não devia'; end if;
  select count(*) into n from public.message_outbox o where o.salon_id = salao and o.kind = 'convite_retorno';
  if n <> 3 then raise exception 'F15: na fila deveriam estar 3 mensagens de retorno (1 à mão, 2 automáticas), estão %', n; end if;
  raise notice 'F o automático nasce desligado; respeita hora, noite, limite, WhatsApp conectado, uma vez por dia e por retorno; não chama a base antiga';

  -- ---- G. a segunda tentativa ----
  update public.retornos_config set rodou_em = hoje - 1, segunda = false where salon_id = salao;
  update public.retornos_eventos set em = now() - interval '8 days' where origem_id = a13 and tipo = 'auto';
  if public.retornos_enviar(dez) <> 0 then raise exception 'G1: insistiu com a segunda tentativa desligada'; end if;
  update public.retornos_config set rodou_em = hoje - 1, segunda = true where salon_id = salao;
  n := public.retornos_enviar(dez);
  if n <> 1 or not exists (select 1 from public.retornos_eventos e where e.origem_id = a13 and e.tipo = 'segunda') then raise exception 'G2: a segunda tentativa não saiu (%).', n; end if;
  if (select o.corpo from public.message_outbox o join public.retornos_eventos e on e.outbox_id = o.id where e.origem_id = a13 and e.tipo = 'segunda') not like '%Passando só para lembrar%' then raise exception 'G3: o texto da segunda tentativa é o da primeira'; end if;
  update public.retornos_config set rodou_em = hoje - 1 where salon_id = salao;
  if public.retornos_enviar(dez) <> 0 then raise exception 'G4: mandou a segunda tentativa duas vezes'; end if;
  raise notice 'G a segunda tentativa sai uma vez, 7 dias depois, só se a dona ligou';

  -- ---- H. a pergunta ao concluir ----
  perform set_config('request.jwt.claim.sub', prof_user::text, true);
  r := public.retorno_sugerir(a1);
  if r is null or r ->> 'origem' <> a1::text or (r ->> 'prazo')::int <> 21 or r ->> 'cliente' <> 'Marina Lopes' or (r ->> 'dia')::date <= hoje or jsonb_array_length(r -> 'horas') = 0 or r ->> 'preferida' is null then raise exception 'H1: sugestão errada: %', r; end if;
  if jsonb_array_length(r -> 'horas') > 6 then raise exception 'H2: mais de seis horários'; end if;
  if extract(dow from (r ->> 'dia')::date) in (0, 1) then raise exception 'H3: sugeriu um dia em que a profissional não atende: %', r ->> 'dia'; end if;
  x := public.retorno_sugerir(a1, null, hoje + 9);
  if (x ->> 'dia')::date <> hoje + 9 then raise exception 'H4: "outro dia" não trocou o dia: %', x; end if;
  if public.retorno_sugerir(a6) is not null then raise exception 'H5: perguntou em serviço sem prazo'; end if;
  if public.retorno_sugerir(a7) is not null then raise exception 'H6: perguntou para cliente sem contato'; end if;
  if public.retorno_sugerir(fut) is not null then raise exception 'H7: perguntou em horário que nem foi concluído'; end if;
  if public.retorno_sugerir(gen_random_uuid()) is not null then raise exception 'H8: horário que não existe devolveu sugestão'; end if;
  raise notice 'H a pergunta: dia do prazo (ou o próximo com vaga), até seis horários, "outro dia" troca; sem prazo ou sem contato não pergunta';

  -- ---- I. marcar a volta ----
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.retorno_sugerir(a2); d := (r ->> 'dia')::date; h := (r ->> 'preferida')::time;
  x := public.retorno_marcar(a2, d, h);
  if not (x ->> 'ok')::boolean then raise exception 'I1: não marcou: %', x; end if;
  novo := (x ->> 'appointment_id')::uuid;
  if not exists (select 1 from public.appointments a where a.id = novo and a.status = 'confirmado' and a.date = d and a.start_time = h and a.ficha_id = f1 and a.service_id = sv21 and a.professional_id = prof) then raise exception 'I2: o horário da volta não é o pedido'; end if;
  if public.retorno_sugerir(a2) is not null then raise exception 'I3: perguntou de novo com a volta já marcada'; end if;
  x := public.retorno_marcar(a13, d, h);
  if (x ->> 'ok')::boolean then raise exception 'I4: marcou em cima de outro horário'; end if;
  if (public.retorno_marcar(a13, hoje - 1, '10:00') ->> 'ok')::boolean then raise exception 'I5: marcou no passado'; end if;
  r := public.retornos_do_salao(salao);
  if exists (select 1 from jsonb_array_elements(r -> 'para_chamar' || (r -> 'chamadas')) e where e ->> 'id' = a2::text) then raise exception 'I6: quem marcou a volta continua na lista de chamar'; end if;
  select e into x from jsonb_array_elements(r -> 'voltaram') e where e ->> 'id' = novo::text;
  if x is null or x ->> 'nome' <> 'Sabrina Melo' or (x ->> 'marcou_para')::date <> d or (x ->> 'valor')::numeric <> 75 then raise exception 'I7: "voltaram" veio errado: %', r -> 'voltaram'; end if;
  if (r -> 'resumo' ->> 'voltaram')::int <> 1 or (r -> 'resumo' ->> 'valor')::numeric <> 75 then raise exception 'I8: resumo do mês errado: %', r -> 'resumo'; end if;
  -- quem foi chamada e marcou depois (pelo app, pelo link, pela assistente) também conta como "voltou"
  set local session_replication_role = replica;
  insert into public.appointments (salon_id, professional_id, service_id, client_id, date, start_time, end_time, status, price_cents, service_name, created_at)
  values (salao, prof, sv21, c1, hoje + 12, '09:07', '10:07', 'confirmado', 7500, 'x', now() + interval '1 second');
  set local session_replication_role = origin;
  r := public.retornos_do_salao(salao);
  if (r -> 'resumo' ->> 'voltaram')::int <> 2 or (r -> 'resumo' ->> 'valor')::numeric <> 150 then raise exception 'I9: quem marcou depois de chamada não contou: %', r -> 'resumo'; end if;
  if exists (select 1 from jsonb_array_elements(r -> 'chamadas') e where e ->> 'id' = a1::text) then raise exception 'I10: quem voltou continua em "Já chamadas"'; end if;
  raise notice 'I marcar a volta cria o horário confirmado, não deixa sobrepor nem marcar no passado, e a cliente passa para "Voltaram"';

  -- ---- J. a comanda: pergunta pelo serviço de menor prazo ----
  insert into public.comandas (id, salon_id, appointment_id, appointment_ids, professional_id, status) values (gen_random_uuid(), salao, a11, array[a11, a13], prof, 'fechada') returning id into ev;
  r := public.retorno_sugerir(null, ev);
  if r is null or r ->> 'origem' <> a13::text or (r ->> 'prazo')::int <> 21 then raise exception 'J1: a comanda não perguntou pelo serviço de menor prazo: %', r; end if;
  raise notice 'J comanda com dois serviços: a pergunta é sobre o de menor prazo';

  -- ---- K. o relógio da casa chama os retornos ----
  if position('retornos_enviar' in pg_get_functiondef('public.rodar_rotinas()'::regprocedure)) = 0 then raise exception 'K1: rodar_rotinas não chama os retornos'; end if;
  select has_function_privilege('authenticated', 'public.retornos_enviar(timestamp)', 'execute') or has_function_privilege('anon', 'public.retornos_do_salao(uuid)', 'execute')
      or has_function_privilege('authenticated', 'public.retornos_base(uuid)', 'execute') or has_function_privilege('authenticated', 'public.retorno_enfileirar(uuid, uuid, text, uuid)', 'execute') into tem;
  if tem then raise exception 'K2: função interna aberta para quem não devia'; end if;
  raise notice 'K rodar_rotinas chama os retornos; as funções internas não ficam abertas';
  raise notice 'tudo certo';
end $$;
rollback;
