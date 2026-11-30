-- 295 · O pedido do código vai escrito na mensagem (4.81)
--
-- Quando a cliente chama a MIMO para receber o código, a mensagem pronta leva o número do pedido ("Pedido: K7Q2M").
-- É por ele que o número da MIMO sabe do que se trata: mensagem sem pedido não recebe código (segue para o
-- atendimento normal daquele número), e o pedido só vale para o WhatsApp que foi digitado na tela.

alter table public.acesso_codigos add column if not exists pedido text;

create or replace function public.acesso_codigo_pedido(tel text, pedido_ text)
returns void
language sql
security definer set search_path = public
as $$ update public.acesso_codigos set pedido = upper(btrim(pedido_)) where telefone_chave = public.telefone_chave(tel); $$;
revoke execute on function public.acesso_codigo_pedido(text, text) from public, anon, authenticated;

-- o pedido existe, está na validade e é do número que mandou a mensagem? 'ok' | 'outro_numero' | 'nao_vale'
create or replace function public.acesso_codigo_do_pedido(pedido_ text, tel text)
returns text
language sql
stable
security definer set search_path = public
as $$
  select case
    when exists (select 1 from public.acesso_codigos c where c.pedido = upper(btrim(pedido_)) and c.telefone_chave = public.telefone_chave(tel) and c.enviado_em > now() - interval '20 minutes') then 'ok'
    when exists (select 1 from public.acesso_codigos c where c.pedido = upper(btrim(pedido_)) and c.enviado_em > now() - interval '20 minutes') then 'outro_numero'
    else 'nao_vale' end;
$$;
revoke execute on function public.acesso_codigo_do_pedido(text, text) from public, anon, authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '295: acesso_codigos.pedido, acesso_codigo_pedido, acesso_codigo_do_pedido'; end $$;
