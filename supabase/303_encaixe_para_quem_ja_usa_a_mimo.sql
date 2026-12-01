-- 303 · Encaixe para quem já usa a MIMO em outro salão (5.1)
--
-- Na 302, um WhatsApp que já era de uma conta da MIMO não ligada ao salão virava "cliente nova" e recebia o convite
-- para se cadastrar, o que não faz sentido: ela já tem cadastro. Agora, quando o salão encaixa um número que já é
-- de uma cliente da MIMO:
--   ela passa a ser cliente deste salão também (entra em Clientes, com a origem "por encaixe");
--   a conta e o acesso dela não mudam em nada;
--   o horário entra para a conta dela e ela recebe o aviso de sempre de "marcaram um horário para você" (270),
--   que fala só do atendimento. Nenhum convite de cadastro.
-- Só vale para conta de cliente; número de dona ou de profissional continua sendo uma ficha comum do salão.

create or replace function public.conta_mimo_pelo_fone(fone text)
returns uuid language sql stable security definer set search_path = public as $$
  select p.id from public.profiles p
   where public.telefone_chave(fone) is not null and p.phone_chave = public.telefone_chave(fone) and p.role = 'cliente'
   order by p.created_at limit 1
$$;
revoke execute on function public.conta_mimo_pelo_fone(text) from public, anon, authenticated;

create or replace function public.salao_cliente_cadastrar(salao uuid, nome_ text, sobrenome_ text, telefone_ text default null, sem_whatsapp_ boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  n text := btrim(coalesce(nome_, '')); s text := btrim(coalesce(sobrenome_, ''));
  fone text := nullif(regexp_replace(coalesce(telefone_, ''), '\D', '', 'g'), '');
  chave text; f public.salao_clientes%rowtype; conta uuid;
begin
  if public.atende_no_salao(salao) is not true then raise exception 'Sem permissão.'; end if;
  if length(n) < 2 or length(s) < 2 then return jsonb_build_object('ok', false, 'motivo', 'Digite o nome e o sobrenome da cliente.'); end if;
  if coalesce(sem_whatsapp_, false) then fone := null; end if;
  chave := public.telefone_chave(fone);
  if not coalesce(sem_whatsapp_, false) and (chave is null or length(public.telefone_e164(fone)) < 12) then
    return jsonb_build_object('ok', false, 'motivo', 'Confira o WhatsApp: DDD e número. Se ela não tem ou não quis informar, marque a opção de baixo.');
  end if;
  if chave is not null then
    select * into f from public.salao_clientes where salon_id = salao and telefone_chave = chave;
    if found then
      return jsonb_build_object('ok', true, 'ja_existia', true, 'ficha_id', f.id, 'client_id', public.conta_da_ficha(f),
        'nome', btrim(f.nome || ' ' || coalesce(f.sobrenome, '')), 'telefone', f.telefone, 'sem_whatsapp', false);
    end if;
    -- já é cliente com conta ligada a este salão: a ficha nasce apontando para a conta
    select p.id into conta from public.profiles p join public.vinculos v on v.client_id = p.id
     where p.phone_chave = chave and v.salon_id = salao and v.saiu_em is null limit 1;
    if conta is not null then select * into f from public.salao_clientes where salon_id = salao and client_id = conta; end if;
    if f.id is not null then
      update public.salao_clientes set telefone = coalesce(telefone, fone), atualizado_em = now() where id = f.id;
      return jsonb_build_object('ok', true, 'ja_existia', true, 'ficha_id', f.id, 'client_id', conta, 'nome', btrim(f.nome || ' ' || coalesce(f.sobrenome, '')), 'telefone', fone, 'sem_whatsapp', false);
    end if;
  end if;
  insert into public.salao_clientes (salon_id, client_id, nome, sobrenome, telefone, sem_whatsapp, criado_por)
  values (salao, conta, n, s, fone, fone is null, auth.uid())
  returning * into f;
  -- 303: `usa_mimo`: o número já é de uma cliente da MIMO (daqui ou de outro salão): ela não recebe convite, só o aviso do horário
  return jsonb_build_object('ok', true, 'ja_existia', false, 'ficha_id', f.id, 'client_id', conta, 'nome', n || ' ' || s, 'telefone', fone, 'sem_whatsapp', fone is null,
    'usa_mimo', conta is not null or public.conta_mimo_pelo_fone(fone) is not null);
end $$;
revoke execute on function public.salao_cliente_cadastrar(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.salao_cliente_cadastrar(uuid, text, text, text, boolean) to authenticated;

create or replace function public.encaixar_cliente(prof uuid, servico uuid, dia date, inicio time, ficha uuid default null, cliente uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  salao uuid; f public.salao_clientes%rowtype; conta uuid; pf record; novo uuid; aviso text;
  c public.whatsapp_channels%rowtype; s record; tel text; nome_completo text; primeiro text; texto text; sv text; pn text;
  dias text[] := array['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
begin
  select salon_id, name into salao, pn from public.professionals where id = prof;
  if salao is null then raise exception 'Profissional não encontrada'; end if;
  if public.atende_no_salao(salao) is not true then raise exception 'Só a profissional ou o salão podem encaixar'; end if;

  if ficha is not null then
    select * into f from public.salao_clientes where id = ficha and salon_id = salao;
    if not found then raise exception 'Cliente não encontrada neste salão.'; end if;
  elsif cliente is not null then
    if not exists (select 1 from public.vinculos v where v.client_id = cliente and v.salon_id = salao and v.saiu_em is null) then raise exception 'Essa cliente não está ligada a este salão.'; end if;
    select * into f from public.salao_clientes where salon_id = salao and client_id = cliente;
    if not found then
      select full_name, phone into pf from public.profiles where id = cliente;
      -- a ficha nasce com o que a conta tem; se o WhatsApp dela já está numa ficha antiga, é essa que vale
      select * into f from public.salao_clientes where salon_id = salao and telefone_chave is not null and telefone_chave = public.telefone_chave(pf.phone);
      if found then update public.salao_clientes set client_id = cliente, atualizado_em = now() where id = f.id returning * into f;
      else
        insert into public.salao_clientes (salon_id, client_id, nome, sobrenome, telefone, criado_por)
        values (salao, cliente, coalesce(nullif(split_part(btrim(coalesce(pf.full_name, '')), ' ', 1), ''), 'Cliente'),
                nullif(btrim(substr(btrim(coalesce(pf.full_name, '')), length(split_part(btrim(coalesce(pf.full_name, '')), ' ', 1)) + 1)), ''),
                nullif(regexp_replace(coalesce(pf.phone, ''), '\D', '', 'g'), ''), auth.uid())
        returning * into f;
      end if;
    end if;
  else
    raise exception 'Diga para qual cliente é o encaixe.';
  end if;

  conta := public.conta_da_ficha(f);
  -- 303: o WhatsApp já é de uma cliente da MIMO (de outro salão): ela passa a ser cliente deste também. A conta e o
  -- acesso dela não mudam; o horário entra para a conta e ela recebe o aviso de sempre, só sobre o atendimento.
  if conta is null then
    conta := public.conta_mimo_pelo_fone(f.telefone);
    if conta is not null then perform public.vincular_interno(conta, salao, prof, 'encaixe'); end if;
  end if;
  if conta is not null and f.client_id is null then update public.salao_clientes set client_id = conta where id = f.id; end if;
  nome_completo := btrim(f.nome || ' ' || coalesce(f.sobrenome, ''));
  primeiro := split_part(btrim(f.nome), ' ', 1);

  novo := public.encaixar_atendimento(prof, servico, dia, inicio, nome_completo, f.telefone, conta);
  update public.appointments set ficha_id = f.id where id = novo;

  tel := public.telefone_e164(f.telefone);
  if conta is not null then aviso := 'tem_conta';
  elsif tel is null then aviso := 'sem_numero';
  else
    select * into c from public.whatsapp_channels where salon_id = salao;
    if not found or not c.ativo or c.canal not in ('evolution', 'cloud') then aviso := 'sem_canal';
    else
      select name, codigo into s from public.salons where id = salao;
      select name into sv from public.services where id = servico;
      texto := format(E'Oi, %s! Aqui é do %s.\n\nSeu horário está marcado: %s, %s (%s) às %s, com %s.\n\nPara ver, remarcar ou cancelar pelo celular, entre na MIMO: https://mimo.com.vc/v/%s',
        primeiro, s.name, coalesce(sv, 'atendimento'), to_char(dia, 'DD/MM'), dias[extract(dow from dia)::int + 1], to_char(inicio, 'HH24:MI'), split_part(coalesce(pn, 'a equipe'), ' ', 1), s.codigo);
      insert into public.message_outbox (salon_id, professional_id, appointment_id, telefone, kind, corpo, canal, liberado_em)
      values (salao, prof, novo, tel, 'encaixe_convite', texto, c.canal, now());
      begin perform public.chutar_agora(); exception when others then null; end;
      aviso := case when coalesce(c.numero_proprio, false) then 'salao' else 'mimo' end;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'appointment_id', novo, 'ficha_id', f.id, 'aviso', aviso, 'nome', nome_completo);
end $$;
revoke execute on function public.encaixar_cliente(uuid, uuid, date, time, uuid, uuid) from public, anon;
grant execute on function public.encaixar_cliente(uuid, uuid, date, time, uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '303: encaixar número que já é de uma cliente da MIMO liga a conta ao salão, sem convite de cadastro'; end $$;
