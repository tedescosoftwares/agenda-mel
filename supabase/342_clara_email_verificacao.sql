-- Verificação de e-mail para contas de implantação com identidade técnica.
-- Somente a Edge Function, via service_role, acessa os desafios.
create table if not exists public.clara_email_verificacao (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  codigo_hash text not null,
  expira_em timestamptz not null,
  tentativas integer not null default 0 check (tentativas between 0 and 5),
  criado_em timestamptz not null default now()
);
alter table public.clara_email_verificacao enable row level security;
revoke all on public.clara_email_verificacao from public, anon, authenticated;
grant select,insert,update,delete on public.clara_email_verificacao to service_role;

-- Consumir sob bloqueio: limite de erros e uso único mesmo com chamadas concorrentes.
create or replace function public.clara_email_consumir(conta_ uuid, hash_ text)
returns text language plpgsql security invoker set search_path='' as $$
declare v public.clara_email_verificacao%rowtype;
begin
 select * into v from public.clara_email_verificacao where user_id=conta_ for update;
 if not found then return null; end if;
 if v.expira_em<=now() or v.tentativas>=5 then
   delete from public.clara_email_verificacao where user_id=conta_;
   return null;
 end if;
 if v.codigo_hash is distinct from hash_ then
   update public.clara_email_verificacao set tentativas=tentativas+1 where user_id=conta_;
   return null;
 end if;
 delete from public.clara_email_verificacao where user_id=conta_;
 return v.email;
end $$;
revoke all on function public.clara_email_consumir(uuid,text) from public,anon,authenticated;
grant execute on function public.clara_email_consumir(uuid,text) to service_role;
notify pgrst,'reload schema';
