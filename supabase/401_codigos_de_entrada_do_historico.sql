-- 401 · Os códigos de entrada que já tinham saído também aparecem (5.96.0).
--
-- A 400 começou a anotar os códigos dali em diante e escondia o código depois de 24 horas. Só que os que saíram
-- ANTES existem: a Evolution guarda as mensagens enviadas por 90 dias (limpar-mensagens.sh), e o código está no texto
-- ("Seu código da MIMO: *123456*"). Esta migração deixa a Plataforma trazer esses para a mesma lista.
--
--   • origem      'registro' (anotado na hora, pela 400) ou 'historico' (recuperado das mensagens da Evolution)
--   • o código não é mais apagado em 24 horas: fica na linha enquanto ela existir (um código vencido não abre nada)
--   • as linhas ficam 90 dias, o mesmo prazo das mensagens na Evolution
--   • para o que veio do histórico não há registro de uso (isso só passou a ser anotado na 400): a tela diz isso
alter table public.acesso_codigos_log add column if not exists origem text not null default 'registro';
alter table public.acesso_codigos_log drop constraint if exists acesso_codigos_log_origem_check;
alter table public.acesso_codigos_log add constraint acesso_codigos_log_origem_check check (origem in ('registro', 'historico'));
alter table public.acesso_codigos_log add column if not exists mensagem_id text;
create unique index if not exists acesso_codigos_log_mensagem on public.acesso_codigos_log (mensagem_id) where mensagem_id is not null;

-- a anotação da 400, sem apagar o código em 24 horas e guardando as linhas por 90 dias
create or replace function public.acesso_codigo_anotar(tel text, codigo_ text, canal_ text, modo_ text, saiu_ boolean, erro_ text default null)
returns void language plpgsql security definer set search_path = public as $$
declare ch text := public.telefone_chave(tel);
begin
  if ch is null or coalesce(codigo_, '') !~ '^[0-9]{6}$' then return; end if;
  delete from public.acesso_codigos_log where em < now() - interval '90 days';
  insert into public.acesso_codigos_log (telefone, telefone_chave, codigo, canal, modo, motivo, saiu, erro)
  values (public.telefone_e164(tel), ch, codigo_, nullif(canal_, ''), case when modo_ = 'pedido' then 'pedido' else 'direto' end,
          case when public.conta_para_entrar(tel) is not null or public.cliente_pelo_telefone(tel) is not null then 'entrar' else 'cadastro' end,
          coalesce(saiu_, false), nullif(left(coalesce(erro_, ''), 300), ''));
exception when others then
  null;
end $$;

-- Traz os códigos achados nas mensagens que a Evolution guarda. linhas: [{ id, telefone, codigo, em, instancia, modo }].
-- Não repete: nem a mesma mensagem, nem um código que a 400 já tinha anotado na hora. O motivo é deduzido de quando a
-- conta com aquele número foi criada: se já existia antes do código, era para entrar; senão, era cadastro novo.
create or replace function public.acesso_codigos_importar(linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  x jsonb; ch text; quando timestamptz; n integer := 0; feito integer;
begin
  if not (public.eh_plataforma() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Só a Plataforma.'; end if;
  for x in select * from jsonb_array_elements(coalesce(linhas, '[]'::jsonb)) loop
    begin
      ch := public.telefone_chave(x ->> 'telefone');
      quando := (x ->> 'em')::timestamptz;
      if ch is null or coalesce(x ->> 'codigo', '') !~ '^[0-9]{6}$' or coalesce(x ->> 'id', '') = '' or quando is null
         or quando > now() + interval '5 minutes' or quando < now() - interval '90 days' then continue; end if;
      if exists (select 1 from public.acesso_codigos_log l where l.mensagem_id = x ->> 'id')
         or exists (select 1 from public.acesso_codigos_log l where l.telefone_chave = ch and l.codigo = x ->> 'codigo' and l.em between quando - interval '3 minutes' and quando + interval '3 minutes') then
        continue;
      end if;
      insert into public.acesso_codigos_log (em, telefone, telefone_chave, codigo, canal, modo, motivo, saiu, origem, mensagem_id)
      values (quando, public.telefone_e164(x ->> 'telefone'), ch, x ->> 'codigo', nullif(x ->> 'instancia', ''),
              case when x ->> 'modo' = 'pedido' then 'pedido' else 'direto' end,
              case when exists (select 1 from public.profiles p where public.telefone_chave(p.phone) = ch and p.created_at <= quando) then 'entrar' else 'cadastro' end,
              true, 'historico', x ->> 'id')
      on conflict do nothing;
      get diagnostics feito = row_count;
      n := n + feito;
    exception when others then null;   -- uma linha estranha não derruba as outras
    end;
  end loop;
  return n;
end $$;
revoke execute on function public.acesso_codigos_importar(jsonb) from public, anon;
grant execute on function public.acesso_codigos_importar(jsonb) to authenticated, service_role;

-- a lista: o código aparece sempre; 'valendo' só existe para o que foi anotado na hora
create or replace function public.plataforma_codigos_enviados(busca text default null, quantas integer default 100)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then coalesce((
    select jsonb_agg(to_jsonb(h) order by h.em desc)
    from (
      select l.id, l.em, l.telefone, l.modo, l.motivo, l.saiu, l.erro, l.usado_em, l.origem, l.codigo,
             l.origem = 'registro' and l.em > now() - interval '10 minutes' and l.usado_em is null and l.saiu as valendo,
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
       limit greatest(1, least(coalesce(quantas, 100), 500))
    ) h), '[]'::jsonb) end;
$$;
notify pgrst, 'reload schema';
