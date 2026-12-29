-- 448: o bloqueio de acesso sai sozinho quando o pagamento cai.
--
-- A 447 deixou o bloqueio manual nos dois sentidos. Agora, quando uma cobrança da mensalidade do salão vira "pago"
-- (o Pix ou o cartão confirmados pelo webhook, ou a baixa que a equipe dá na Plataforma), o salão é desbloqueado na
-- mesma hora, e o histórico guarda que foi o pagamento. Bloquear continua sendo só na mão; desbloquear na mão também
-- continua valendo.

create or replace function public.destravar_ao_pagar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pago' and (tg_op = 'INSERT' or old.status is distinct from 'pago') then
    update public.salons set travado_em = null, travado_recado = null, travado_por = null where id = new.salon_id and travado_em is not null;
    if found then
      insert into public.salao_travas (salon_id, acao, recado, por) values (new.salon_id, 'destravou', 'Liberado sozinho: o pagamento da mensalidade caiu.', null);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists zz_destravar_ao_pagar on public.cobrancas_mimo;
create trigger zz_destravar_ao_pagar after insert or update of status on public.cobrancas_mimo
  for each row execute function public.destravar_ao_pagar();

-- o histórico em ordem certa mesmo quando duas ações caem no mesmo instante (desempata pelo id)
create or replace function public.plataforma_travas(salao_ uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  return jsonb_build_object(
    'travados', coalesce((select jsonb_agg(jsonb_build_object('salon_id', s.id, 'salao', s.name, 'desde', s.travado_em, 'recado', s.travado_recado,
                                     'por', (select p.full_name from public.profiles p where p.id = s.travado_por)) order by s.travado_em desc)
                            from public.salons s where s.travado_em is not null), '[]'::jsonb),
    'historico', case when salao_ is null then null else coalesce((select jsonb_agg(jsonb_build_object('acao', t.acao, 'recado', t.recado, 'em', t.em,
                                     'por', (select p.full_name from public.profiles p where p.id = t.por)) order by t.em desc, t.id desc)
                            from (select * from public.salao_travas where salon_id = salao_ order by em desc, id desc limit 30) t), '[]'::jsonb) end);
end;
$$;
