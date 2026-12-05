import {useEffect,useState} from 'react'
import {supabase} from '../../../lib/supabase'
import {disparo} from '../../../lib/disparo'
const campos=[['produto','O que a MIMO oferece','Funcionalidades existentes e benefícios reais.'],['condicoes','Planos e condições comerciais','Valores, limites, teste e contratação confirmados.'],['limites','O que não oferecer','Demos, promessas, funções ou condições indisponíveis.'],['estrategia','Estratégia de negociação','Como descobrir necessidades, trabalhar objeções e avançar.'],['exemplos','Exemplos de respostas','Boas respostas e exemplos que devem ser evitados.']]
export default function TreinamentoCopiloto({onFechar}){
 const [dados,setDados]=useState(null),[erro,setErro]=useState(''),[busy,setBusy]=useState(false)
 async function carregar(){setBusy(true);setErro('');try{setDados(await disparo('copiloto_treinamento'))}catch(e){setErro(e.message)}finally{setBusy(false)}}
 useEffect(()=>{carregar()},[])
 async function salvar(){setBusy(true);setErro('');try{const r=await supabase.rpc('abordagem_treinamento_salvar',{conteudo_:dados.conteudo,revisao_:dados.revisao});if(r.error)throw Error(r.error.message);setDados(r.data);onFechar()}catch(e){setErro(e.message)}finally{setBusy(false)}}
 return <section className="pa-treino"><header><h3>Treinamento comercial</h3><p>Base compartilhada pela equipe. As alterações valem para as próximas análises, sem nova publicação.</p></header>{erro&&<div className="alert alert-error">{erro}</div>}<div className="pa-treino-corpo">{dados?campos.map(([id,t,d])=><label key={id}><b>{t}</b><small>{d}</small><textarea rows={5} maxLength={4000} value={dados.conteudo[id]??''} disabled={busy} onChange={e=>setDados(v=>({...v,conteudo:{...v.conteudo,[id]:e.target.value}}))}/></label>):<p>{busy?'Carregando…':'Treinamento indisponível.'}</p>}</div><footer><button className="btn btn-ghost" disabled={busy} onClick={carregar}>Recarregar</button><button className="btn btn-ghost" disabled={busy} onClick={onFechar}>Voltar</button><button className="btn btn-primary" disabled={busy||!dados} onClick={salvar}>Salvar treinamento</button></footer></section>
}
