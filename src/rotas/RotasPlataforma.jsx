// /plataforma/*: o olho que tudo vê (055)
import '../app.css'
import '../polish.css'
import '../lib/sw'
import { Routes, Route } from 'react-router-dom'
import ProtectedRoute from '../components/ProtectedRoute'
import RedeDeProtecao from '../components/RedeDeProtecao'
import NaoEncontrada from '../pages/publico/NaoEncontrada'
import Visao from '../pages/plataforma/Visao'
import Saloes, { Salao } from '../pages/plataforma/Saloes'
import MontarSalao from '../pages/plataforma/MontarSalao'
import Cadastros from '../pages/plataforma/Cadastros'
import Pessoas from '../pages/plataforma/Pessoas'
import Pessoa from '../pages/plataforma/Pessoa'
import Clientes from '../pages/plataforma/Clientes'
import Cliente from '../pages/plataforma/Cliente'
import Vinculos from '../pages/plataforma/Vinculos'
import Filas from '../pages/plataforma/Filas'
import Metricas from '../pages/plataforma/Metricas'
import Configuracoes from '../pages/plataforma/Configuracoes'
import PlataformaRecados from '../pages/plataforma/Recados'
import PlataformaNovidades from '../pages/plataforma/Novidades'
import PlataformaMensagens from '../pages/plataforma/Mensagens'
import PlataformaTermos from '../pages/plataforma/Termos'
import PlataformaSeo from '../pages/plataforma/Seo'
import PlataformaPromocoes from '../pages/plataforma/Promocoes'
import PlataformaMel from '../pages/plataforma/Mel'
import PlataformaCatalogo from '../pages/plataforma/Catalogo'
import PlataformaGuia from '../pages/plataforma/Guia'
import PlataformaSinal from '../pages/plataforma/Sinal'
import PlataformaEnquetes from '../pages/plataforma/Enquetes'

// 3.39: uma tela da Plataforma que quebra mostra o erro e "Recarregar", em vez de ficar branca
const T = ({ children }) => <ProtectedRoute requireRole="plataforma"><RedeDeProtecao>{children}</RedeDeProtecao></ProtectedRoute>

export default function RotasPlataforma() {
  return (
    <Routes>
      <Route index element={<T><Visao /></T>} />
      <Route path="saloes" element={<T><Saloes /></T>} />
      <Route path="saloes/:id" element={<T><Salao /></T>} />
      <Route path="saloes/:id/montar/:parte?" element={<T><MontarSalao /></T>} />
      <Route path="sinal" element={<T><PlataformaSinal /></T>} />
      <Route path="cadastros" element={<T><Cadastros /></T>} />
      <Route path="pessoas" element={<T><Pessoas /></T>} />
      <Route path="pessoas/:id" element={<T><Pessoa /></T>} />
      <Route path="clientes" element={<T><Clientes /></T>} />
      <Route path="clientes/:tipo/:id" element={<T><Cliente /></T>} />
      <Route path="vinculos" element={<T><Vinculos /></T>} />
      <Route path="filas" element={<T><Filas /></T>} />
      <Route path="mensagens" element={<T><PlataformaMensagens /></T>} />
      <Route path="recados" element={<T><PlataformaRecados /></T>} />
      <Route path="novidades" element={<T><PlataformaNovidades /></T>} />
      <Route path="enquetes" element={<T><PlataformaEnquetes /></T>} />
      <Route path="promocoes" element={<T><PlataformaPromocoes /></T>} />
      <Route path="metricas" element={<T><Metricas /></T>} />
      <Route path="configuracoes" element={<T><Configuracoes /></T>} />
      <Route path="seo" element={<T><PlataformaSeo /></T>} />
      <Route path="termos" element={<T><PlataformaTermos /></T>} />
      <Route path="mel" element={<T><PlataformaMel /></T>} />
      <Route path="catalogo" element={<T><PlataformaCatalogo /></T>} />
      <Route path="guia" element={<T><PlataformaGuia key="guia" /></T>} />
      {/* 5.29: o Comercial é a mesma página, com as abas de venda (salões, solicitações, pedidos, números) */}
      <Route path="comercial" element={<T><PlataformaGuia key="comercial" modo="comercial" /></T>} />
      <Route path="*" element={<NaoEncontrada />} />
    </Routes>
  )
}
