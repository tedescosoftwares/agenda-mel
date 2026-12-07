import { useEffect, useState } from 'react'
import { Eye, EyeOff, Mail, LockKeyhole, CheckCircle2, ShieldCheck, ArrowRight, Loader2, AlertCircle } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { LogoMimo } from '../../components/icons'
import { forcaDaSenha } from '../../lib/senha'
import { useDocumentosLegais, aceitesPara } from '../../lib/legal'
import { urlDoAmbiente, ehPro } from '../../lib/ambiente'
import './FinalizarCadastro.css'

function CampoSenha({label,value,onChange,invalid}){
 const [visivel,setVisivel]=useState(false)
 return <label className="fc-field"><span>{label}</span><div className={'fc-input'+(invalid?' fc-invalid':'')}><LockKeyhole size={18}/><input type={visivel?'text':'password'} autoComplete="new-password" value={value} onChange={e=>onChange(e.target.value)} placeholder={label==='Crie sua senha'?'Digite sua senha':'Repita sua senha'} required aria-invalid={!!invalid}/><button type="button" className="fc-eye" onClick={()=>setVisivel(!visivel)} aria-label={visivel?'Ocultar senha':'Mostrar senha'}>{visivel?<EyeOff size={19}/>:<Eye size={19}/>}</button></div></label>
}
export default function FinalizarCadastro(){
 const {user,loading,recarregarPerfil,signOut}=useAuth()
 const docs=useDocumentosLegais()
 const [token]=useState(()=>new URLSearchParams(window.location.search).get('c')||'')
 const [dados,setDados]=useState(null),[erro,setErro]=useState(''),[busy,setBusy]=useState(false),[senha,setSenha]=useState(''),[conf,setConf]=useState(''),[aceite,setAceite]=useState(false),[enviado,setEnviado]=useState(false)
 useEffect(()=>{let vivo=true;if(!ehPro){window.location.replace(urlDoAmbiente('pro','/finalizar-cadastro?c='+encodeURIComponent(token)));return}
 supabase.rpc('implantacao_v1_previa',{token_:token}).then(({data,error})=>{if(!vivo)return;if(error||!data?.ok)setErro('Este link não está disponível. Peça um novo acesso à nossa equipe.');else setDados(data)}).catch(()=>{if(vivo)setErro('Não conseguimos abrir seu cadastro agora. Atualize a página para tentar novamente.')});return()=>{vivo=false}},[token])
 const forte=forcaDaSenha(senha)
 const valid=forte.ok&&senha===conf&&aceite&&!!docs
 const nome=dados?.responsavel?.trim().split(/\s+/)[0]
 const mesmaConta=user&&dados&&String(user.email).toLowerCase()===String(dados.email).toLowerCase()
 async function criar(e){e.preventDefault();setErro('');if(!valid){setErro('Confira a senha, a confirmação e o aceite dos termos.');return}setBusy(true)
 try{const {data,error}=await supabase.functions.invoke('acesso',{body:{acao:'implantacao_criar',token,senha,aceites:aceitesPara('salao',docs)}})
 if(error||!data?.ok||!data?.sessao){let detalhe=data?.erro;try{if(error?.context)detalhe=(await error.context.json())?.erro||detalhe}catch{/* resposta sem JSON */}throw Error(detalhe||'Não foi possível concluir o cadastro. Tente novamente ou fale com nossa equipe.')}
 const {error: sessaoErro}=await supabase.auth.setSession(data.sessao)
 if(sessaoErro)throw Error('Seu cadastro foi criado. Entre com seu WhatsApp e a senha que acabou de definir.')
 setSenha('');setConf('');await recarregarPerfil?.();window.location.replace(urlDoAmbiente('pro','/admin'))
 }catch(e){setErro(e.message)}finally{setBusy(false)}}
 async function finalizar(e){e.preventDefault();if(!mesmaConta||!aceite||!docs)return;setBusy(true);setErro('');try{const {data,error}=await supabase.rpc('implantacao_v1_finalizar',{token_:token,aceites_:aceitesPara('salao',docs)});if(error||!data?.ok)throw Error('Não foi possível concluir o cadastro. Tente novamente ou fale com nossa equipe.');await recarregarPerfil?.();window.location.replace(urlDoAmbiente('pro','/admin'))}catch(e){setErro(e.message)}finally{setBusy(false)}}
 const termos=<label className="fc-termos"><input type="checkbox" checked={aceite} onChange={e=>setAceite(e.target.checked)}/><span>Li e aceito os <a href="/termos" target="_blank" rel="noreferrer">Termos de Uso</a> e a <a href="/privacidade" target="_blank" rel="noreferrer">Política de Privacidade</a>.</span></label>
 return <main className="fc-page"><section className="fc-card"><header className="fc-brand"><LogoMimo altura={52} pro/><span className="fc-tag"><ShieldCheck size={14}/> Cadastro seguro</span></header>
 {enviado&&!user?<div className="fc-success"><div className="fc-symbol"><Mail size={30}/></div><h1>Confira seu e-mail!</h1><p>Enviamos um link de confirmação para <strong>{dados?.email}</strong>.</p><p>Abra a mensagem para continuar e acessar a agenda do seu espaço. Se não encontrar, confira o spam.</p><a className="fc-back" href={urlDoAmbiente('pro','/pro/entrar')}>Já confirmei meu e-mail <ArrowRight size={16}/></a></div>:<>
 <div className="fc-intro"><div className="fc-symbol">{mesmaConta?<CheckCircle2 size={28}/>:<LockKeyhole size={27}/>}</div><h1>{mesmaConta?'Seu acesso está quase pronto!':nome?'Tudo pronto, '+nome+'!':'Finalize seu acesso'}</h1><p>{dados?.nome?<>Sua agenda <strong>{dados.nome}</strong> está esperando por você.</>:'Estamos preparando seu acesso à MIMO.'}</p></div>
 {erro&&<div role="alert" className="fc-error"><AlertCircle size={18}/><span>{erro}</span></div>}
 {(!dados||loading)&&!erro&&<div className="fc-loading" aria-live="polite"><Loader2 size={22}/> Carregando seu cadastro…</div>}
 {dados&&!loading&&(user?!mesmaConta?<div className="fc-form"><p>Você entrou com outro e-mail. Saia para continuar com a conta deste cadastro.</p><button className="fc-submit" type="button" onClick={()=>signOut()}>Sair da conta</button></div>:<form className="fc-form" onSubmit={finalizar}><div className="fc-email"><Mail size={19}/><div><span>E-mail confirmado</span><strong>{dados.email}</strong></div><CheckCircle2 size={18}/></div><p className="fc-note">Confirme os termos para acessar seu painel. Seu teste gratuito começa quando sua agenda estiver pronta para uso.</p>{termos}<button className="fc-submit" disabled={busy||!aceite||!docs}>{busy?<Loader2 size={20}/>:<>Acessar minha agenda <ArrowRight size={19}/></>}</button></form>:<form className="fc-form" onSubmit={criar}><div className="fc-email"><Mail size={19}/><div><span>Seu e-mail de contato (confirmação posterior)</span><strong>{dados.email}</strong></div></div><CampoSenha label="Crie sua senha" value={senha} onChange={setSenha}/><div className="fc-strength" aria-label={'Força da senha: '+(forte.rotulo||'não informada')}>{[1,2,3,4].map(n=><span key={n} className={forte.nivel>=n?'fc-strength-on':''}/>)}</div><p className="fc-hint">Use pelo menos 8 caracteres, com maiúscula, minúscula, número e símbolo.</p><CampoSenha label="Confirme sua senha" value={conf} onChange={setConf} invalid={!!conf&&senha!==conf}/>{conf&&senha!==conf&&<span className="fc-mismatch">As senhas precisam ser iguais.</span>}<p className="fc-note">Seu acesso será pelo WhatsApp e a senha. Você poderá confirmar seu e-mail posteriormente.</p>{termos}<button className="fc-submit" disabled={busy||!valid}>{busy?<Loader2 size={20}/>:<>Criar minha senha <ArrowRight size={19}/></>}</button></form>)}
 </>}
 <footer className="fc-footer"><ShieldCheck size={16}/><span>7 dias grátis · Sem cartão · Sem fidelidade</span></footer>
 </section></main>
}
