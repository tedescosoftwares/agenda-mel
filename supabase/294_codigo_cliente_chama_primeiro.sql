-- 294 · O código de entrada: a cliente chama primeiro, e a saída de emergência (4.80)
--
-- O caminho principal passa a ser a cliente mandar a mensagem para a MIMO e receber o código na resposta (a MIMO só
-- responde a quem escreveu). O envio direto vira a segunda opção. E quando o envio direto falha em todos os números,
-- a cliente NOVA pode entrar sem confirmar, só naquele momento: o banco anota a falha e só libera com ela recente.

alter table public.acesso_codigos add column if not exists falhou_em timestamptz;

-- o envio direto não saiu por nenhum número: anota, para liberar a saída de emergência desse número por 15 minutos
create or replace function public.acesso_codigo_falhou(tel text)
returns void
language plpgsql
security definer set search_path = public
as $$
declare ch text := public.telefone_chave(tel);
begin
  if ch is null then return; end if;
  insert into public.acesso_codigos (telefone_chave, codigo_hash, expira_em, falhou_em)
  values (ch, 'sem-codigo', now() + interval '10 minutes', now())
  on conflict (telefone_chave) do update set falhou_em = now();
end;
$$;
revoke execute on function public.acesso_codigo_falhou(text) from public, anon, authenticated;

create or replace function public.acesso_codigo_pode_pular(tel text)
returns boolean
language sql
stable
security definer set search_path = public
as $$ select exists (select 1 from public.acesso_codigos c where c.telefone_chave = public.telefone_chave(tel) and c.falhou_em > now() - interval '15 minutes'); $$;
revoke execute on function public.acesso_codigo_pode_pular(text) from public, anon, authenticated;

-- chegou resposta por um número: ele está vivo (zera as falhas)
create or replace function public.codigo_canal_respondeu(instancia_ text)
returns void
language sql
security definer set search_path = public
as $$ update public.codigo_canais set enviados = enviados + 1, falhas_seguidas = 0, ultimo_envio = now(), ultimo_erro = null where instancia = instancia_; $$;
revoke execute on function public.codigo_canal_respondeu(text) from public, anon, authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '294: acesso_codigos.falhou_em, acesso_codigo_falhou, acesso_codigo_pode_pular, codigo_canal_respondeu'; end $$;
