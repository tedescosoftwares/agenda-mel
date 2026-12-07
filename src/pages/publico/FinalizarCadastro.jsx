import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { LogoMimo } from '../../components/icons'
import { forcaDaSenha } from '../../lib/senha'
import { useDocumentosLegais, aceitesPara } from '../../lib/legal'
import { urlDoAmbiente, ehPro } from '../../lib/ambiente'
export default function FinalizarCadastro(){
 const {user,loading,recarregarPerfil,signOut}=useAuth()
 const docs=useDocumentosLegais()
 const [token]=useState(()=>new URLSearchParams(window.location.search).get('c')||'')
 const [dados,setDados]=useState(null),[erro,setErro]=useState(''),[busy,setBusy]=useState(false),[senha,setSenha]=useState(''),[conf,setConf]=useState(''),[aceite,setAceite]=useState(false),[enviado,setEnviado]=useState(false)
 useEffect(()=>{let vivo=true;if(!ehPro){window.location.replace(urlDoAmbiente('pro','/finalizar-cadastro?c='+encodeURIComponent(token)));return}
 supabase.rpc('implantacao_v1_previa',{token_:token}).then(({data,error})=>{if(!vivo)return;if(error||!data?.ok)setErro('Link inválido, vencido ou já utilizado. Peça um novo acesso à implantação.');else setDados(data)});return()=>{vivo=false}},[token])
 async function criar(e){e.preventDefault();setErro('');if(!aceite||!docs||!forcaDaSenha(senha).ok||senha!==conf){setErro('Confira a senha, a confirmação e o aceite dos termos.');return}setBusy(true)
 try{const {data,error}=await supabase.auth.signUp({email:dados.email,password:senha,options:{data:{full_name:dados.responsavel,phone:dados.whatsapp},emailRedirectTo:window.location.origin+'/finalizar-cadastro?c='+encodeURIComponent(token)}})
 if(error||data?.user?.identities?.length===0)throw Error('Não foi possível criar a conta. Se já tiver acesso, entre com seu e-mail e senha pelo painel.')
 setSenha('');setConf('');setEnviado(!data?.session)
 }catch(e){setErro(e.message)}finally{setBusy(false)}}
 async function finalizar(){setBusy(true);setErro('');try{const {data,error}=await supabase.rpc('implantacao_v1_finalizar',{token_:token,aceites_:aceitesPara('salao',docs)});if(error||!data?.ok)throw Error(error?.message||'Não foi possível finalizar.');await recarregarPerfil?.();window.location.replace(urlDoAmbiente('pro','/admin'))}catch(e){setErro(e.message)}finally{setBusy(false)}}
 return <div className="page-center login-bg"><div className="card login-card entrar-card"><div className="brand"><LogoMimo altura={60} pro /></div><h2 className="login-titulo">Finalize sua implantação</h2>
 {dados&&<p className="muted login-sub">{dados.nome} · {dados.email}</p>}
 {erro&&<p role="alert" className="muted">{erro}</p>}
 {dados&&dados.pendencias?.length>0&&<p className="muted">Para completar no painel: {dados.pendencias.join(', ')}.</p>}
 {dados&&!loading&&(user?String(user.email).toLowerCase()!==String(dados.email).toLowerCase()?<><p>Você está em outra conta. Saia antes de continuar.</p><button className="btn btn-primary btn-block" onClick={signOut}>Sair da conta</button></>:<><p>Confirme os termos e inicie seu teste gratuito, sem cobrança automática.</p><label><input type="checkbox" checked={aceite} onChange={e=>setAceite(e.target.checked)}/> Li e aceito os <a href="/termos" target="_blank" rel="noreferrer">Termos</a> e a <a href="/privacidade" target="_blank" rel="noreferrer">Política de privacidade</a>.</label><button className="btn btn-primary btn-block" disabled={busy||!aceite||!docs} onClick={finalizar}>Acessar minha agenda</button></>:enviado?<><p>Enviamos a confirmação para seu e-mail. Abra o link recebido para concluir. Se necessário, volte a este link depois de entrar na conta.</p><a href="/pro/entrar">Entrar na MIMO</a></>:<form onSubmit={criar}><label>Crie sua senha<input className="input" type="password" autoComplete="new-password" value={senha} onChange={e=>setSenha(e.target.value)} required /></label><label>Confirme sua senha<input className="input" type="password" autoComplete="new-password" value={conf} onChange={e=>setConf(e.target.value)} required /></label><p className="muted">Use pelo menos 8 caracteres, com maiúscula, minúscula, número e símbolo.</p><label><input type="checkbox" checked={aceite} onChange={e=>setAceite(e.target.checked)}/> Li e aceito os <a href="/termos" target="_blank" rel="noreferrer">Termos</a> e a <a href="/privacidade" target="_blank" rel="noreferrer">Política de privacidade</a>.</label><button className="btn btn-primary btn-block" disabled={busy||!docs}>Criar senha</button></form>)}
 </div></div>
}
