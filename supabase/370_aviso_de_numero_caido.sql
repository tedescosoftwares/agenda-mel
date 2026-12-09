-- 370 · Aviso quando um número de WhatsApp da MIMO cai (do guia ou de vendas) e quando ele volta.
-- O relógio que já roda a cada 5 minutos (cutucar-ociosas.sh -> whatsapp-webhook?tarefa=ociosas) passa a perguntar à
-- Evolution o estado de cada número e a anotar aqui. Número que estava conectado e aparece fora em duas passadas
-- seguidas (10 minutos; um soluço de reconexão não conta) gera um aviso para quem é da Plataforma: sino, push e e-mail.
-- Quando volta, outro aviso. Número que nunca foi visto conectado (o que não está em uso) não avisa.

create table if not exists public.numeros_vigia (
  instancia text primary key,
  papel text not null,                 -- guia | vendas
  rotulo text,
  estado text,
  falhas integer not null default 0,   -- passadas seguidas fora do ar
  visto_aberto_em timestamptz,         -- a última vez em que foi visto conectado
  fora_desde timestamptz,
  motivo text,
  avisado boolean not null default false,
  avisado_em timestamptz,
  atualizado_em timestamptz not null default now()
);
alter table public.numeros_vigia enable row level security;

-- os números que o relógio confere: os do guia que estão ativos e os de vendas
create or replace function public.numeros_vigia_lista()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('instancia', x.instancia, 'papel', x.papel, 'rotulo', x.rotulo)), '[]'::jsonb) from (
    select distinct on (instancia) instancia, papel, rotulo from (
      select d.instancia, 'vendas' as papel, coalesce(nullif(btrim(d.rotulo), ''), 'Número de vendas') || coalesce(' (final ' || nullif(right(regexp_replace(coalesce(d.numero, ''), '\D', '', 'g'), 4), '') || ')', '') as rotulo, 1 as ordem
        from public.disparo_numeros d
      union all
      select p.instancia, 'guia', case when p.principal then 'Número principal do guia' else 'Número do guia' end || coalesce(' (final ' || nullif(right(regexp_replace(coalesce(p.numero, ''), '\D', '', 'g'), 4), '') || ')', ''), 2
        from public.guia_whats_pool() p where p.ativo and coalesce(p.instancia, '') <> ''
    ) t order by instancia, ordem
  ) x
$$;
revoke execute on function public.numeros_vigia_lista() from public, anon, authenticated;
grant execute on function public.numeros_vigia_lista() to service_role;

-- anota o que a Evolution respondeu e devolve os avisos que acabou de criar (para o relógio mandar também por WhatsApp)
create or replace function public.numeros_vigia_anotar(leituras_ jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  r record; v public.numeros_vigia; u record;
  avisos jsonb := '[]'::jsonb;
  titulo text; texto text; de_que text; hora text; por_que text;
begin
  if jsonb_typeof(leituras_) <> 'array' then return avisos; end if;
  for r in select x ->> 'instancia' as instancia, x ->> 'papel' as papel, left(x ->> 'rotulo', 80) as rotulo, x ->> 'estado' as estado, left(x ->> 'motivo', 20) as motivo
             from jsonb_array_elements(leituras_) x loop
    continue when coalesce(r.instancia, '') = '' or r.estado not in ('open', 'close', 'connecting', 'nao_existe') or r.papel not in ('guia', 'vendas');
    select * into v from public.numeros_vigia where instancia = r.instancia for update;
    if not found then
      -- primeira vez que o relógio vê este número: só anota (quem já estava fora não gera aviso atrasado)
      insert into public.numeros_vigia (instancia, papel, rotulo, estado, falhas, visto_aberto_em, fora_desde, motivo)
      values (r.instancia, r.papel, r.rotulo, r.estado, case when r.estado = 'open' then 0 else 1 end,
              case when r.estado = 'open' then now() end, case when r.estado = 'open' then null else now() end, r.motivo)
      on conflict (instancia) do nothing;
      continue;
    end if;
    de_que := case when r.papel = 'guia' then 'do guia' else 'de vendas' end;
    hora := to_char(now() at time zone 'America/Sao_Paulo', 'HH24:MI');
    if r.estado = 'open' then
      if v.avisado then
        titulo := 'WhatsApp de volta: ' || coalesce(r.rotulo, r.instancia);
        texto := 'O número ' || de_que || ' reconectou às ' || hora || coalesce('. Ficou fora desde ' || to_char(v.fora_desde at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'), '') || '.';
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
      -- avisa uma vez por queda; no máximo um aviso a cada 2 horas por número (número oscilando não vira enxurrada)
      if v.falhas >= 2 and not v.avisado and v.visto_aberto_em is not null and (v.avisado_em is null or v.avisado_em < now() - interval '2 hours') then
        por_que := case v.motivo when '401' then ' O WhatsApp encerrou a sessão deste aparelho (acontece quando a conta é restrita ou alguém desconecta pelo celular).'
                                 when '403' then ' O WhatsApp bloqueou a conta.' else '' end;
        titulo := 'WhatsApp desconectado: ' || coalesce(r.rotulo, r.instancia);
        texto := 'O número ' || de_que || ' está fora do ar desde ' || to_char(v.fora_desde at time zone 'America/Sao_Paulo', 'HH24:MI') || '.' || por_que
                 || ' Enquanto estiver fora, o que chegar nele não aparece no painel. Abra Comercial › Números para reconectar.';
        for u in select id from public.profiles where role = 'plataforma' loop
          perform public.notificar(u.id, 'numero_caiu', titulo, texto, '/plataforma/comercial', jsonb_build_object('instancia', r.instancia, 'papel', r.papel));
        end loop;
        update public.numeros_vigia set avisado = true, avisado_em = now() where instancia = r.instancia;
        avisos := avisos || jsonb_build_object('tipo', 'caiu', 'instancia', r.instancia, 'titulo', titulo, 'texto', texto);
      end if;
    end if;
  end loop;
  -- número que saiu das listas há mais de uma semana deixa de ser acompanhado
  delete from public.numeros_vigia where atualizado_em < now() - interval '7 days';
  return avisos;
end $$;
revoke execute on function public.numeros_vigia_anotar(jsonb) from public, anon, authenticated;
grant execute on function public.numeros_vigia_anotar(jsonb) to service_role;

-- a queda também vai por e-mail a quem é da Plataforma e aceita e-mail (a volta fica só no sino e no push)
insert into public.email_regras (kind, envia, chamada) values ('numero_caiu', true, 'Abrir os números')
on conflict (kind) do nothing;
