import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { getClientes, getTodasNegociacoesConcluidas, updateNegociacaoConcluida, deleteNegociacaoConcluida } from '../lib/supabase'
import { RESPONSAVEIS } from '../lib/responsaveis'
import ClienteForm from './ClienteForm'
import ClienteDetalhes from './ClienteDetalhes'
import './Dashboard.css'

const fmtMoeda = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmtData = (iso) => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—'

export default function Dashboard({ session }) {
  const [clientes, setClientes] = useState([])
  const [negociacoes, setNegociacoes] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [selectedCliente, setSelectedCliente] = useState(null)
  const [statusFilter, setStatusFilter] = useState('em-negociacao')
  const [valorFilter, setValorFilter] = useState('todos')
  const [mesFilter, setMesFilter] = useState('')
  const [responsavelFilter, setResponsavelFilter] = useState('todos')
  const [searchTerm, setSearchTerm] = useState('')
  const [dashTab, setDashTab] = useState('clientes')
  const [mesConcluidas, setMesConcluidas] = useState('')
  const [editNeg, setEditNeg] = useState(null)
  const [negForm, setNegForm] = useState({})
  const [repasseNeg, setRepasseNeg] = useState(null)
  const [respConcluidas, setRespConcluidas] = useState('todos')

  const COMISSAO_JULIA = 0.05

  useEffect(() => {
    loadClientes()
  }, [])

  const loadClientes = async () => {
    setLoading(true)
    const { data, error } = await getClientes()
    if (!error) {
      setClientes(data || [])
    }
    const { data: negs } = await getTodasNegociacoesConcluidas()
    setNegociacoes(negs || [])
    setLoading(false)
  }

  // meses de conclusão por cliente (para o filtro por mês)
  const mesesPorCliente = {}
  negociacoes.forEach(n => {
    const mes = String(n.data_formalizacao).slice(0, 7)
    ;(mesesPorCliente[n.cliente_id] = mesesPorCliente[n.cliente_id] || new Set()).add(mes)
  })

  // total de honorários (respeitando o filtro de mês, se houver)
  const negParaTotal = mesFilter
    ? negociacoes.filter(n => String(n.data_formalizacao).slice(0, 7) === mesFilter)
    : negociacoes
  const honorariosTotal = negParaTotal.reduce((s, n) => s + Number(n.valor_honorarios || 0), 0)

  // ----- aba "Negociações concluídas" -----
  const nomePorCliente = {}
  clientes.forEach(c => { nomePorCliente[c.id] = c.nome })

  // responsáveis presentes nos concluídos (para o filtro da aba)
  const responsaveisConcluidas = [...new Set(negociacoes.map(n => n.responsavel).filter(Boolean))].sort()

  const concluidasFiltradas = negociacoes
    .filter(n => !mesConcluidas || String(n.data_formalizacao).slice(0, 7) === mesConcluidas)
    .filter(n => respConcluidas === 'todos' || (n.responsavel || '') === respConcluidas)
    .slice().sort((a, b) => String(b.data_formalizacao).localeCompare(String(a.data_formalizacao)))

  // --- comissão e repasse por parcelas ---
  const comissaoDe = (n) => Number(n.valor_honorarios || 0) * COMISSAO_JULIA
  const parcelasDe = (n) => Math.max(1, Number(n.num_parcelas || 1))
  const pagasDe = (n) => Array.isArray(n.parcelas_pagas) ? n.parcelas_pagas : []
  const repassadasDe = (n) => Math.min(parcelasDe(n), pagasDe(n).length)
  const comissaoParcela = (n) => comissaoDe(n) / parcelasDe(n)
  const jaRepassadoDe = (n) => comissaoParcela(n) * repassadasDe(n)
  const pendenteDe = (n) => comissaoDe(n) - jaRepassadoDe(n)

  const totalAcordoConc = concluidasFiltradas.reduce((s, n) => s + Number(n.valor_final_acordo || 0), 0)
  const totalHonorConc = concluidasFiltradas.reduce((s, n) => s + Number(n.valor_honorarios || 0), 0)
  const totalComissaoJulia = totalHonorConc * COMISSAO_JULIA
  const comissaoPendente = concluidasFiltradas.reduce((s, n) => s + pendenteDe(n), 0)

  // marca/desmarca uma parcela específica como repassada
  const toggleParcela = async (neg, idx, checked) => {
    const set = new Set(pagasDe(neg))
    if (checked) set.add(idx); else set.delete(idx)
    const arr = [...set].filter(i => i >= 1 && i <= parcelasDe(neg)).sort((a, b) => a - b)
    const anterior = neg.parcelas_pagas
    setNegociacoes(prev => prev.map(x => x.id === neg.id ? { ...x, parcelas_pagas: arr, parcelas_repassadas: arr.length } : x))
    const { error } = await updateNegociacaoConcluida(neg.id, { parcelas_pagas: arr, parcelas_repassadas: arr.length })
    if (error) {
      setNegociacoes(prev => prev.map(x => x.id === neg.id ? { ...x, parcelas_pagas: anterior } : x))
      alert('Erro ao salvar o repasse: ' + (error.message || error))
    }
  }

  const abrirEdicaoNeg = (n) => {
    setNegForm({
      valor_divida_atualizado: n.valor_divida_atualizado ?? '',
      valor_final_acordo: n.valor_final_acordo ?? '',
      valor_honorarios: n.valor_honorarios ?? '',
      data_formalizacao: String(n.data_formalizacao).slice(0, 10),
      responsavel: n.responsavel || '',
      forma_pagamento: n.forma_pagamento || 'a-vista',
      num_parcelas: n.num_parcelas || 1,
    })
    setEditNeg(n)
  }

  const salvarEdicaoNeg = async (e) => {
    e.preventDefault()
    const parcelado = negForm.forma_pagamento === 'parcelado'
    const nParc = parcelado ? Math.max(2, parseInt(negForm.num_parcelas, 10) || 2) : 1
    const updates = {
      valor_divida_atualizado: negForm.valor_divida_atualizado !== '' ? parseFloat(negForm.valor_divida_atualizado) : null,
      valor_final_acordo: parseFloat(negForm.valor_final_acordo) || 0,
      valor_honorarios: parseFloat(negForm.valor_honorarios) || 0,
      data_formalizacao: negForm.data_formalizacao,
      responsavel: negForm.responsavel.trim() || null,
      forma_pagamento: parcelado ? 'parcelado' : 'a-vista',
      num_parcelas: nParc,
      parcelas_repassadas: Math.min(editNeg.parcelas_repassadas || 0, nParc),
    }
    const { error } = await updateNegociacaoConcluida(editNeg.id, updates)
    if (error) { alert('Erro ao salvar: ' + (error.message || error)); return }
    setNegociacoes(prev => prev.map(x => x.id === editNeg.id ? { ...x, ...updates } : x))
    setEditNeg(null)
  }

  const excluirNeg = async (n) => {
    const nome = nomePorCliente[n.cliente_id] || 'este cliente'
    if (!window.confirm(`Excluir esta negociação concluída de ${nome} (R$ ${fmtMoeda(n.valor_final_acordo)})?\n\nNão dá para desfazer.`)) return
    const { error } = await deleteNegociacaoConcluida(n.id)
    if (error) { alert('Erro ao excluir: ' + (error.message || error)); return }
    setNegociacoes(prev => prev.filter(x => x.id !== n.id))
    if (editNeg && editNeg.id === n.id) setEditNeg(null)
  }

  const exportarConcluidas = () => {
    const cols = ['Cliente', 'Data da formalização', 'Valor do acordo', 'Honorários do escritório', 'Comissão (5%)', 'Pagamento', 'Parcelas repassadas', 'Comissão pendente', 'Responsável']
    const linhas = concluidasFiltradas.map(n => [
      nomePorCliente[n.cliente_id] || '—',
      fmtData(n.data_formalizacao),
      fmtMoeda(n.valor_final_acordo),
      fmtMoeda(n.valor_honorarios),
      fmtMoeda(comissaoDe(n)),
      parcelasDe(n) > 1 ? `Parcelado ${parcelasDe(n)}x` : 'À vista',
      `${repassadasDe(n)}/${parcelasDe(n)}`,
      fmtMoeda(pendenteDe(n)),
      n.responsavel || '',
    ])
    linhas.push(['TOTAL', '', fmtMoeda(totalAcordoConc), fmtMoeda(totalHonorConc), fmtMoeda(totalComissaoJulia), '', '', fmtMoeda(comissaoPendente), ''])
    const esc = v => '"' + (v == null ? '' : String(v)).replace(/"/g, '""') + '"'
    const csv = '﻿' + [cols, ...linhas].map(r => r.map(esc).join(';')).join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `negociacoes-concluidas${mesConcluidas ? '_' + mesConcluidas : ''}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleClienteAdicionado = async () => {
    setShowForm(false)
    await loadClientes()
  }

  const handleLogout = async () => {
    await supabase.auth.signOut()
  }

  const filteredClientes = clientes.filter(cliente => {
    // Filtro de status
    const statusMatch = statusFilter === 'todos' || cliente.status === statusFilter

    // Filtro de valor disponível
    let valorMatch = true
    if (valorFilter === 'com-valor') {
      valorMatch = cliente.valor_disponivel && cliente.valor_disponivel > 0
    } else if (valorFilter === 'sem-valor') {
      valorMatch = !cliente.valor_disponivel || cliente.valor_disponivel === 0
    }

    // Filtro de mês de conclusão
    let mesMatch = true
    if (mesFilter) {
      mesMatch = mesesPorCliente[cliente.id] ? mesesPorCliente[cliente.id].has(mesFilter) : false
    }

    // Filtro de responsável
    let respMatch = true
    if (responsavelFilter === '__sem__') {
      respMatch = !cliente.responsavel
    } else if (responsavelFilter !== 'todos') {
      respMatch = cliente.responsavel === responsavelFilter
    }

    // Filtro de busca
    const searchMatch =
      cliente.nome.toLowerCase().includes(searchTerm.toLowerCase()) ||
      cliente.cpf_cnpj.includes(searchTerm)

    return statusMatch && valorMatch && mesMatch && respMatch && searchMatch
  })

  const stats = {
    emNegociacao: clientes.filter(c => c.status === 'em-negociacao').length,
    concluidas: clientes.filter(c => c.status === 'concluido').length,
    comValor: clientes.filter(c => c.valor_disponivel && c.valor_disponivel > 0).length,
  }

  const exportarCSV = () => {
    const cols = ['Nome', 'Responsável', 'CPF/CNPJ', 'Telefone', 'Email', 'Banco', 'Tipo de dívida',
      'Status', 'Valor atualizado', '% Honorários', 'Último contato', 'Observações']
    const linhas = filteredClientes.map(c => [
      c.nome, c.responsavel || '', c.cpf_cnpj, c.telefone, c.email, c.banco, c.tipo_divida,
      c.status === 'concluido' ? 'Concluído' : 'Em negociação',
      c.valor_divida_atualizado != null ? fmtMoeda(c.valor_divida_atualizado) : '',
      c.percentual_honorarios != null ? c.percentual_honorarios : '',
      fmtData(c.ultimo_contato), (c.observacoes || '').replace(/\s+/g, ' '),
    ])
    const esc = v => '"' + (v == null ? '' : String(v)).replace(/"/g, '""') + '"'
    const csv = '﻿' + [cols, ...linhas].map(r => r.map(esc).join(';')).join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const hoje = new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')
    a.href = url
    a.download = `clientes-negociacoes_${hoje}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (selectedCliente) {
    return (
      <ClienteDetalhes
        cliente={selectedCliente}
        onBack={() => {
          setSelectedCliente(null)
          loadClientes()
        }}
      />
    )
  }

  return (
    <div className="dashboard">
      <header className="dashboard-header">
        <div className="header-content">
          <h1>Sistema de Negociações Bancárias</h1>
          <p>Paccola & Pelegrini Advogados</p>
        </div>
        <div className="header-actions">
          <span className="user-email">{session.user.email}</span>
          <button onClick={handleLogout} className="logout-button">
            Sair
          </button>
        </div>
      </header>

      {showForm && (
        <ClienteForm
          onClose={() => setShowForm(false)}
          onClienteAdicionado={handleClienteAdicionado}
        />
      )}

      {editNeg && (
        <div className="modal-overlay" onClick={() => setEditNeg(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Editar negociação concluída</h2>
              <button onClick={() => setEditNeg(null)} className="close-button">×</button>
            </div>
            <form onSubmit={salvarEdicaoNeg} className="cliente-form">
              <div className="form-section">
                <p className="editneg-cliente">{nomePorCliente[editNeg.cliente_id] || 'Cliente'}</p>
                <div className="form-row">
                  <div className="form-group">
                    <label>Valor atualizado da dívida</label>
                    <input type="number" step="0.01" value={negForm.valor_divida_atualizado}
                      onChange={(e) => setNegForm({ ...negForm, valor_divida_atualizado: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label>Valor do acordo</label>
                    <input type="number" step="0.01" value={negForm.valor_final_acordo}
                      onChange={(e) => setNegForm({ ...negForm, valor_final_acordo: e.target.value })} required />
                  </div>
                </div>
                {(() => {
                  const a = parseFloat(negForm.valor_divida_atualizado), f = parseFloat(negForm.valor_final_acordo)
                  if (isNaN(a) || isNaN(f) || a <= 0 || a - f <= 0) return null
                  const d = a - f, p = (d / a) * 100
                  return <p className="editneg-desc">Desconto: <strong>R$ {fmtMoeda(d)}</strong> ({p.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%)</p>
                })()}
                <div className="form-row">
                  <div className="form-group">
                    <label>Honorários do escritório</label>
                    <input type="number" step="0.01" value={negForm.valor_honorarios}
                      onChange={(e) => setNegForm({ ...negForm, valor_honorarios: e.target.value })} required />
                    <span className="helper-text">Comissão (5%): R$ {fmtMoeda((parseFloat(negForm.valor_honorarios) || 0) * COMISSAO_JULIA)}</span>
                  </div>
                  <div className="form-group">
                    <label>Data de formalização</label>
                    <input type="date" value={negForm.data_formalizacao}
                      onChange={(e) => setNegForm({ ...negForm, data_formalizacao: e.target.value })} required />
                  </div>
                </div>
                <div className="form-group">
                  <label>Responsável</label>
                  <select value={negForm.responsavel}
                    onChange={(e) => setNegForm({ ...negForm, responsavel: e.target.value })}>
                    <option value="">Selecione...</option>
                    {negForm.responsavel && !RESPONSAVEIS.includes(negForm.responsavel) && (
                      <option value={negForm.responsavel}>{negForm.responsavel}</option>
                    )}
                    {RESPONSAVEIS.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Forma de pagamento</label>
                    <select value={negForm.forma_pagamento}
                      onChange={(e) => setNegForm({ ...negForm, forma_pagamento: e.target.value })}>
                      <option value="a-vista">À vista</option>
                      <option value="parcelado">Parcelado</option>
                    </select>
                  </div>
                  {negForm.forma_pagamento === 'parcelado' && (
                    <div className="form-group">
                      <label>Nº de parcelas</label>
                      <input type="number" min="2" step="1" value={negForm.num_parcelas}
                        onChange={(e) => setNegForm({ ...negForm, num_parcelas: e.target.value })} />
                      <span className="helper-text">Comissão por parcela: R$ {fmtMoeda(((parseFloat(negForm.valor_honorarios) || 0) * COMISSAO_JULIA) / Math.max(2, parseInt(negForm.num_parcelas, 10) || 2))}</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="form-actions">
                <button type="submit" className="btn-submit">Salvar alterações</button>
                <button type="button" onClick={() => setEditNeg(null)} className="btn-cancel">Cancelar</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {repasseNeg && (() => {
        const rn = negociacoes.find(x => x.id === repasseNeg.id) || repasseNeg
        const total = parcelasDe(rn)
        const pagas = pagasDe(rn)
        const porParcela = comissaoParcela(rn)
        return (
          <div className="modal-overlay" onClick={() => setRepasseNeg(null)}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2>Repasse das parcelas</h2>
                <button onClick={() => setRepasseNeg(null)} className="close-button">×</button>
              </div>
              <div className="repasse-modal">
                <p className="editneg-cliente">{nomePorCliente[rn.cliente_id] || 'Cliente'}</p>
                <div className="repasse-resumo">
                  <span>Comissão total: <strong>R$ {fmtMoeda(comissaoDe(rn))}</strong></span>
                  <span>Por parcela: <strong>R$ {fmtMoeda(porParcela)}</strong></span>
                  <span>Já repassado: <strong>R$ {fmtMoeda(jaRepassadoDe(rn))}</strong></span>
                  <span className="pend">Pendente: <strong>R$ {fmtMoeda(pendenteDe(rn))}</strong></span>
                </div>
                <p className="repasse-dica">Marque cada parcela conforme você repassa:</p>
                <div className="parcelas-grid">
                  {Array.from({ length: total }, (_, i) => i + 1).map(idx => {
                    const checked = pagas.includes(idx)
                    return (
                      <label key={idx} className={`parcela-item ${checked ? 'paga' : ''}`}>
                        <input type="checkbox" checked={checked}
                          onChange={(e) => toggleParcela(rn, idx, e.target.checked)} />
                        <span>Parcela {idx} <small>R$ {fmtMoeda(porParcela)}</small></span>
                      </label>
                    )
                  })}
                </div>
                <div className="form-actions">
                  <button type="button" className="btn-cancel" onClick={() => setRepasseNeg(null)}>Fechar</button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}

      <div className="dashboard-content">
        <div className="dash-tabs">
          <button
            className={`dash-tab ${dashTab === 'clientes' ? 'active' : ''}`}
            onClick={() => setDashTab('clientes')}
          >
            Clientes
          </button>
          <button
            className={`dash-tab ${dashTab === 'concluidas' ? 'active' : ''}`}
            onClick={() => setDashTab('concluidas')}
          >
            Negociações concluídas
          </button>
        </div>

        {dashTab === 'clientes' && (<>
        <div className="filters-section">
          <div className="filters">
            <div className="filter-group">
              <label>Status</label>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="todos">Todos</option>
                <option value="em-negociacao">Em negociação</option>
                <option value="concluido">Concluído</option>
              </select>
            </div>

            <div className="filter-group">
              <label>Valor disponível</label>
              <select value={valorFilter} onChange={(e) => setValorFilter(e.target.value)}>
                <option value="todos">Todos</option>
                <option value="com-valor">Com valor</option>
                <option value="sem-valor">Sem valor</option>
              </select>
            </div>

            <div className="filter-group">
              <label>Responsável</label>
              <select value={responsavelFilter} onChange={(e) => setResponsavelFilter(e.target.value)}>
                <option value="todos">Todos</option>
                {RESPONSAVEIS.map(r => <option key={r} value={r}>{r}</option>)}
                <option value="__sem__">Sem responsável</option>
              </select>
            </div>

            <div className="filter-group">
              <label>Mês de conclusão</label>
              <input
                type="month"
                value={mesFilter}
                onChange={(e) => setMesFilter(e.target.value)}
              />
            </div>

            <div className="filter-group">
              <label>Buscar cliente</label>
              <input
                type="text"
                placeholder="Nome ou CPF"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          <div className="header-buttons">
            <button onClick={exportarCSV} className="btn-exportar">
              ⭳ Exportar
            </button>
            <button onClick={() => setShowForm(true)} className="btn-add-cliente">
              + Novo cliente
            </button>
          </div>
        </div>

        <div className="stats">
          <div className="stat-card">
            <div className="stat-label">Negociações ativas</div>
            <div className="stat-value">{stats.emNegociacao}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Concluídas</div>
            <div className="stat-value">{stats.concluidas}</div>
          </div>
          <div className="stat-card stat-honorarios">
            <div className="stat-label">Honorários {mesFilter ? 'no mês' : '(total)'}</div>
            <div className="stat-value">R$ {fmtMoeda(honorariosTotal)}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Com valor disponível</div>
            <div className="stat-value">{stats.comValor}</div>
          </div>
        </div>

        {loading ? (
          <div className="loading">Carregando clientes...</div>
        ) : (
          <div className="table-wrapper">
            <table className="clientes-table">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Responsável</th>
                  <th>Banco/Dívida</th>
                  <th>Valor disponível</th>
                  <th>Último contato</th>
                  <th>Status</th>
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                {filteredClientes.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="empty-message">
                      Nenhum cliente encontrado
                    </td>
                  </tr>
                ) : (
                  filteredClientes.map(cliente => (
                    <tr key={cliente.id}>
                      <td className="cliente-name">{cliente.nome}</td>
                      <td>{cliente.responsavel || '—'}</td>
                      <td>{cliente.banco || 'Múltiplos'}</td>
                      <td>
                        {cliente.valor_disponivel
                          ? `R$ ${cliente.valor_disponivel.toLocaleString('pt-BR')}`
                          : '—'}
                      </td>
                      <td>{cliente.ultimo_contato ? cliente.ultimo_contato.slice(0, 10).split('-').reverse().join('/') : '—'}</td>
                      <td>
                        <span className={`badge badge-${cliente.status}`}>
                          {cliente.status === 'em-negociacao' ? 'Em negociação' : 'Concluído'}
                        </span>
                      </td>
                      <td>
                        <button
                          onClick={() => setSelectedCliente(cliente)}
                          className="btn-details"
                        >
                          Ver detalhes
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
        </>)}

        {dashTab === 'concluidas' && (
          <div className="concluidas-view">
            <div className="filters-section">
              <div className="filters">
                <div className="filter-group">
                  <label>Responsável</label>
                  <select value={respConcluidas} onChange={(e) => setRespConcluidas(e.target.value)}>
                    <option value="todos">Todos</option>
                    {responsaveisConcluidas.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                <div className="filter-group">
                  <label>Mês da conclusão</label>
                  <input
                    type="month"
                    value={mesConcluidas}
                    onChange={(e) => setMesConcluidas(e.target.value)}
                  />
                </div>
                {mesConcluidas && (
                  <div className="filter-group">
                    <label>&nbsp;</label>
                    <button className="btn-exportar" onClick={() => setMesConcluidas('')}>Limpar mês</button>
                  </div>
                )}
              </div>
              <div className="header-buttons">
                <button onClick={exportarConcluidas} className="btn-exportar">⭳ Exportar</button>
              </div>
            </div>

            <div className="stats">
              <div className="stat-card">
                <div className="stat-label">Acordos {mesConcluidas ? 'no mês' : '(total)'}</div>
                <div className="stat-value">{concluidasFiltradas.length}</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Valor formalizado</div>
                <div className="stat-value">R$ {fmtMoeda(totalAcordoConc)}</div>
              </div>
              <div className="stat-card stat-honorarios">
                <div className="stat-label">Honorários do escritório</div>
                <div className="stat-value">R$ {fmtMoeda(totalHonorConc)}</div>
              </div>
              <div className="stat-card stat-comissao">
                <div className="stat-label">Comissão (5%)</div>
                <div className="stat-value">R$ {fmtMoeda(totalComissaoJulia)}</div>
              </div>
              <div className="stat-card stat-pendente">
                <div className="stat-label">Pendente de repasse</div>
                <div className="stat-value">R$ {fmtMoeda(comissaoPendente)}</div>
              </div>
            </div>

            {loading ? (
              <div className="loading">Carregando...</div>
            ) : (
              <div className="table-wrapper">
                <table className="clientes-table">
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      <th>Data</th>
                      <th>Valor do acordo</th>
                      <th>Honorários</th>
                      <th>Comissão (5%)</th>
                      <th className="col-repasse">Repasse</th>
                      <th>Responsável</th>
                      <th>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {concluidasFiltradas.length === 0 ? (
                      <tr><td colSpan="8" className="empty-message">Nenhuma negociação concluída neste período</td></tr>
                    ) : (
                      concluidasFiltradas.map(n => {
                        const total = parcelasDe(n)
                        const feitas = repassadasDe(n)
                        const completo = feitas >= total
                        return (
                        <tr key={n.id} className={completo ? 'repasse-ok' : ''}>
                          <td className="cliente-name">{nomePorCliente[n.cliente_id] || '—'}</td>
                          <td>{fmtData(n.data_formalizacao)}</td>
                          <td>R$ {fmtMoeda(n.valor_final_acordo)}</td>
                          <td>R$ {fmtMoeda(n.valor_honorarios)}</td>
                          <td className="col-comissao">R$ {fmtMoeda(comissaoDe(n))}</td>
                          <td className="col-repasse">
                            {total <= 1 ? (
                              <label className="repasse-check">
                                <input type="checkbox" checked={completo}
                                  onChange={(e) => toggleParcela(n, 1, e.target.checked)} />
                                <span>{completo ? 'Repassado' : 'Pendente'}</span>
                              </label>
                            ) : (
                              <button type="button" className={`btn-repasse ${completo ? 'ok' : ''}`}
                                onClick={() => setRepasseNeg(n)}>
                                {feitas}/{total} parcelas {completo ? '✓' : `· falta R$ ${fmtMoeda(pendenteDe(n))}`}
                              </button>
                            )}
                          </td>
                          <td>{n.responsavel || '—'}</td>
                          <td>
                            <div className="acoes-neg">
                              <button className="btn-details" onClick={() => abrirEdicaoNeg(n)}>Editar</button>
                              <button className="btn-excluir-neg" onClick={() => excluirNeg(n)}>Excluir</button>
                            </div>
                          </td>
                        </tr>
                        )
                      })
                    )}
                  </tbody>
                  {concluidasFiltradas.length > 0 && (
                    <tfoot>
                      <tr className="linha-total">
                        <td colSpan="2"><strong>TOTAL</strong></td>
                        <td><strong>R$ {fmtMoeda(totalAcordoConc)}</strong></td>
                        <td><strong>R$ {fmtMoeda(totalHonorConc)}</strong></td>
                        <td className="col-comissao"><strong>R$ {fmtMoeda(totalComissaoJulia)}</strong></td>
                        <td></td>
                        <td></td>
                        <td></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
