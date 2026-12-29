-- 451: o bot dos anúncios passa a responder pelo Claude.
--
-- O contexto de cada anúncio ficou grande (até 40 mil letras, na 450) e vai inteiro para a IA a cada mensagem. O Groq
-- gratuito recusa pedidos desse tamanho; o Claude aguenta, e o texto fixo vai em cache. O padrão da configuração vira
-- 'claude', e quem ainda estava no padrão antigo ('groq', sem modelo escolhido) passa para o Claude. Quem já escolheu
-- um modelo à mão fica como está. Dá para trocar de volta em Plataforma › Guia › Publicidade › Bot do WhatsApp.
alter table public.anuncios_bot_config alter column provedor set default 'claude';
update public.anuncios_bot_config set provedor = 'claude', atualizado_em = now() where id = 1 and provedor = 'groq' and modelo is null;
