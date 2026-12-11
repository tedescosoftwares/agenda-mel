-- 386: o link do aviso de encaixe é o endereço próprio do salão.
--
-- A mensagem que a cliente recebe quando o salão marca um horário para ela trazia sempre mimo.com.vc/v/CÓDIGO.
-- Quando o salão tem endereço próprio (nome.mimo.com.vc), passa a ir esse, que mostra o nome do salão. Os dois abrem
-- a mesma página (a do salão, já com o convite dele); quem não tem endereço próprio continua com o link pelo código.
-- O resto da função é o da 385.

create or replace function public.encaixar_cliente(prof uuid, servico uuid, dia date, inicio time without time zone, ficha uuid default null, cliente uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  salao uuid; f public.salao_clientes%rowtype; conta uuid; pf record; novo uuid; aviso text;
  c public.whatsapp_channels%rowtype; s record; tel text; nome_completo text; primeiro text; texto text; sv text; pn text;
  dias text[] := array['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  pend record; linhas text; quantos integer; link text;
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
      select name, codigo, subdominio into s from public.salons where id = salao;
      -- 386: o link é o endereço próprio do salão (nome.mimo.com.vc) quando ele tem um; senão, o convite pelo código.
      -- Os dois abrem a mesma página do salão, já com o convite dele.
      link := case when nullif(btrim(coalesce(s.subdominio, '')), '') is not null then 'https://' || lower(btrim(s.subdominio)) || '.mimo.com.vc'
                   else 'https://mimo.com.vc/v/' || s.codigo end;
      select name into sv from public.services where id = servico;
      -- 385: a mensagem espera 1 minuto na fila. Se o salão marcar outro horário para a mesma cliente nesse meio
      -- tempo, o aviso que ainda não saiu é reescrito com todos os horários e a espera recomeça: sai uma mensagem só.
      select o.id, o.criado_em into pend from public.message_outbox o
       where o.salon_id = salao and o.telefone = tel and o.kind = 'encaixe_convite' and o.status = 'na_fila' and o.tentativas = 0
         and o.criado_em > now() - interval '15 minutes'
       order by o.criado_em desc limit 1 for update;
      select string_agg(x.linha, E'\n' order by x.d, x.h), count(*) into linhas, quantos
        from (select a.date as d, a.start_time as h,
                     format('• %s, %s (%s) às %s, com %s', coalesce(v.name, 'atendimento'), to_char(a.date, 'DD/MM'), dias[extract(dow from a.date)::int + 1],
                            to_char(a.start_time, 'HH24:MI'), split_part(coalesce(p.name, 'a equipe'), ' ', 1)) as linha
                from public.appointments a
                left join public.services v on v.id = a.service_id
                left join public.professionals p on p.id = a.professional_id
               where a.salon_id = salao and a.ficha_id = f.id and a.status <> 'cancelado'
                 and (a.id = novo or (pend.id is not null and a.created_at >= pend.criado_em - interval '5 seconds'))) x;
      if coalesce(quantos, 0) <= 1 then
        texto := format(E'Oi, %s! Aqui é do %s.\n\nSeu horário está marcado: %s, %s (%s) às %s, com %s.\n\nPara ver, remarcar ou cancelar pelo celular, entre na MIMO: %s',
          primeiro, s.name, coalesce(sv, 'atendimento'), to_char(dia, 'DD/MM'), dias[extract(dow from dia)::int + 1], to_char(inicio, 'HH24:MI'), split_part(coalesce(pn, 'a equipe'), ' ', 1), link);
      else
        texto := format(E'Oi, %s! Aqui é do %s.\n\nSeus horários estão marcados:\n%s\n\nPara ver, remarcar ou cancelar pelo celular, entre na MIMO: %s',
          primeiro, s.name, linhas, link);
      end if;
      if pend.id is not null then
        update public.message_outbox set corpo = texto, appointment_id = novo, liberado_em = now() + interval '60 seconds' where id = pend.id;
      else
        insert into public.message_outbox (salon_id, professional_id, appointment_id, telefone, kind, corpo, canal, liberado_em)
        values (salao, prof, novo, tel, 'encaixe_convite', texto, c.canal, now() + interval '60 seconds');
      end if;
      aviso := case when coalesce(c.numero_proprio, false) then 'salao' else 'mimo' end;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'appointment_id', novo, 'ficha_id', f.id, 'aviso', aviso, 'nome', nome_completo);
end $function$;
revoke execute on function public.encaixar_cliente(uuid, uuid, date, time, uuid, uuid) from public, anon;
grant execute on function public.encaixar_cliente(uuid, uuid, date, time, uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('386_link_do_salao_no_encaixe.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '386: o aviso de encaixe leva o endereço próprio do salão quando ele tem um'; end $$;
