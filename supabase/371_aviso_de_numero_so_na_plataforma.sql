-- 371 · O aviso de número caído fica só dentro da Plataforma (sino) e diz por qual número o atendimento segue.
-- A 370 também mandava e-mail e deixava o push ligado; o pedido era só o aviso no painel. Sai o e-mail, o push fica
-- desligado para estes dois avisos, e o texto passa a dizer quem está atendendo no lugar:
--   guia:   "O atendimento do guia segue pelo <número>" (ou que não há outro número do guia conectado);
--   vendas: "Novas abordagens saem pelo <número>"; as conversas do número caído ficam paradas até ele voltar.
-- Para o "segue pelo" do guia valer na hora, o vigia também anota o estado no conjunto de números do guia (o mesmo
-- registro que a tela de números já faz ao abrir): a rota deixa de escolher o número caído sem esperar um envio falhar.
-- Também: numeros_vigia_situacao() diz à Plataforma quem está caído agora (a faixa no topo do painel).

delete from public.email_regras where kind = 'numero_caiu';
insert into public.push_regras (kind, envia) values ('numero_caiu', false), ('numero_voltou', false)
on conflict (kind) do update set envia = false;

create or replace function public.numeros_vigia_anotar(leituras_ jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  r record; v public.numeros_vigia; u record;
  avisos jsonb := '[]'::jsonb;
  titulo text; texto text; hora text; por_que text; outros text;
begin
  if jsonb_typeof(leituras_) <> 'array' then return avisos; end if;
  for r in select x ->> 'instancia' as instancia, x ->> 'papel' as papel, left(x ->> 'rotulo', 80) as rotulo, x ->> 'estado' as estado, left(x ->> 'motivo', 20) as motivo
             from jsonb_array_elements(leituras_) x loop
    continue when coalesce(r.instancia, '') = '' or r.estado not in ('open', 'close', 'connecting', 'nao_existe') or r.papel not in ('guia', 'vendas');
    -- o conjunto de números do guia fica sabendo na hora quem está de pé (a rota não escolhe número caído)
    if r.papel = 'guia' then
      begin perform public.guia_whats_numero_estado(r.instancia, r.estado); exception when others then null; end;
    end if;
    select * into v from public.numeros_vigia where instancia = r.instancia for update;
    if not found then
      insert into public.numeros_vigia (instancia, papel, rotulo, estado, falhas, visto_aberto_em, fora_desde, motivo)
      values (r.instancia, r.papel, r.rotulo, r.estado, case when r.estado = 'open' then 0 else 1 end,
              case when r.estado = 'open' then now() end, case when r.estado = 'open' then null else now() end, r.motivo)
      on conflict (instancia) do nothing;
      continue;
    end if;
    hora := to_char(now() at time zone 'America/Sao_Paulo', 'HH24:MI');
    if r.estado = 'open' then
      if v.avisado then
        titulo := case when r.papel = 'guia' then 'O WhatsApp do guia voltou: ' else 'O número de vendas voltou: ' end || coalesce(r.rotulo, r.instancia);
        texto := 'Reconectou às ' || hora || coalesce('. Estava fora desde ' || to_char(v.fora_desde at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'), '') || '.';
        for u in select id from public.profiles where role = 'plataforma' loop
          perform public.notificar(u.id, 'numero_voltou', titulo, texto, '/plataforma/comercial', jsonb_build_object('instancia', r.instancia, 'papel', r.papel));
        end loop;
        avisos := avisos || jsonb_build_object('tipo', 'voltou', 'instancia', r.instancia, 'titulo', titulo, 'texto', texto);
      end if;
      update public.numeros_vigia set papel = r.papel, rotulo = r.rotulo, estado = 'open', falhas = 0, visto_aberto_em = now(), fora_desde = null, motivo = null, avisado = false, atualizado_em = now()
       where instancia = r.instancia;
    else
      update public.numeros_vigia set papel = r.papel, rotulo = r.rotulo, estado = r.estado, falhas = falhas + 1, fora_desde = coalesce(fora_desde, now()), motivo = coalesce(r.motivo, motivo), atualizado_em = now()
       where instancia = r.instancia returning * into v;
      if v.falhas >= 2 and not v.avisado and v.visto_aberto_em is not null and (v.avisado_em is null or v.avisado_em < now() - interval '2 hours') then
        -- quem está de pé, do mesmo tipo, nesta mesma leitura
        select string_agg(coalesce(nullif(x ->> 'rotulo', ''), x ->> 'instancia'), ' e ' order by x ->> 'rotulo') into outros
          from jsonb_array_elements(leituras_) x
         where x ->> 'papel' = r.papel and x ->> 'estado' = 'open' and x ->> 'instancia' <> r.instancia;
        por_que := case v.motivo when '401' then ' O WhatsApp encerrou a sessão dele (pode ser restrição da conta).' when '403' then ' O WhatsApp bloqueou a conta.' else '' end;
        if r.papel = 'guia' then
          titulo := 'O WhatsApp do guia caiu: ' || coalesce(r.rotulo, r.instancia);
          texto := 'Fora do ar desde ' || to_char(v.fora_desde at time zone 'America/Sao_Paulo', 'HH24:MI') || '.' || por_que
                   || case when outros is not null then ' O atendimento do guia segue pelo ' || outros || '.'
                           else ' Nenhum outro número do guia está conectado: o guia está sem atendimento no WhatsApp.' end;
        else
          titulo := 'O número de vendas caiu: ' || coalesce(r.rotulo, r.instancia);
          texto := 'Fora do ar desde ' || to_char(v.fora_desde at time zone 'America/Sao_Paulo', 'HH24:MI') || '.' || por_que
                   || ' As conversas dele ficam paradas até ele voltar.'
                   || case when outros is not null then ' Novas abordagens saem pelo ' || outros || '.'
                           else ' Nenhum outro número de vendas está conectado.' end;
        end if;
        for u in select id from public.profiles where role = 'plataforma' loop
          perform public.notificar(u.id, 'numero_caiu', titulo, texto, '/plataforma/comercial', jsonb_build_object('instancia', r.instancia, 'papel', r.papel));
        end loop;
        update public.numeros_vigia set avisado = true, avisado_em = now() where instancia = r.instancia;
        avisos := avisos || jsonb_build_object('tipo', 'caiu', 'instancia', r.instancia, 'titulo', titulo, 'texto', texto);
      end if;
    end if;
  end loop;
  -- número que saiu das listas (removido ou desativado) deixa de ser acompanhado na hora: não fica "caído" na faixa
  delete from public.numeros_vigia nv where not exists (select 1 from jsonb_array_elements(leituras_) x where x ->> 'instancia' = nv.instancia);
  return avisos;
end $$;
revoke execute on function public.numeros_vigia_anotar(jsonb) from public, anon, authenticated;
grant execute on function public.numeros_vigia_anotar(jsonb) to service_role;

-- quem está caído agora e quem está de pé no lugar: a faixa no topo da Plataforma lê isto
create or replace function public.numeros_vigia_situacao()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when public.eh_plataforma() then coalesce((
    select jsonb_agg(jsonb_build_object('instancia', v.instancia, 'papel', v.papel, 'rotulo', v.rotulo, 'fora_desde', v.fora_desde, 'motivo', v.motivo,
             'no_lugar', (select coalesce(jsonb_agg(o.rotulo order by o.rotulo), '[]'::jsonb) from public.numeros_vigia o
                           where o.papel = v.papel and o.estado = 'open' and o.instancia <> v.instancia)) order by v.fora_desde)
      from public.numeros_vigia v
     where v.estado <> 'open' and v.falhas >= 2 and v.visto_aberto_em is not null), '[]'::jsonb) end
$$;
revoke execute on function public.numeros_vigia_situacao() from public, anon;
grant execute on function public.numeros_vigia_situacao() to authenticated, service_role;
