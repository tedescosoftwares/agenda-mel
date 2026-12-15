// /cliente/*: o app da cliente, carregado só quando ela entra
import '../app.css'
import '../polish.css'
import '../lib/sw'
import { Routes, Route, Navigate } from 'react-router-dom'
import ProtectedRoute from '../components/ProtectedRoute'
import NaoEncontrada from '../pages/publico/NaoEncontrada'
import Entrar from '../pages/cliente/Entrar'
import CompletarPerfil from '../pages/cliente/CompletarPerfil'
import ClienteHome from '../pages/cliente/ClienteHome'
import ClienteProfissionais from '../pages/cliente/ClienteProfissionais'
import ClienteProfissional from '../pages/cliente/ClienteProfissional'
import { AgendarServicos, AgendarData, AgendarHora, AgendarConfirmar, AgendarSucesso } from '../pages/cliente/Agendar'
import ClienteAgenda from '../pages/cliente/ClienteAgenda'
import ClienteAgendamento from '../pages/cliente/ClienteAgendamento'
import ClienteServico from '../pages/cliente/ClienteServico'
import ClienteSalao from '../pages/cliente/ClienteSalao'
import ClienteCategoria from '../pages/cliente/ClienteCategoria'
import ClientePerfil from '../pages/cliente/ClientePerfil'
import Indicacao from '../pages/cliente/Indicacao'
import Notificacoes from '../pages/cliente/Notificacoes'
import FilaEspera from '../pages/cliente/FilaEspera'
import ClientePagamento from '../pages/cliente/ClientePagamento'
import ClienteComanda from '../pages/cliente/ClienteComanda'

const C = ({ children }) => <ProtectedRoute requireRole="cliente">{children}</ProtectedRoute>
// 5.87: as telas que abrem mesmo para quem ainda não está em nenhum salão (o início explica a MIMO e leva ao salão)
const L = ({ children }) => <ProtectedRoute requireRole="cliente" permitirSemVinculo>{children}</ProtectedRoute>

export default function RotasCliente() {
  return (
    <Routes>
      <Route index element={<Navigate to="/cliente/home" replace />} />
      <Route path="entrar" element={<ProtectedRoute requireRole="cliente" permitirSemVinculo><Entrar /></ProtectedRoute>} />
      <Route path="completar" element={<ProtectedRoute requireRole="cliente" permitirSemVinculo permitirSemTelefone permitirPrimeiroAcesso><CompletarPerfil /></ProtectedRoute>} />
      <Route path="home" element={<L><ClienteHome /></L>} />
      <Route path="profissionais" element={<C><ClienteProfissionais /></C>} />
      <Route path="profissional/:id" element={<C><ClienteProfissional /></C>} />
      <Route path="profissional/:id/servicos" element={<C><AgendarServicos /></C>} />
      <Route path="agendamento/data" element={<C><AgendarData /></C>} />
      <Route path="agendamento/hora" element={<C><AgendarHora /></C>} />
      <Route path="agendamento/confirmar" element={<C><AgendarConfirmar /></C>} />
      <Route path="agendamento/sucesso/:id" element={<C><AgendarSucesso /></C>} />
      <Route path="agendamento/:id" element={<C><ClienteAgendamento /></C>} />
      <Route path="meus-agendamentos" element={<L><ClienteAgenda /></L>} />
      <Route path="fila-espera" element={<C><FilaEspera /></C>} />
      <Route path="perfil" element={<L><ClientePerfil /></L>} />
      <Route path="indicacao" element={<C><Indicacao /></C>} />
      <Route path="notificacoes" element={<L><Notificacoes /></L>} />
      <Route path="salao/:id" element={<C><ClienteSalao /></C>} />
      <Route path="salao/:id/categoria/:cat" element={<C><ClienteCategoria /></C>} />
      <Route path="servico/:id" element={<C><ClienteServico /></C>} />
      <Route path="pagamento/:appt" element={<C><ClientePagamento /></C>} />
      <Route path="comanda/:id" element={<C><ClienteComanda /></C>} />
      <Route path="*" element={<NaoEncontrada />} />
    </Routes>
  )
}
