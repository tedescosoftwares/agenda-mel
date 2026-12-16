// node --experimental-strip-types supabase/functions/_shared/sinal_pix.teste.ts
import assert from 'node:assert/strict'
import { chaveLimpa, titularConfere, corpoDoSaque, situacaoDoSaque, semConsulta, bancoDaChave } from './sinal_pix.ts'

let n = 0
const t = (nome: string, f: () => void) => { f(); n++; console.log('ok', nome) }
const CPF = '11144477735', CNPJ = '11222333000181'

t('chave limpa: cada tipo no formato do Asaas', () => {
  assert.equal(chaveLimpa('CPF', '111.444.777-35'), CPF)
  assert.equal(chaveLimpa('CNPJ', '11.222.333/0001-81'), CNPJ)
  assert.equal(chaveLimpa('PHONE', '+55 (13) 99999-0101'), '13999990101')
  assert.equal(chaveLimpa('PHONE', '13 99999-0101'), '13999990101')
  assert.equal(chaveLimpa('EMAIL', '  Salao@Exemplo.com '), 'salao@exemplo.com')
  assert.equal(chaveLimpa('EVP', '123E4567-E89B-12D3-A456-426614174000'), '123e4567-e89b-12d3-a456-426614174000')
})
t('chave limpa: o que não tem cara de chave é recusado', () => {
  for (const [tipo, c] of [['CPF', '123'], ['CNPJ', CPF], ['PHONE', '99999-0101'], ['EMAIL', 'semarroba'], ['EVP', 'abc'], ['OUTRO', CPF], ['CPF', null]] as [string, unknown][]) assert.equal(chaveLimpa(tipo, c), null)
})
t('chave que é o próprio CPF/CNPJ: confere pela chave', () => {
  assert.equal(titularConfere('CPF', '111.444.777-35', CPF, null), true)
  assert.equal(titularConfere('CNPJ', CNPJ, CNPJ, '**.***.***/****-**'), true)
  assert.equal(titularConfere('CPF', '52998224725', CPF, '***.444.777-**'), false)   // a chave é o CPF de outra pessoa
})
t('e-mail, telefone ou aleatória: os dígitos visíveis do titular têm de bater', () => {
  assert.equal(titularConfere('EMAIL', 'a@b.com', CPF, '***.444.777-**'), true)
  assert.equal(titularConfere('PHONE', '13999990101', CPF, '***.444.778-**'), false)
  assert.equal(titularConfere('EVP', 'x', CPF, '11144477735'), true)                 // veio sem máscara
  assert.equal(titularConfere('EVP', 'x', CPF, '11144477736'), false)
  assert.equal(titularConfere('EMAIL', 'a@b.com', CNPJ, '11.222.333/0001-**'), true)
  assert.equal(titularConfere('EMAIL', 'a@b.com', CNPJ, '**.222.334/0001-**'), false)
})
t('não confere: tamanho diferente, máscara total, cadastro sem documento', () => {
  assert.equal(titularConfere('EMAIL', 'a@b.com', CPF, '11.222.333/0001-81'), false)   // cadastro é CPF, titular é empresa
  assert.equal(titularConfere('EMAIL', 'a@b.com', CPF, '***.***.***-**'), false)       // nada visível: não dá para afirmar
  assert.equal(titularConfere('EMAIL', 'a@b.com', CPF, '***.4**.7**-**'), false)       // só 2 visíveis
  assert.equal(titularConfere('EMAIL', 'a@b.com', '', '***.444.777-**'), false)
  assert.equal(titularConfere('EMAIL', 'a@b.com', CPF, null), false)
})
t('o saque vira a transferência certa', () => {
  assert.deepEqual(corpoDoSaque({ id: 'abc', liquido_cents: 4902, chave_tipo: 'CPF', chave: CPF, salao: 'Studio Ensaio' }),
    { value: 49.02, pixAddressKey: CPF, pixAddressKeyType: 'CPF', description: 'Saque MIMO · Studio Ensaio', externalReference: 'saque:abc' })
})
t('status da transferência', () => {
  assert.equal(situacaoDoSaque('DONE'), 'pago')
  for (const s of ['FAILED', 'CANCELLED', 'cancelled']) assert.equal(situacaoDoSaque(s), 'falhou')
  for (const s of ['PENDING', 'BANK_PROCESSING', 'BLOCKED', '', null]) assert.equal(situacaoDoSaque(s), 'aguardando_aprovacao')
})
t('a consulta do titular falhou: não achou, vai para análise, ou tenta de novo', () => {
  assert.equal(semConsulta(404, 'qualquer'), 'nao_achou')
  assert.equal(semConsulta(400, 'Chave Pix não encontrada.'), 'nao_achou')
  assert.equal(semConsulta(400, 'A chave informada é inválida'), 'nao_achou')
  assert.equal(semConsulta(403, 'Você não possui permissão para utilizar este recurso'), 'analise')
  assert.equal(semConsulta(401, ''), 'analise')
  assert.equal(semConsulta(500, 'erro interno'), 'tente')
  assert.equal(semConsulta(429, 'muitas requisições'), 'tente')
  assert.equal(semConsulta(null, 'fetch failed'), 'tente')
})
t('o banco da chave sai da resposta do Asaas', () => {
  const cheia = { ispb: '19540550', ispbName: 'INSTITUICAO DO ISPB', financialInstitution: { id: 458, name: 'Banco Exemplo S.A.', code: '461', bank: { name: 'Exemplo I.P' } }, owner: { name: 'Fulana' } }
  assert.equal(bancoDaChave(cheia), 'Banco Exemplo S.A.')
  assert.equal(bancoDaChave({ financialInstitution: { name: ' ', bank: { name: 'Exemplo I.P' } } }), 'Exemplo I.P')
  assert.equal(bancoDaChave({ ispbName: 'INSTITUICAO DO ISPB' }), 'INSTITUICAO DO ISPB')
  assert.equal(bancoDaChave({ owner: { name: 'Fulana' } }), null)
  assert.equal(bancoDaChave(null), null)
  assert.equal(bancoDaChave({ ispbName: 'x'.repeat(200) })?.length, 120)
})
console.log(n, 'casos')
