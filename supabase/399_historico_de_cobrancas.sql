-- 399 · Plataforma: o que saiu de cobrança, para quem, e o código do Pix de cada uma (5.94.0).
--
-- Junta as duas origens numa lista só, da mais recente para a mais antiga:
--   • à mão        cobrancas_avisos (397): a cobrança disparada pela Plataforma, com ou sem Pix
--   • automático   cobranca_whats_fila (398): os avisos da rotina das assinaturas que foram para o WhatsApp
-- Cada linha diz o salão, a dona, o final do telefone, se saiu, de que número, o texto (quando guardado), o código
-- do Pix (copia e cola) e como está esse Pix agora (aguardando, pago, cancelado). Só a Plataforma lê.
-- A cobrança à mão passa a guardar o texto que saiu (a 397 anotava só que saiu).
alter table public.cobrancas_avisos add column if not exists texto text;

drop function if exists public.plataforma_cobranca_registrar(uuid, boolean, uuid, text, text, text);
create or replace function public.plataforma_cobranca_registrar(salao uuid, com_pix_ boolean, cobranca uuid, whatsapp_ text, erro_ text, remetente_ text, texto_ text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s public.salons%rowtype;
  novo uuid;
  valor text;
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  select * into s from public.salons where id = salao;
  if not found then raise exception 'Salão não encontrado.'; end if;
  if public.fase_de_cobranca(salao) not in ('vencido', 'pausado') then raise exception 'Este salão não está vencido.'; end if;
  if whatsapp_ not in ('enviado', 'falhou', 'sem_telefone') then raise exception 'Resultado desconhecido.'; end if;
  insert into public.cobrancas_avisos (salon_id, com_pix, cobranca_id, whatsapp, erro, remetente, enviado_por, texto)
  values (salao, coalesce(com_pix_, false), cobranca, whatsapp_, nullif(left(coalesce(erro_, ''), 300), ''), nullif(remetente_, ''), auth.uid(), nullif(left(coalesce(texto_, ''), 2000), ''))
  returning id into novo;
  if s.owner_id is not null then
    valor := public.reais((public.mensalidade_do_salao(salao) ->> 'total_cents')::int);
    perform public.notificar(s.owner_id, 'cobranca_lembrete', 'Sua mensalidade está em aberto',
      format('%s: a mensalidade de %s está em aberto. %s', s.name, valor,
        case when com_pix_ then 'O Pix já está pronto em Plano e mensalidade.' else 'Pague por Pix em Plano e mensalidade para a agenda voltar ao normal.' end),
      '/admin/assinatura', jsonb_build_object('salon_id', salao));
  end if;
  return novo;
end $$;
revoke execute on function public.plataforma_cobranca_registrar(uuid, boolean, uuid, text, text, text, text) from public, anon;
grant execute on function public.plataforma_cobranca_registrar(uuid, boolean, uuid, text, text, text, text) to authenticated;

create or replace function public.plataforma_cobranca_historico(salao uuid default null, quantas integer default 100)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then coalesce((
    select jsonb_agg(to_jsonb(h) order by h.em desc)
    from (
      select x.*, s.name as salao, (select p.full_name from public.profiles p where p.id = s.owner_id) as dona,
             k.total_cents as valor_cents, k.status as pix_status, k.vencimento as pix_vencimento, k.pago_em as pix_pago_em
      from (
        -- à mão
        select v.id::text as id, 'manual'::text as origem, v.em, v.salon_id,
               case when v.com_pix then 'com_pix' else 'sem_pix' end as tipo,
               v.whatsapp as status, v.erro, v.remetente, right(public.telefone_de_cobranca(v.salon_id), 4) as telefone_final,
               v.texto,
               case when v.com_pix then (select c.copia_cola from public.cobrancas_mimo c where c.id = v.cobranca_id) end as codigo,
               v.cobranca_id,
               (select p.full_name from public.profiles p where p.id = v.enviado_por) as enviado_por
          from public.cobrancas_avisos v
         where salao is null or v.salon_id = salao
        union all
        -- automático: o texto e o código (quando há) viram uma linha só, pelo aviso que os gerou
        select min(f.id::text), 'automatico', min(f.criado_em), f.salon_id,
               min(f.kind) filter (where f.kind <> 'cobranca_pix_codigo'),
               coalesce(min(f.status) filter (where f.kind <> 'cobranca_pix_codigo'), min(f.status)),
               coalesce(max(f.erro) filter (where f.kind <> 'cobranca_pix_codigo'), max(f.erro)),
               max(f.remetente), right(max(f.telefone), 4),
               max(f.corpo) filter (where f.kind <> 'cobranca_pix_codigo'),
               max(f.corpo) filter (where f.kind = 'cobranca_pix_codigo'),
               (select nullif(n.data ->> 'cobranca', '')::uuid from public.notifications n where n.id = f.notification_id),
               null::text
          from public.cobranca_whats_fila f
         where salao is null or f.salon_id = salao
         group by f.salon_id, coalesce(f.notification_id, f.id), f.notification_id
      ) x
      join public.salons s on s.id = x.salon_id
      left join public.cobrancas_mimo k on k.id = x.cobranca_id
      order by x.em desc
      limit greatest(1, least(coalesce(quantas, 100), 300))
    ) h), '[]'::jsonb) end;
$$;
revoke execute on function public.plataforma_cobranca_historico(uuid, integer) from public, anon;
grant execute on function public.plataforma_cobranca_historico(uuid, integer) to authenticated;
notify pgrst, 'reload schema';
