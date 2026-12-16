-- 400 · Plataforma: os códigos de entrada que saíram pelo WhatsApp, de que número, para quem e por quê (5.95.0).
--
-- O código de 6 dígitos (293 a 295) só ficava guardado embaralhado (hash), uma linha por telefone, sobrescrita a
-- cada pedido: a equipe não tinha como ver o que saiu nem ajudar quem diz "não recebi o código".
--
-- Como fica:
--   • acesso_codigos_log          uma linha por código: quando, para que número, por qual número da MIMO, como
--                                 (a MIMO enviou ou ela chamou a MIMO), por quê (entrar numa conta que já existe ou
--                                 cadastro novo), se o WhatsApp saiu, e quando foi usado
--   • o código em si fica visível por 24 horas (ele vale 10 minutos e só uma vez); depois é apagado da linha
--   • as linhas ficam 30 dias
-- Quem anota são as funções acesso (envio direto) e whatsapp-webhook (resposta a quem chamou). O acesso_codigo_conferir
-- passa a marcar o código como usado. Só a Plataforma lê.
create table if not exists public.acesso_codigos_log (
  id uuid primary key default gen_random_uuid(),
  em timestamptz not null default now(),
  telefone text not null,
  telefone_chave text not null,
  codigo text,
  canal text,
  modo text not null check (modo in ('direto', 'pedido')),
  motivo text not null check (motivo in ('entrar', 'cadastro')),
  saiu boolean not null,
  erro text,
  usado_em timestamptz
);
create index if not exists acesso_codigos_log_quando on public.acesso_codigos_log (em desc);
create index if not exists acesso_codigos_log_telefone on public.acesso_codigos_log (telefone_chave, em desc);
alter table public.acesso_codigos_log enable row level security;
revoke all on public.acesso_codigos_log from public, anon, authenticated;

-- As funções anotam o código que acabaram de gerar. Nunca falha para quem chama (o login não pode depender disto).
create or replace function public.acesso_codigo_anotar(tel text, codigo_ text, canal_ text, modo_ text, saiu_ boolean, erro_ text default null)
returns void language plpgsql security definer set search_path = public as $$
declare ch text := public.telefone_chave(tel);
begin
  if ch is null or coalesce(codigo_, '') !~ '^[0-9]{6}$' then return; end if;
  update public.acesso_codigos_log set codigo = null where codigo is not null and em < now() - interval '24 hours';
  delete from public.acesso_codigos_log where em < now() - interval '30 days';
  insert into public.acesso_codigos_log (telefone, telefone_chave, codigo, canal, modo, motivo, saiu, erro)
  values (public.telefone_e164(tel), ch, codigo_, nullif(canal_, ''), case when modo_ = 'pedido' then 'pedido' else 'direto' end,
          case when public.conta_para_entrar(tel) is not null or public.cliente_pelo_telefone(tel) is not null then 'entrar' else 'cadastro' end,
          coalesce(saiu_, false), nullif(left(coalesce(erro_, ''), 300), ''));
exception when others then
  null;
end $$;
revoke execute on function public.acesso_codigo_anotar(text, text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.acesso_codigo_anotar(text, text, text, text, boolean, text) to service_role;

-- O mesmo conferir da 293, que agora marca no registro quando o código foi usado.
create or replace function public.acesso_codigo_conferir(tel text, hash text, consumir boolean default true)
returns text language plpgsql security definer set search_path = public as $$
declare ch text := public.telefone_chave(tel); c public.acesso_codigos%rowtype;
begin
  select * into c from public.acesso_codigos where telefone_chave = ch;
  if c.telefone_chave is null then return 'sem_codigo'; end if;
  if c.expira_em < now() then return 'expirado'; end if;
  if c.tentativas >= 6 then return 'muitas'; end if;
  if c.codigo_hash <> hash then
    update public.acesso_codigos set tentativas = tentativas + 1 where telefone_chave = ch;
    return 'errado';
  end if;
  if consumir then
    delete from public.acesso_codigos where telefone_chave = ch;
    begin
      update public.acesso_codigos_log set usado_em = now()
       where id = (select l.id from public.acesso_codigos_log l where l.telefone_chave = ch and l.usado_em is null and l.em > now() - interval '15 minutes' order by l.em desc limit 1);
    exception when others then null;
    end;
  end if;
  return 'ok';
end $$;

-- A lista para a Plataforma: de que número, para quem (com o nome, se a pessoa já tem conta), por quê, e o que deu.
create or replace function public.plataforma_codigos_enviados(busca text default null, quantas integer default 100)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then coalesce((
    select jsonb_agg(to_jsonb(h) order by h.em desc)
    from (
      select l.id, l.em, l.telefone, l.modo, l.motivo, l.saiu, l.erro, l.usado_em,
             case when l.em > now() - interval '24 hours' then l.codigo end as codigo,
             l.em > now() - interval '10 minutes' and l.usado_em is null and l.saiu as valendo,
             l.canal as instancia,
             coalesce(k.rotulo, case when l.canal is not null and l.canal = public.instancia_da_casa() then 'Número da casa' end, l.canal) as de_nome,
             k.numero as de_numero,
             (select p.full_name from public.profiles p where public.telefone_chave(p.phone) = l.telefone_chave order by p.created_at limit 1) as para_nome,
             (select p.role from public.profiles p where public.telefone_chave(p.phone) = l.telefone_chave order by p.created_at limit 1) as para_papel
        from public.acesso_codigos_log l
        left join public.codigo_canais k on k.instancia = l.canal
       where nullif(regexp_replace(coalesce(busca, ''), '\D', '', 'g'), '') is null
          or l.telefone like '%' || regexp_replace(busca, '\D', '', 'g') || '%'
       order by l.em desc
       limit greatest(1, least(coalesce(quantas, 100), 300))
    ) h), '[]'::jsonb) end;
$$;
revoke execute on function public.plataforma_codigos_enviados(text, integer) from public, anon;
grant execute on function public.plataforma_codigos_enviados(text, integer) to authenticated;
notify pgrst, 'reload schema';
