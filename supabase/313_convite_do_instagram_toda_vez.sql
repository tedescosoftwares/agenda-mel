-- 313 · O convite do Instagram da MIMO no guia volta em todo toque de saída, até a pessoa seguir (5.18)
--
-- A regra nova mora no app: o convite abre antes de WhatsApp, Ligar, Como chegar, Instagram do salão, site e
-- Compartilhar, e de novo quando a pessoa vai sair da página. Aqui só acerta a configuração já salva
-- (config_publica.guia_instagram, JSON): "de quantos em quantos dias ele volta" passa a 0, que é "toda vez, até
-- tocar em Seguir". Quem nunca salvou o convite na Plataforma já pega o padrão novo do app (0).
-- Na Plataforma › Guia › Instagram continua dando para escolher outro intervalo depois.

do $$
declare atual text; novo jsonb;
begin
  select valor into atual from public.config_publica where chave = 'guia_instagram';
  if atual is null then raise notice '313: convite ainda não salvo na Plataforma; vale o padrão do app (toda vez)'; return; end if;
  begin
    novo := atual::jsonb;
  exception when others then
    raise notice '313: guia_instagram não é um JSON válido; nada foi mudado'; return;
  end;
  if jsonb_typeof(novo) is distinct from 'object' then raise notice '313: guia_instagram não é um objeto; nada foi mudado'; return; end if;
  update public.config_publica set valor = jsonb_set(novo, '{dias}', '0'::jsonb)::text, atualizado_em = now() where chave = 'guia_instagram';
  raise notice '313: convite do Instagram passa a aparecer toda vez, até a pessoa seguir';
end $$;
