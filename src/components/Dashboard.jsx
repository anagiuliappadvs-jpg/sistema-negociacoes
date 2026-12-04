import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { getClientes, getTodasNegociacoesConcluidas, updateNegociacaoConcluida, deleteNegociacaoConcluida, getTodasParcelas, saveParcela, updateParcela, deleteParcela } from '../lib/supabase'
import { RESPONSAVEIS } from '../lib/responsaveis'
import { NICHOS } from '../lib/nichos'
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
  const [nichoFilter, setNichoFilter] = useState('todos')
  const [searchTerm, setSearchTerm] = useState('')
  const [dashTab, setDashTab] = useState('clientes')
  const [mesConcluidas, setMesConcluidas] = useState('')
  const [editNeg, setEditNeg] = useState(null)
  const [negForm, setNegForm] = useState({})
  const [repasseNeg, setRepasseNeg] = useState(null)
  const [parcelasEdit, setParcelasEdit] = useState([])
  const [parcelasRemovidas, setParcelasRemovidas] = useState([])
  const [salvandoParc, setSalvandoParc] = useState(false)
  const [respConcluidas, setRespConcluidas] = useState('todos')
  const [parcelas, setParcelas] = useState([])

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
    const { data: parc } = await getTodasParcelas()
    setParcelas(parc || [])
    setLoading(false)
  }

  const recarregarParcelas = async () => {
    const { data: parc } = await getTodasParcelas()
    setParcelas(parc || [])
  }

  const hojeISO = () => {
    const d = new Date()
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
    return d.toISOString().slice(0, 10)
  }

  // --- gerenciador de parcelas (modal de repasse) ---
  const abrirRepasse = (n) => {
    const ps = parcelas.filter(p => p.negociacao_id === n.id)
      .sort((a, b) => (a.ordem || 0) - (b.ordem || 0))
      .map(p => ({ ...p, valor_honorarios: p.valor_honorarios ?? '', data_prevista: p.data_prevista || '', data_repasse: p.data_repasse || '' }))
    setParcelasEdit(ps.length ? ps : [{
      _novo: true, descricao: 'À vista', valor_honorarios: n.valor_honorarios ?? '',
      data_prevista: '', repassado: false, data_repasse: '', ordem: 1,
    }])
    setParcelasRemovidas([])
    setRepasseNeg(n)
  }

  const editParc = (i, campo, valor) =>
    setParcelasEdit(prev => prev.map((p, idx) => idx === i ? { ...p, [campo]: valor } : p))

  const toggleRepassadoLocal = (i, checked) =>
    setParcelasEdit(prev => prev.map((p, idx) => idx === i
      ? { ...p, repassado: checked, data_repasse: checked ? (p.data_repasse || hojeISO()) : p.data_repasse }
      : p))

  const adicionarParc = () =>
    setParcelasEdit(prev => [...prev, {
      _novo: true, descricao: `Parcela ${prev.length + 1}`, valor_honorarios: '',
      data_prevista: '', repassado: false, data_repasse: '', ordem: prev.length + 1,
    }])

  const removerParc = (i) => setParcelasEdit(prev => {
    const p = prev[i]
    if (p.id) setParcelasRemovidas(r => [...r, p.id])
    return prev.filter((_, idx) => idx !== i)
  })

  const salvarParcelas = async () => {
    if (!repasseNeg) return
    setSalvandoParc(true)
    try {
      for (let i = 0; i < parcelasEdit.length; i++) {
        const p = parcelasEdit[i]
        const payload = {
          negociacao_id: repasseNeg.id,
          descricao: (p.descricao || '').trim() || null,
          valor_honorarios: p.valor_honorarios !== '' ? parseFloat(p.valor_honorarios) : 0,
          data_prevista: p.data_prevista || null,
          repassado: !!p.repassado,
          data_repasse: p.repassado ? (p.data_repasse || null) : null,
          ordem: i + 1,
        }
        if (p.id) await updateParcela(p.id, payload)
        else await saveParcela(payload)
      }
      for (const id of parcelasRemovidas) await deleteParcela(id)
      await recarregarParcelas()
      setRepasseNeg(null)
    } catch (e) {
      alert('Erro ao salvar parcelas: ' + (e.message || e))
    } finally {
      setSalvandoParc(false)
    }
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

  // --- comissão e repasse por parcelas (tabela 'parcelas') ---
  const parcelasDaNeg = (negId) => parcelas.filter(p => p.negociacao_id === negId)
    .sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || String(a.created_at).localeCompare(String(b.created_at)))
  const comissaoDaParcela = (p) => Number(p.valor_honorarios || 0) * COMISSAO_JULIA
  const comissaoDe = (n) => {
    const ps = parcelasDaNeg(n.id)
    return ps.length ? ps.reduce((s, p) => s + comissaoDaParcela(p), 0) : Number(n.valor_honorarios || 0) * COMISSAO_JULIA
  }
  const jaRepassadoDe = (n) => parcelasDaNeg(n.id).filter(p => p.repassado).reduce((s, p) => s + comissaoDaParcela(p), 0)
  const pendenteDe = (n) => comissaoDe(n) - jaRepassadoDe(n)
  const totalParcelasDe = (n) => parcelasDaNeg(n.id).length
  const repassadasDe = (n) => parcelasDaNeg(n.id).filter(p => p.repassado).length
  const proximaDataDe = (n) => parcelasDaNeg(n.id)
    .filter(p => !p.repassado && p.data_prevista)
    .map(p => p.data_prevista).sort()[0] || null

  const totalAcordoConc = concluidasFiltradas.reduce((s, n) => s + Number(n.valor_final_acordo || 0), 0)
  const totalHonorConc = concluidasFiltradas.reduce((s, n) => s + Number(n.valor_honorarios || 0), 0)
  const totalComissaoJulia = concluidasFiltradas.reduce((s, n) => s + comissaoDe(n), 0)
  const comissaoPendente = concluidasFiltradas.reduce((s, n) => s + pendenteDe(n), 0)

  const abrirEdicaoNeg = (n) => {
    setNegForm({
      valor_divida_atualizado: n.valor_divida_atualizado ?? '',
      valor_final_acordo: n.valor_final_acordo ?? '',
      valor_honorarios: n.valor_honorarios ?? '',
      data_formalizacao: String(n.data_formalizacao).slice(0, 10),
      responsavel: n.responsavel || '',
    })
    setEditNeg(n)
  }

  const salvarEdicaoNeg = async (e) => {
    e.preventDefault()
    const updates = {
      valor_divida_atualizado: negForm.valor_divida_atualizado !== '' ? parseFloat(negForm.valor_divida_atualizado) : null,
      valor_final_acordo: parseFloat(negForm.valor_final_acordo) || 0,
      valor_honorarios: parseFloat(negForm.valor_honorarios) || 0,
      data_formalizacao: negForm.data_formalizacao,
      responsavel: negForm.responsavel.trim() || null,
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
    const cols = ['Cliente', 'Data da formalização', 'Valor do acordo', 'Honorários do escritório', 'Comissão (5%)', 'Pagamento', 'Próx. pagamento previsto', 'Parcelas repassadas', 'Comissão pendente', 'Responsável']
    const linhas = concluidasFiltradas.map(n => {
      const total = totalParcelasDe(n)
      const prox = proximaDataDe(n)
      return [
        nomePorCliente[n.cliente_id] || '—',
        fmtData(n.data_formalizacao),
        fmtMoeda(n.valor_final_acordo),
        fmtMoeda(n.valor_honorarios),
        fmtMoeda(comissaoDe(n)),
        total > 1 ? `Parcelado ${total}x` : 'À vista',
        prox ? fmtData(prox) : '',
        `${repassadasDe(n)}/${total}`,
        fmtMoeda(pendenteDe(n)),
        n.responsavel || '',
      ]
    })
    linhas.push(['TOTAL', '', fmtMoeda(totalAcordoConc), fmtMoeda(totalHonorConc), fmtMoeda(totalComissaoJulia), '', '', '', fmtMoeda(comissaoPendente), ''])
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

    // Filtro de nicho
    let nichoMatch = true
    if (nichoFilter === '__sem__') {
      nichoMatch = !cliente.nicho
    } else if (nichoFilter !== 'todos') {
      nichoMatch = cliente.nicho === nichoFilter
    }

    // Filtro de busca
    const searchMatch =
      cliente.nome.toLowerCase().includes(searchTerm.toLowerCase()) ||
      cliente.cpf_cnpj.includes(searchTerm)

    return statusMatch && valorMatch && mesMatch && respMatch && nichoMatch && searchMatch
  })

  const stats = {
    emNegociacao: clientes.filter(c => c.status === 'em-negociacao').length,
    concluidas: clientes.filter(c => c.status === 'concluido').length,
    comValor: clientes.filter(c => c.valor_disponivel && c.valor_disponivel > 0).length,
  }

  const exportarCSV = () => {
    const cols = ['Nome', 'Responsável', 'Nicho', 'CPF/CNPJ', 'Telefone', 'Email', 'Banco', 'Tipo de dívida',
      'Status', 'Valor atualizado', '% Honorários', 'Último contato', 'Observações']
    const linhas = filteredClientes.map(c => [
      c.nome, c.responsavel || '', c.nicho || '', c.cpf_cnpj, c.telefone, c.email, c.banco, c.tipo_divida,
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
                <p className="editneg-dica">As parcelas e o repasse são gerenciados no botão <strong>Repasse</strong> da tabela.</p>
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
        const somaHonor = parcelasEdit.reduce((s, p) => s + (parseFloat(p.valor_honorarios) || 0), 0)
        const comissaoTotal = somaHonor * COMISSAO_JULIA
        const jaRep = parcelasEdit.filter(p => p.repassado).reduce((s, p) => s + (parseFloat(p.valor_honorarios) || 0) * COMISSAO_JULIA, 0)
        const pend = comissaoTotal - jaRep
        return (
          <div className="modal-overlay" onClick={() => setRepasseNeg(null)}>
            <div className="modal-content modal-wide" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2>Parcelas e repasse</h2>
                <button onClick={() => setRepasseNeg(null)} className="close-button">×</button>
              </div>
              <div className="parcelas-manager">
                <p className="editneg-cliente">{nomePorCliente[rn.cliente_id] || 'Cliente'}</p>
                <div className="repasse-resumo">
                  <span>Honorários (soma): <strong>R$ {fmtMoeda(somaHonor)}</strong></span>
                  <span>Comissão total (5%): <strong>R$ {fmtMoeda(comissaoTotal)}</strong></span>
                  <span>Já repassado: <strong>R$ {fmtMoeda(jaRep)}</strong></span>
                  <span className="pend">Pendente: <strong>R$ {fmtMoeda(pend)}</strong></span>
                </div>
                <p className="repasse-dica">O advogado define o valor de cada parcela (pode ter entrada), a data prevista do pagamento, e marca quando o repasse dos 5% foi feito (com a data).</p>

                <div className="parcelas-tabela">
                  <div className="parc-head">
                    <span>Descrição</span>
                    <span>Valor honorários</span>
                    <span>Comissão 5%</span>
                    <span>Data prevista</span>
                    <span>Repassado?</span>
                    <span>Data do repasse</span>
                    <span></span>
                  </div>
                  {parcelasEdit.map((p, i) => (
                    <div className={`parc-row ${p.repassado ? 'paga' : ''}`} key={p.id || `novo-${i}`}>
                      <input type="text" value={p.descricao || ''} placeholder="Entrada / Parcela 1"
                        onChange={(e) => editParc(i, 'descricao', e.target.value)} />
                      <input type="number" step="0.01" value={p.valor_honorarios} placeholder="R$ 0,00"
                        onChange={(e) => editParc(i, 'valor_honorarios', e.target.value)} />
                      <span className="parc-com">R$ {fmtMoeda((parseFloat(p.valor_honorarios) || 0) * COMISSAO_JULIA)}</span>
                      <input type="date" value={p.data_prevista || ''}
                        onChange={(e) => editParc(i, 'data_prevista', e.target.value)} />
                      <input type="checkbox" checked={!!p.repassado}
                        onChange={(e) => toggleRepassadoLocal(i, e.target.checked)} />
                      <input type="date" value={p.data_repasse || ''} disabled={!p.repassado}
                        onChange={(e) => editParc(i, 'data_repasse', e.target.value)} />
                      <button type="button" className="parc-remover" title="Remover parcela"
                        onClick={() => removerParc(i)}>×</button>
                    </div>
                  ))}
                </div>

                <button type="button" className="btn-exportar btn-add-parc" onClick={adicionarParc}>+ Adicionar parcela</button>

                <div className="form-actions">
                  <button type="button" className="btn-submit" disabled={salvandoParc} onClick={salvarParcelas}>
                    {salvandoParc ? 'Salvando...' : 'Salvar'}
                  </button>
                  <button type="button" className="btn-cancel" onClick={() => setRepasseNeg(null)}>Cancelar</button>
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
              <label>Nicho</label>
              <select value={nichoFilter} onChange={(e) => setNichoFilter(e.target.value)}>
                <option value="todos">Todos</option>
                {NICHOS.map(nk => <option key={nk} value={nk}>{nk}</option>)}
                <option value="__sem__">Sem nicho</option>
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
                  <th>Nicho</th>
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
                    <td colSpan="8" className="empty-message">
                      Nenhum cliente encontrado
                    </td>
                  </tr>
                ) : (
                  filteredClientes.map(cliente => (
                    <tr key={cliente.id}>
                      <td className="cliente-name">{cliente.nome}</td>
                      <td>{cliente.responsavel || '—'}</td>
                      <td>{cliente.nicho || '—'}</td>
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
                      <th>Data prevista</th>
                      <th className="col-repasse">Repasse</th>
                      <th>Responsável</th>
                      <th>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {concluidasFiltradas.length === 0 ? (
                      <tr><td colSpan="9" className="empty-message">Nenhuma negociação concluída neste período</td></tr>
                    ) : (
                      concluidasFiltradas.map(n => {
                        const total = totalParcelasDe(n)
                        const feitas = repassadasDe(n)
                        const completo = total > 0 && feitas >= total
                        const prox = proximaDataDe(n)
                        return (
                        <tr key={n.id} className={completo ? 'repasse-ok' : ''}>
                          <td className="cliente-name">{nomePorCliente[n.cliente_id] || '—'}</td>
                          <td>{fmtData(n.data_formalizacao)}</td>
                          <td>R$ {fmtMoeda(n.valor_final_acordo)}</td>
                          <td>R$ {fmtMoeda(n.valor_honorarios)}</td>
                          <td className="col-comissao">R$ {fmtMoeda(comissaoDe(n))}</td>
                          <td>{prox ? fmtData(prox) : (completo ? 'quitado' : '—')}</td>
                          <td className="col-repasse">
                            <button type="button" className={`btn-repasse ${completo ? 'ok' : ''}`}
                              onClick={() => abrirRepasse(n)}>
                              {total <= 1
                                ? (completo ? 'Repassado ✓' : 'Pendente')
                                : `${feitas}/${total} ${completo ? '✓' : `· falta R$ ${fmtMoeda(pendenteDe(n))}`}`}
                            </button>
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
