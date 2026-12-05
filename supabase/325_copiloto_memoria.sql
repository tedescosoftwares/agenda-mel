-- 325: memória comercial por conversa; não altera o status nem envia mensagens.
alter table public.abordagem_conversas add column if not exists perfil_comercial jsonb;
alter table public.abordagem_conversas add column if not exists perfil_ultimo_id bigint;
alter table public.abordagem_conversas add column if not exists perfil_atualizado_em timestamptz;
create or replace function public.abordagem_salvar_perfil(id_ uuid,ultimo_ bigint,perfil_ jsonb)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 if jsonb_typeof(perfil_) is distinct from 'object' or length(perfil_::text)>24000 then return false; end if;
 update public.abordagem_conversas c set perfil_comercial=perfil_,perfil_ultimo_id=ultimo_,perfil_atualizado_em=now()
 where c.id=id_ and (c.perfil_ultimo_id is null or c.perfil_ultimo_id<=ultimo_)
 and ultimo_=(select max(m.id) from public.abordagem_mensagens m where m.conversa_id=c.id);
 return found;
end $$;
revoke execute on function public.abordagem_salvar_perfil(uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.abordagem_salvar_perfil(uuid,bigint,jsonb) to service_role;
notify pgrst,'reload schema';
