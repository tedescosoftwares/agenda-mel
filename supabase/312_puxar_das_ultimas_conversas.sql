-- 312 · Números que a assistente não responde: puxar das últimas conversas (5.17)
--
-- Em vez de digitar o número, a dona abre a lista de quem conversou com a assistente nos últimos dias e marca quem
-- ela não deve mais responder (a família, um fornecedor, uma amiga).
--
--   assistente_ultimas_conversas(salao, quantas)   um número por linha, do mais recente para o mais antigo: telefone,
--                                                  nome (quando é cliente cadastrada) e quando escreveu por último
--   assistente_sem_resposta_salvar_varios(salao, itens)   grava vários de uma vez; itens = [{ telefone, nome }]
--
-- A lista segue a regra da 308: o salão só enxerga as conversas que o sistema tratou (a assistente respondeu ou a
-- mensagem virou uma ação). Não devolve o texto de nenhuma mensagem, só quem e quando. Quem já está fora (a lista
-- do salão ou a equipe) não aparece.

create or replace function public.assistente_ultimas_conversas(salao uuid, quantas integer default 30)
returns jsonb
language plpgsql
stable security definer set search_path = public
as $$
begin
  if not (public.is_admin_do_salao(salao) or public.eh_plataforma()) then raise exception 'Só quem manda no salão vê isso.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('telefone', c.telefone, 'nome', c.nome, 'quando', c.quando) order by c.quando desc)
    from (
      select u.telefone, u.quando, (select nullif(btrim(pf.full_name), '') from public.profiles pf where pf.id = u.client_id) as nome
      from (
        select distinct on (public.telefone_chave(i.telefone)) i.telefone, i.recebido_em as quando, i.client_id
        from public.whatsapp_inbox i
        where i.salon_id = salao
          and i.recebido_em > now() - interval '60 days'
          and public.telefone_chave(i.telefone) is not null
          and (
            i.acao in ('confirmado', 'cancelado', 'remarcado', 'sair', 'quer_agendar', 'conversa_encerrada')
            or i.acao like 'aceite%' or i.acao like 'bot%'
            or i.via = 'ia'
            or exists (
              select 1 from public.message_outbox r
               where r.salon_id = salao and r.telefone = i.telefone and r.kind in ('agente', 'resposta_do_bot')
                 and r.criado_em >= i.recebido_em and r.criado_em < i.recebido_em + interval '2 hours')
          )
        order by public.telefone_chave(i.telefone), i.recebido_em desc
      ) u
      where not public.numero_sem_resposta(salao, u.telefone)
      order by u.quando desc
      limit greatest(1, least(coalesce(quantas, 30), 60))
    ) c), '[]'::jsonb);
end;
$$;
revoke execute on function public.assistente_ultimas_conversas(uuid, integer) from public, anon;
grant execute on function public.assistente_ultimas_conversas(uuid, integer) to authenticated;

create or replace function public.assistente_sem_resposta_salvar_varios(salao uuid, itens jsonb)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare it jsonb; e164 text; n int := 0;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Só quem manda no salão muda isso.'; end if;
  if jsonb_typeof(itens) is distinct from 'array' then raise exception 'Escolha pelo menos um número.'; end if;
  for it in select * from jsonb_array_elements(itens) loop
    exit when n >= 60;
    e164 := public.telefone_e164(it->>'telefone');
    continue when e164 is null;
    insert into public.assistente_nao_responder (salon_id, telefone, nome)
    values (salao, e164, nullif(btrim(coalesce(it->>'nome', '')), ''))
    on conflict (salon_id, telefone) do update set nome = coalesce(excluded.nome, public.assistente_nao_responder.nome);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Escolha pelo menos um número.'; end if;
  return public.assistente_sem_resposta(salao);
end;
$$;
revoke execute on function public.assistente_sem_resposta_salvar_varios(uuid, jsonb) from public, anon;
grant execute on function public.assistente_sem_resposta_salvar_varios(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '312: assistente_ultimas_conversas e assistente_sem_resposta_salvar_varios'; end $$;
