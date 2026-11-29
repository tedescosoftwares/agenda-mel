-- 285 · Quem quer contratar segue no cadastro, no próprio WhatsApp comercial (4.60)
--
-- A Lia (comercial) parava em "vou chamar alguém da equipe" e a pessoa ficava esperando. Agora, quando ela quer
-- contratar, o agente de cadastro (o onboarding da 203) assume na mesma conversa, no número comercial: faz as perguntas,
-- cria o cadastro e manda o link para criar a senha. A equipe continua sendo avisada, só que a venda não para.
-- A chave cadastro_pelo_whats desliga isso: aí volta a ser só a equipe atendendo, como antes.

alter table public.comercial_config add column if not exists cadastro_pelo_whats boolean not null default true;
comment on column public.comercial_config.cadastro_pelo_whats is 'Quem quer contratar segue no cadastro pelo WhatsApp (o agente de onboarding assume). Desligado: a Lia só chama a equipe.';

create or replace function public.comercial_cadastro_pelo_whats(ligado_ boolean)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
begin
  if not public.eh_plataforma() then raise exception 'só a plataforma configura o comercial'; end if;
  update public.comercial_config set cadastro_pelo_whats = coalesce(ligado_, true), atualizado_em = now(), atualizado_por = auth.uid() where id = 1;
  return jsonb_build_object('ok', true, 'cadastro_pelo_whats', coalesce(ligado_, true));
end;
$$;
revoke execute on function public.comercial_cadastro_pelo_whats(boolean) from public, anon;
grant execute on function public.comercial_cadastro_pelo_whats(boolean) to authenticated;

notify pgrst, 'reload schema';
