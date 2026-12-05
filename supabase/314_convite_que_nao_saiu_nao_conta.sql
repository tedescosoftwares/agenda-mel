-- 314 · Convite por WhatsApp que não saiu não gasta o limite (5.19.6)
--
-- O limite do convite da profissional (277: 3 por dia por número, 20 por hora por salão; e na função `acesso`,
-- 3 por hora por profissional) era contado ANTES do envio. Quando a mensagem não saía (número da MIMO sem
-- definir, instância desconectada), a tentativa ficava contada do mesmo jeito: depois de 3 cliques o painel
-- dizia "Esse número já recebeu 3 convites hoje" para um número que não recebeu nenhum.
--
--   1. acesso_convite_devolver(prof): devolve a última tentativa de cada limite; a função `acesso` chama
--      quando o envio falha. Só o service_role executa.
--   2. Limpa, uma vez, as tentativas de convite por WhatsApp do último dia: quem ficou preso por envio que
--      não saiu volta a poder mandar agora, sem esperar até amanhã.

create or replace function public.acesso_convite_devolver(prof uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
declare p public.professionals%rowtype; k text;
begin
  select * into p from public.professionals where id = prof;
  if p.id is null then return; end if;
  foreach k in array array[
    'convite_num:' || coalesce(public.telefone_chave(p.phone), p.phone),
    'convite_salao:' || p.salon_id::text,
    'convite_whats:' || p.id::text
  ] loop
    delete from public.acesso_tentativas t
     where t.ctid = (select x.ctid from public.acesso_tentativas x where x.chave = k order by x.quando desc limit 1);
  end loop;
end;
$$;
revoke execute on function public.acesso_convite_devolver(uuid) from public, anon, authenticated;

delete from public.acesso_tentativas
 where (chave like 'convite_num:%' or chave like 'convite_whats:%')
   and quando > now() - interval '1 day';

do $$ begin raise notice '314: acesso_convite_devolver criada; tentativas de convite por WhatsApp do último dia limpas.'; end $$;
