'use client'
import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { DndContext, DragEndEvent, DragOverlay, DragStartEvent, PointerSensor, useSensor, useSensors, useDroppable, pointerWithin, rectIntersection, type CollisionDetection } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Lead, PipelineStage, PipelineCardField, Pipeline, PipelineCardSort, PipelineDaysMode } from '@/types'
import { useRouter } from 'next/navigation'
import { createPortal } from 'react-dom'
import { ContactTypeChips } from '@/components/contacts/ContactTypeChips'
import { CardPropertyModal } from '@/components/pipeline/CardPropertyModal'
import { CardHoverPreview } from '@/components/pipeline/CardHoverPreview'
import { Icon } from '@/components/ui/Icon'
import type { ContactPropertyCandidate } from '@/lib/pipeline/resolve-contact-property'
import { cardFieldValue, daysInStage, daysSinceLastContact, type PipelineCardFields } from '@/lib/pipeline/card-fields'
import { daysUntil, nextCallLabel, temperatureMeta, temperatureRank } from '@/lib/contacts/engagement'

// Aparência do card definida na pipeline
export type CardAppearance = { daysMode: PipelineDaysMode; borderColor: string | null }

const ACCENT_VISITS_MANY = '#16A34A'
const ACCENT_VISITS_FEW = '#EA8A1A'

// Cor do border: temperatura do contacto > estado de visitas do imóvel > cor da pipeline
function cardAccent(lead: Lead, borderColor: string | null): { color: string; green: boolean } | null {
  const green = lead.visit_activity === 'muitas'
  const temp = temperatureMeta(lead.people?.temperature)
  if (temp) return { color: temp.color, green }
  if (green) return { color: ACCENT_VISITS_MANY, green }
  if (lead.visit_activity === 'poucas' || lead.visit_activity === 'nenhuma') return { color: ACCENT_VISITS_FEW, green: false }
  if (borderColor) return { color: borderColor, green: false }
  return null
}

const DAYS_GREEN_MAX = 5
const DAYS_AMBER_MAX = 14

function daysPillColor(days: number): string {
  if (days <= DAYS_GREEN_MAX) return 'kanban-days-green'
  if (days <= DAYS_AMBER_MAX) return 'kanban-days-amber'
  return 'kanban-days-red'
}

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #9B7B3C, #C9A84C)',
  'linear-gradient(135deg, #6B8E6B, #8FBC8F)',
  'linear-gradient(135deg, #7B6BA0, #A08BCF)',
  'linear-gradient(135deg, #8B6B5B, #B8907E)',
  'linear-gradient(135deg, #5B7B9B, #7BAACF)',
  'linear-gradient(135deg, #9B5B6B, #CF8B9F)',
  'linear-gradient(135deg, #7B8B5B, #A0B87E)',
  'linear-gradient(135deg, #8B7B5B, #CFBA8B)',
]

function avatarGradient(name: string): string {
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = ((hash << 5) - hash + name.charCodeAt(i)) | 0
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length]
}

const CHIP_FIELDS = new Set<PipelineCardField>(['zone', 'typology', 'property_type', 'call_status', 'source'])
const CONTACT_FIELDS = new Set<PipelineCardField>(['phone', 'email'])
const PROPERTY_FIELDS = new Set<PipelineCardField>(['property', 'property_ref'])

function LeadCard({ lead, isDragging, onOpenContact, cardFields, appearance, onDuplicated, onEditProperty, onHoverStart, onHoverEnd, selected, onSelect, onRemove }: {
  lead: Lead; isDragging?: boolean; onOpenContact?: (personId: string, leadId: string) => void; cardFields: PipelineCardFields; appearance: CardAppearance; onDuplicated?: () => void; onEditProperty?: (lead: Lead) => void; onHoverStart?: (lead: Lead) => void; onHoverEnd?: () => void
  selected?: boolean; onSelect?: (id: string, checked: boolean) => void; onRemove?: (id: string) => void
}) {
  const router = useRouter()
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: lead.id })
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }
  const initials = (lead.people?.name ?? lead.name).split(' ').map((n: string) => n[0]).slice(0, 2).join('')

  const fields = cardFields.all
  const [notesExpanded, setNotesExpanded] = useState(false)
  const [notesTruncated, setNotesTruncated] = useState(false)
  const notesRef = useRef<HTMLSpanElement>(null)
  const [duplicating, setDuplicating] = useState(false)

  async function duplicateCard(e: React.MouseEvent) {
    e.stopPropagation()
    if (!confirm('Duplicar este card? Cria uma nova entrada para o mesmo contacto, sem imóvel associado.')) return
    setDuplicating(true)
    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: lead.name, email: lead.email, phone: lead.phone, source: lead.source,
          zone: lead.zone, typology: lead.typology, budget: lead.budget, notes: lead.notes,
          person_id: lead.person_id, organization_id: lead.organization_id, property_id: null,
          pipeline_id: lead.pipeline_id, stage_id: lead.stage_id,
        }),
      })
      if (res.ok) onDuplicated?.()
    } finally { setDuplicating(false) }
  }

  const nameVal = lead.people?.name ?? lead.name
  const rawValue = lead.deal_value ?? lead.budget ?? 0
  const budgetVal = rawValue > 0
    ? rawValue >= 1_000_000 ? `${(rawValue / 1_000_000).toFixed(1)}M€` : `${(rawValue / 1_000).toFixed(0)}K€`
    : null
  const days = daysInStage(lead)
  const contactDays = daysSinceLastContact(lead)
  const nextCallAt = lead.people?.next_call_at ?? null
  const callDue = nextCallAt ? daysUntil(nextCallAt) <= 0 : false
  const accent = cardAccent(lead, appearance.borderColor)
  const traits = fields.includes('traits') ? (lead.people?.traits ?? []) : []

  const contactRows: { field: PipelineCardField; icon: string; value: string }[] = []
  const chipItems: { field: PipelineCardField; value: string }[] = []
  const propertyRows: { field: PipelineCardField; value: string }[] = []
  let notesVal: string | null = null
  let showValue = false

  for (const f of fields) {
    if (f === 'name' || f === 'traits') continue
    const val = cardFieldValue(lead, f)
    if (!val) continue

    if (CONTACT_FIELDS.has(f)) {
      contactRows.push({ field: f, icon: f === 'phone' ? '📞' : '✉️', value: val })
    } else if (CHIP_FIELDS.has(f)) {
      chipItems.push({ field: f, value: val })
    } else if (PROPERTY_FIELDS.has(f)) {
      propertyRows.push({ field: f, value: val })
    } else if (f === 'notes') {
      notesVal = val
    } else if (f === 'value') {
      showValue = true
    }
  }

  // "Ver mais" só aparece quando a nota é cortada (mais de 2 linhas)
  useLayoutEffect(() => {
    const el = notesRef.current
    if (!el || notesExpanded) return
    setNotesTruncated(el.scrollHeight > el.clientHeight + 1)
  }, [notesVal, notesExpanded])

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <div
        onClick={() => {
          if (lead.person_id && onOpenContact) onOpenContact(lead.person_id, lead.id)
          else router.push(`/leads/${lead.id}`)
        }}
        onMouseEnter={() => onHoverStart?.(lead)}
        onMouseLeave={() => onHoverEnd?.()}
        className={`kanban-card${selected ? ' kanban-card-selected' : ''}${isDragging ? ' kanban-card-dragging' : ''}${callDue ? ' kanban-card-call-due' : ''}${accent?.green ? ' kanban-card-accent-green' : ''}${lead.lead_webhook_id ? ' kanban-card-campaign' : ''}`}
        data-accent={accent ? '' : undefined}
        style={accent ? { '--card-accent': accent.color, '--card-accent-soft': `${accent.color}40` } as React.CSSProperties : undefined}
        title={lead.people?.temperature ? `Contacto ${temperatureMeta(lead.people.temperature)?.label.toLowerCase()}` : undefined}
      >
        {/* Row 1: checkbox + avatar + name + type badge + actions */}
        <div className="kanban-card-top">
          {onSelect && (
            <input
              type="checkbox"
              checked={selected}
              onChange={e => { e.stopPropagation(); onSelect(lead.id, e.target.checked) }}
              onClick={e => e.stopPropagation()}
              className="kanban-checkbox"
            />
          )}
          <div className="kanban-card-avatar" style={{ background: avatarGradient(nameVal) }}>{initials}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="kanban-card-name" title={nameVal}>{nameVal}</div>
            {/* Etiquetas por baixo do nome: ao lado, com 2–3 tipos, roubavam
                a largura toda e o nome ficava invisível. */}
            {lead.people?.types && lead.people.types.length > 0 && (
              <div style={{ marginTop: 3 }}>
                <ContactTypeChips types={lead.people.types} size={8} />
              </div>
            )}
          </div>
          <div className="kanban-card-actions">
            <button onClick={duplicateCard} disabled={duplicating} onMouseEnter={() => onHoverEnd?.()} title="Duplicar card" className="icon-btn" style={{ width: 20, height: 20, flexShrink: 0 }}>
              <Icon name="form" size={12} />
            </button>
            <button onClick={e => { e.stopPropagation(); onEditProperty?.(lead) }} onMouseEnter={() => onHoverEnd?.()} title="Imóvel do card" className="icon-btn" style={{ width: 20, height: 20, flexShrink: 0 }}>
              <Icon name="home" size={12} />
            </button>
            {onRemove && (
              <button
                onClick={e => { e.stopPropagation(); onRemove(lead.id) }}
                onMouseEnter={() => onHoverEnd?.()}
                title="Remover da pipeline"
                className="icon-btn"
                style={{ width: 20, height: 20, flexShrink: 0 }}
              >
                <Icon name="close" size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Próxima chamada agendada: dias que faltam (pisca quando chega o dia) */}
        {nextCallAt && (
          <div className={`kc-next-call${callDue ? ' kc-next-call-due' : ''}`} title={`Próxima chamada: ${new Date(nextCallAt + 'T00:00').toLocaleDateString('pt-PT')}`}>
            <span aria-hidden>📞</span>
            <span>{nextCallLabel(nextCallAt)}</span>
          </div>
        )}

        {/* Row 2: contact info (phone, email) */}
        {contactRows.length > 0 && (
          <div className="kc-contact-rows">
            {contactRows.map(r => (
              <div key={r.field} className="kc-contact-row" title={r.value}>
                <span className="kc-contact-icon">{r.icon}</span>
                <span className="kc-contact-val">{r.value}</span>
              </div>
            ))}
          </div>
        )}

        {/* Row 3: chips (zone, typology, property_type, call_status, source) */}
        {chipItems.length > 0 && (
          <div className="kanban-card-badges">
            {chipItems.map(c => (
              <span key={c.field} className="kanban-card-badge" title={c.value}>{c.value}</span>
            ))}
          </div>
        )}

        {/* Row 4: property info */}
        {propertyRows.length > 0 && (
          <div className="kc-property-row">
            <Icon name="home" size={11} style={{ flexShrink: 0, opacity: 0.6 }} />
            <span className="kc-property-val" title={propertyRows.map(r => r.value).join(' · ')}>
              {propertyRows.map(r => r.value).join(' · ')}
            </span>
          </div>
        )}

        {/* Características do contacto (campo ativo na pipeline) */}
        {traits.length > 0 && (
          <div className="kc-traits">
            {traits.map(t => <span key={t} className="kc-trait" title={t}>{t}</span>)}
          </div>
        )}

        {/* Row 5: notes */}
        {notesVal && (
          <div className={`kc-notes${notesExpanded ? ' kc-notes-expanded' : ''}`}>
            <span ref={notesRef} className="kc-notes-text">{notesVal}</span>
            {(notesTruncated || notesExpanded) && (
              <button
                type="button"
                className="kc-notes-more"
                onPointerDown={e => e.stopPropagation()}
                onClick={e => { e.stopPropagation(); setNotesExpanded(o => !o) }}
              >
                {notesExpanded ? 'Ver menos' : 'Ver mais'}
              </button>
            )}
          </div>
        )}

        {/* Footer: value + days */}
        <div className={`kanban-card-footer${!budgetVal && !showValue ? ' kanban-card-footer-no-value' : ''}`}>
          {budgetVal && <span className="kanban-card-value">{budgetVal}</span>}
          <span className="kanban-days-group">
            {appearance.daysMode !== 'last_contact' && (
              <span title="Dias nesta fase" className={`kanban-days-pill ${daysPillColor(days)}`}>
                {appearance.daysMode === 'both' ? `Fase ${days}d` : `${days} dias`}
              </span>
            )}
            {appearance.daysMode !== 'stage' && (
              <span title={lead.last_contact_at ? 'Dias desde a última chamada atendida' : 'Sem chamadas atendidas — dias desde que entrou'} className={`kanban-days-pill ${daysPillColor(contactDays)}`}>
                📞 {appearance.daysMode === 'both' ? `${contactDays}d` : `${contactDays} dias`}
              </span>
            )}
          </span>
        </div>
      </div>
    </div>
  )
}

// O alvo é o que está debaixo do cursor. Com rectIntersection (o default) o
// próprio lugar original do card ganhava enquanto não passasse metade para a
// coluna do lado, e o drop era ignorado.
const collisionDetection: CollisionDetection = args => {
  const hits = pointerWithin(args)
  return hits.length > 0 ? hits : rectIntersection(args)
}

function DroppableColumn({ id, children }: { id: string; children: React.ReactNode }) {
  const { setNodeRef } = useDroppable({ id })
  return <div ref={setNodeRef} style={{ minHeight: 120, flex: 1, display: 'flex', flexDirection: 'column', gap: 12 }}>{children}</div>
}

function DroppablePipelineTab({ pipeline }: { pipeline: Pipeline; isOver?: boolean }) {
  const { setNodeRef, isOver: dndIsOver } = useDroppable({ id: `pipeline-tab-${pipeline.id}` })
  return (
    <div
      ref={setNodeRef}
      className={`pipeline-drop-zone${dndIsOver ? ' pipeline-drop-zone-over' : ''}`}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="pipeline-drop-icon">
        <path d="M16 3h5v5"/><path d="m21 3-9 9"/><path d="M21 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h6"/>
      </svg>
      <span className="pipeline-drop-name">{pipeline.name}</span>
    </div>
  )
}

// O menu é renderizado num portal no <body> com posição fixa: dentro da barra
// (transform + max-height) ficava por baixo das colunas em Safaris mais antigos.
function BulkDropdown({ label, icon, items, onSelect }: {
  label: string; icon: React.ReactNode
  items: { id: string; name: string }[]
  onSelect: (id: string) => void
}) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const open = pos !== null

  function toggle() {
    if (open) { setPos(null); return }
    const r = triggerRef.current?.getBoundingClientRect()
    if (r) setPos({ top: r.bottom + 4, left: r.left })
  }

  useEffect(() => {
    if (!open) return
    function close(e: MouseEvent) {
      const t = e.target as Node
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return
      setPos(null)
    }
    function dismiss() { setPos(null) }
    document.addEventListener('mousedown', close)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', dismiss, true)
    return () => {
      document.removeEventListener('mousedown', close)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  }, [open])

  return (
    <div style={{ position: 'relative' }}>
      <button ref={triggerRef} onClick={toggle} className="bulk-dropdown-trigger">
        {icon}
        <span>{label}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
      </button>
      {pos && createPortal(
        <div ref={menuRef} className="bulk-dropdown-menu" style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 1000 }}>
          {items.map(it => (
            <button key={it.id} className="bulk-dropdown-item" onClick={() => { onSelect(it.id); setPos(null) }}>
              {it.name}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  )
}

type Props = {
  initialLeads: Lead[]
  stages: PipelineStage[]
  pipelines?: Pipeline[]
  currentPipelineId?: string | null
  onOpenContact?: (personId: string, leadId: string) => void
  cardFields: PipelineCardFields
  cardSort?: PipelineCardSort
  appearance?: CardAppearance
  onDuplicated?: () => void
  onCardUpdated?: () => void
}

const DEFAULT_APPEARANCE: CardAppearance = { daysMode: 'stage', borderColor: null }

export function KanbanBoard({ initialLeads, stages, pipelines, currentPipelineId, onOpenContact, cardFields, cardSort = 'oldest_first', appearance = DEFAULT_APPEARANCE, onDuplicated, onCardUpdated }: Props) {
  const router = useRouter()
  const [leads, setLeads] = useState(initialLeads)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [editingProperty, setEditingProperty] = useState<Lead | null>(null)
  const [hoveredLead, setHoveredLead] = useState<Lead | null>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  function handleSelect(id: string, checked: boolean) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (checked) next.add(id); else next.delete(id)
      return next
    })
  }

  function clearSelection() { setSelectedIds(new Set()) }

  async function bulkMoveToStage(stageId: string) {
    const ids = [...selectedIds]
    const previous = [...leads]
    setLeads(prev => prev.map(l => ids.includes(l.id) ? { ...l, stage_id: stageId, stage_entered_at: new Date().toISOString() } : l))
    clearSelection()
    const res = await fetch('/api/leads/bulk', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, stage_id: stageId }),
    })
    if (!res.ok) setLeads(previous)
  }

  async function bulkMoveToPipeline(pipelineId: string) {
    const ids = [...selectedIds]
    const previous = [...leads]
    setLeads(prev => prev.filter(l => !ids.includes(l.id)))
    clearSelection()
    const results = await Promise.all(
      ids.map(id => fetch(`/api/leads/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pipeline_id: pipelineId }),
      }))
    )
    if (results.some(r => !r.ok)) setLeads(previous)
    else onCardUpdated?.()
  }

  function selectColumn(stageId: string) {
    const stageLeadIds = leads.filter(l => l.stage_id === stageId).map(l => l.id)
    setSelectedIds(prev => {
      const next = new Set(prev)
      const allSelected = stageLeadIds.every(id => next.has(id))
      if (allSelected) stageLeadIds.forEach(id => next.delete(id))
      else stageLeadIds.forEach(id => next.add(id))
      return next
    })
  }

  async function bulkRemove() {
    if (!confirm(`Remover ${selectedIds.size} card(s) da pipeline? Os contactos não serão eliminados.`)) return
    const ids = [...selectedIds]
    const previous = [...leads]
    setLeads(prev => prev.filter(l => !ids.includes(l.id)))
    clearSelection()
    const res = await fetch('/api/leads/bulk', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, remove: true }),
    })
    if (!res.ok) setLeads(previous)
    else onCardUpdated?.()
  }

  async function removeCard(id: string) {
    if (!confirm('Remover da pipeline? O contacto não será eliminado.')) return
    const previous = [...leads]
    setLeads(prev => prev.filter(l => l.id !== id))
    const res = await fetch(`/api/leads/${id}`, { method: 'DELETE' })
    if (!res.ok) setLeads(previous)
    else onCardUpdated?.()
  }

  function handleCardHoverStart(lead: Lead) {
    if (activeId) return
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    hoverTimer.current = setTimeout(() => setHoveredLead(lead), 4000)
  }

  function handleCardHoverEnd() {
    if (hoverTimer.current) { clearTimeout(hoverTimer.current); hoverTimer.current = null }
  }

  function openLead(lead: Lead) {
    if (lead.person_id && onOpenContact) onOpenContact(lead.person_id, lead.id)
    else router.push(`/leads/${lead.id}`)
  }

  async function updateCardProperty(patch: { property_id: string | null; zone?: string | null; typology?: string | null; budget?: number | null }) {
    if (!editingProperty) return
    const res = await fetch(`/api/leads/${editingProperty.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    if (res.ok) { setEditingProperty(null); onCardUpdated?.() }
    else alert('Erro ao atualizar o imóvel do card.')
  }

  useEffect(() => { setLeads(initialLeads) }, [initialLeads])
  useEffect(() => { clearSelection() }, [currentPipelineId])

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }))
  const visibleStages = stages.filter(s => !s.is_lost)
  const otherPipelines = (pipelines ?? []).filter(p => p.id !== currentPipelineId)

  function getStageLeads(stageId: string) {
    // Ordem conforme a definição da pipeline: tempo na fase, ou mais quentes
    // primeiro (empate → há mais tempo na fase em cima)
    const dir = cardSort === 'newest_first' ? -1 : 1
    const byTime = (a: Lead, b: Lead) => dir * (new Date(a.stage_entered_at).getTime() - new Date(b.stage_entered_at).getTime())
    return leads
      .filter(l => l.stage_id === stageId)
      .sort((a, b) => cardSort === 'hottest_first'
        ? (temperatureRank(a.people?.temperature) - temperatureRank(b.people?.temperature)) || byTime(a, b)
        : byTime(a, b))
  }

  function handleDragStart(event: DragStartEvent) {
    setActiveId(event.active.id as string)
    if (hoverTimer.current) { clearTimeout(hoverTimer.current); hoverTimer.current = null }
    setHoveredLead(null)
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    setActiveId(null)
    if (!over) return

    const draggedLead = leads.find(l => l.id === active.id)
    if (!draggedLead) return

    const overId = over.id as string

    // Cross-pipeline drop
    if (overId.startsWith('pipeline-tab-')) {
      const targetPipelineId = overId.replace('pipeline-tab-', '')
      const previous = [...leads]
      setLeads(prev => prev.filter(l => l.id !== draggedLead.id))
      const res = await fetch(`/api/leads/${draggedLead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pipeline_id: targetPipelineId }),
      })
      if (!res.ok) setLeads(previous)
      else onCardUpdated?.()
      return
    }

    // Same-pipeline stage move
    const targetStageId = stages.find(s => s.id === overId)?.id
      ?? leads.find(l => l.id === overId)?.stage_id

    if (!targetStageId || targetStageId === draggedLead.stage_id) return

    const previous = [...leads]
    setLeads(prev => prev.map(l => l.id === draggedLead.id ? { ...l, stage_id: targetStageId, stage_entered_at: new Date().toISOString() } : l))
    const res = await fetch(`/api/leads/${draggedLead.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage_id: targetStageId }),
    })
    if (!res.ok) setLeads(previous)
  }

  const activeLead = activeId ? leads.find(l => l.id === activeId) : null

  function getColumnTotal(stageId: string): number {
    return getStageLeads(stageId).reduce((sum, l) => sum + (l.deal_value ?? l.budget ?? 0), 0)
  }

  return (
    <>
      <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        {/* Cross-pipeline drop targets (visible during drag only) */}
        {activeId && otherPipelines.length > 0 && (
          <div className="pipeline-drop-bar">
            <span className="pipeline-drop-label">Mover para:</span>
            {otherPipelines.map(p => (
              <DroppablePipelineTab key={p.id} pipeline={p} />
            ))}
          </div>
        )}

        {/* Bulk action bar */}
        <div className={`kanban-bulk-bar${selectedIds.size > 0 ? ' kanban-bulk-bar-visible' : ''}`}>
          <div className="bulk-bar-count">
            <span className="bulk-bar-number">{selectedIds.size}</span>
            <span className="bulk-bar-label">selecionado{selectedIds.size > 1 ? 's' : ''}</span>
            <button onClick={clearSelection} className="bulk-bar-clear" title="Limpar seleção" aria-label="Limpar seleção">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
            </button>
          </div>
          <div className="bulk-bar-actions">
            <BulkDropdown
              label="Mover para fase…"
              icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>}
              items={visibleStages.map(s => ({ id: s.id, name: s.name }))}
              onSelect={bulkMoveToStage}
            />
            {otherPipelines.length > 0 && (
              <BulkDropdown
                label="Enviar para pipeline…"
                icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 3h5v5"/><path d="m21 3-9 9"/><path d="M21 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h6"/></svg>}
                items={otherPipelines.map(p => ({ id: p.id, name: p.name }))}
                onSelect={bulkMoveToPipeline}
              />
            )}
            <button onClick={bulkRemove} className="bulk-bar-remove" title="Remover selecionados">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
              <span>Remover</span>
            </button>
          </div>
        </div>

        <div className={`stagger kanban-board${selectedIds.size > 0 ? ' kanban-has-selection' : ''}`} style={{ display: 'flex', gap: 16, overflowX: 'auto', padding: '4px 0', minHeight: 'calc(100vh - 140px)' }}>
          {visibleStages.map(stage => {
            const stageLeads = getStageLeads(stage.id)
            const columnTotal = getColumnTotal(stage.id)
            return (
              <div key={stage.id} id={stage.id} className="kanban-column">
                <div className="kanban-col-header">
                  {stageLeads.length > 0 && (
                    <input
                      type="checkbox"
                      checked={stageLeads.every(l => selectedIds.has(l.id))}
                      onChange={() => selectColumn(stage.id)}
                      title="Selecionar toda a coluna"
                      className="kanban-col-checkbox"
                    />
                  )}
                  <div className="kanban-col-dot" style={{ background: stage.color || 'var(--muted)' }} />
                  <span className="kanban-col-name">{stage.name}</span>
                  <span className="kanban-col-count">{stageLeads.length}</span>
                  {columnTotal > 0 && (
                    <span className="kanban-col-total">{columnTotal >= 1_000_000 ? `${(columnTotal / 1_000_000).toFixed(1)}M€` : `${(columnTotal / 1_000).toFixed(0)}K€`}</span>
                  )}
                </div>
                <SortableContext items={stageLeads.map(l => l.id)} strategy={verticalListSortingStrategy}>
                  <DroppableColumn id={stage.id}>
                    {stageLeads.length === 0 && (
                      <div className="kanban-col-empty">Sem negócios</div>
                    )}
                    {stageLeads.map(lead => (
                      <LeadCard
                        key={lead.id} lead={lead} isDragging={lead.id === activeId}
                        onOpenContact={onOpenContact} cardFields={cardFields} appearance={appearance}
                        onDuplicated={onDuplicated} onEditProperty={setEditingProperty}
                        onHoverStart={handleCardHoverStart} onHoverEnd={handleCardHoverEnd}
                        selected={selectedIds.has(lead.id)} onSelect={handleSelect}
                        onRemove={removeCard}
                      />
                    ))}
                  </DroppableColumn>
                </SortableContext>
              </div>
            )
          })}
        </div>
        <DragOverlay>
          {activeLead && <LeadCard lead={activeLead} onOpenContact={onOpenContact} cardFields={cardFields} appearance={appearance} onDuplicated={onDuplicated} onEditProperty={setEditingProperty} />}
        </DragOverlay>
      </DndContext>
      {editingProperty && (
        <CardPropertyModal
          currentPropertyId={editingProperty.property_id}
          currentPropertyLabel={editingProperty.properties ? (editingProperty.properties.reference ?? editingProperty.properties.title) : null}
          personId={editingProperty.person_id}
          onClose={() => setEditingProperty(null)}
          onSelect={(property: ContactPropertyCandidate) => updateCardProperty({ property_id: property.id, zone: property.zone, typology: property.typology, budget: property.price })}
          onRemove={() => updateCardProperty({ property_id: null })}
        />
      )}
      {hoveredLead && (
        <CardHoverPreview
          lead={hoveredLead}
          cardFields={cardFields}
          onClick={() => { const lead = hoveredLead; setHoveredLead(null); openLead(lead) }}
          onMouseLeave={() => setHoveredLead(null)}
        />
      )}
    </>
  )
}
