import { Link } from 'react-router-dom'
import { Bell, CalendarCheck, CalendarDays, MessageCircle } from 'lucide-react'
import { LogoMimo } from './icons'
import { VERSAO } from '../lib/versao'
import '../entrada.css'

// 5.83: a moldura única das telas de entrar, com um desenho para cada tamanho de tela.
//   celular     a foto do salão no alto e, por cima dela, o cartão: logo, um título, o formulário do passo e mais nada
//   computador  duas metades: o formulário à esquerda e, à direita, a cena do salão (a foto da marca, a frase e duas
//               fichas do que o app faz). A foto só é baixada no computador.
// O que não é do passo (trocar de app, termos, versão) fica no pé, fora do formulário.
const CENA = {
  cliente: {
    foto: 'cliente', foco: '34% 50%', focoCelular: '30% 30%',
    titulo: 'Beleza também é cuidado.',
    texto: 'Marque, remarque e receba o lembrete no WhatsApp, sem precisar ligar.',
    fichas: [[CalendarCheck, 'Horário confirmado', 'Sexta, 14:00 · Manicure'], [MessageCircle, 'Lembrete no WhatsApp', 'Amanhã às 14h, te esperamos']],
  },
  pro: {
    foto: 'profissional', foco: '72% 50%', focoCelular: '70% 18%',
    titulo: 'Salões mais organizados, clientes mais felizes.',
    texto: 'Agenda, equipe e WhatsApp do salão no mesmo lugar.',
    fichas: [[Bell, '3 pedidos esperando você', 'Confirme com um toque'], [CalendarDays, 'Agenda de hoje', '8 horários · 2 encaixes livres']],
  },
}
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='

export default function CascaDeEntrada({ pro = false, children, teste, pe, simples = false, compacta = false }) {
  const cena = CENA[pro ? 'pro' : 'cliente']
  return (
    <div className={'ent' + (pro ? ' ent-pro' : '') + (simples ? ' ent-simples' : '') + (compacta ? ' ent-compacta' : '')}>
      <div className="ent-coluna">
        {!simples && (
          <div className="ent-faixa-foto" aria-hidden="true">
            <picture>
              <source media="(max-width: 719px)" srcSet={`/imagens/${cena.foto}-720.webp`} />
              <img src={PIXEL} alt="" style={{ objectPosition: cena.focoCelular }} />
            </picture>
          </div>
        )}
        <div className="ent-topo"><LogoMimo altura={pro ? 64 : 54} pro={pro} /></div>
        <main className="ent-caixa" data-teste={teste}>
          <div className="ent-logo"><LogoMimo altura={pro ? 72 : 60} pro={pro} /></div>
          {children}
        </main>
        <footer className="ent-pe">
          {pe && <p className="ent-pe-troca">{pe}</p>}
          <p><Link to="/termos">Termos de uso</Link><span>·</span><Link to="/privacidade">Privacidade</Link><span>·</span><span>v{VERSAO}</span></p>
        </footer>
      </div>
      {!simples && (
        <aside className="ent-cena" aria-hidden="true">
          <picture>
            <source media="(min-width: 1000px)" srcSet={`/imagens/${cena.foto}-1400.webp 1400w, /imagens/${cena.foto}-2200.webp 2200w`} sizes="60vw" />
            <img src={PIXEL} alt="" style={{ objectPosition: cena.foco }} />
          </picture>
          {cena.fichas.map(([Ic, t, s], i) => (
            <div className={'ent-ficha ent-ficha-' + (i ? 'b' : 'a')} key={t}><span><Ic size={18} /></span><div><b>{t}</b><small>{s}</small></div></div>
          ))}
          <div className="ent-cena-texto"><h1>{cena.titulo}</h1><p>{cena.texto}</p></div>
        </aside>
      )}
    </div>
  )
}

// o cabeçalho de cada passo: o selo (de quem é a tela), um título e uma linha, sempre no mesmo lugar
export function TituloDeEntrada({ titulo, sub, selo, Icone }) {
  return (
    <header className="ent-titulo">
      {selo && <span className="ent-selo">{Icone && <Icone size={13} aria-hidden="true" />}{selo}</span>}
      <h2>{titulo}</h2>
      {sub && <p>{sub}</p>}
    </header>
  )
}

// o campo com o ícone dentro (o rótulo fica para o leitor de tela; quem vê lê o texto de exemplo)
export function CampoDeEntrada({ Icone, rotulo, ...resto }) {
  return (
    <label className="ent-campo">
      <span className="ent-so-leitor">{rotulo}</span>
      {Icone && <Icone size={19} aria-hidden="true" />}
      <input aria-label={rotulo} {...resto} />
    </label>
  )
}
