// 5.71.0 (383): a MIMO anota o identificador de toda mensagem que ela mesma manda pelos números de vendas.
// Com isso o banco sabe que uma mensagem nossa que não está nessa lista foi escrita por fora (WhatsApp Web ou celular),
// e a conversa mostra "Feita pelo WhatsApp Web". É melhor-esforço: se a anotação falhar, o envio não é afetado.
export const ehNumeroDeVendas = (instancia: string | null | undefined) => /^mimo-disparo(-[a-z0-9]{1,20})?$/.test(String(instancia ?? ''))

export async function registrarEnvioDaApi(instancia: string | null | undefined, id: string | null | undefined): Promise<void> {
  if (!id || !ehNumeroDeVendas(instancia)) return
  const url = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, ''), chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !chave) return
  try {
    await fetch(`${url}/rest/v1/rpc/whats_api_envio`, {
      method: 'POST', signal: AbortSignal.timeout(2500),
      headers: { 'Content-Type': 'application/json', apikey: chave, Authorization: `Bearer ${chave}` },
      body: JSON.stringify({ instancia_: instancia, msg_: id }),
    }).then((r) => r.body?.cancel())
  } catch { /* melhor-esforço */ }
}
