// components/properties/PropertyClosing.tsx
'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from '@/lib/toast'
import { Icon } from '@/components/ui/Icon'

// Quadro «CPCV e Escritura» do imóvel: data de cada ato, o próprio contrato /
// escritura e a lista dos documentos que é preciso juntar para cada um.
// Os ficheiros ficam na tabela documents com category «cpcv:<item>» ou
// «escritura:<item>»; a lista geral «Documentos» do imóvel não os mostra.

type Stage = 'cpcv' | 'escritura'

type Doc = {
  id: string
  name: string
  file_type: string | null
  created_at: string
  url: string | null
  category?: string | null
}

type Item = { key: string; label: string; hint?: string }

const SECTIONS: Record<Stage, { title: string; dateField: 'cpcv_date' | 'escritura_date'; dateLabel: string; main: Item; items: Item[] }> = {
  cpcv: {
    title: 'CPCV',
    dateField: 'cpcv_date',
    dateLabel: 'Data do CPCV',
    main: { key: 'contrato', label: 'CPCV assinado' },
    items: [
      { key: 'caderneta', label: 'Caderneta predial urbana' },
      { key: 'certidao', label: 'Certidão permanente do registo predial' },
      { key: 'licenca', label: 'Licença de utilização' },
      { key: 'certificado_energetico', label: 'Certificado energético' },
      { key: 'ficha_tecnica', label: 'Ficha técnica da habitação', hint: 'Imóveis com licença depois de 2004' },
      { key: 'identificacao', label: 'Identificação de compradores e vendedores' },
      { key: 'sinal', label: 'Comprovativo do sinal' },
    ],
  },
  escritura: {
    title: 'Escritura',
    dateField: 'escritura_date',
    dateLabel: 'Data da escritura',
    main: { key: 'escritura', label: 'Escritura' },
    items: [
      { key: 'caderneta', label: 'Caderneta predial urbana (atualizada)' },
      { key: 'certidao', label: 'Certidão permanente (atualizada)' },
      { key: 'licenca', label: 'Licença de utilização' },
      { key: 'certificado_energetico', label: 'Certificado energético' },
      { key: 'ficha_tecnica', label: 'Ficha técnica da habitação' },
      { key: 'identificacao', label: 'Identificação de compradores e vendedores' },
      { key: 'imt_selo', label: 'Comprovativos de IMT e Imposto do Selo' },
      { key: 'condominio', label: 'Declaração de não dívida ao condomínio' },
      { key: 'distrate', label: 'Distrate / declaração do banco', hint: 'Se houver hipoteca' },
    ],
  },
}

const OTHER: Item = { key: 'outros', label: 'Outros documentos' }

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('pt-PT')
}

export function PropertyClosing({ propertyId, cpcvDate, escrituraDate, onDateChange }: {
  propertyId: string
  cpcvDate: string | null
  escrituraDate: string | null
  onDateChange: (field: 'cpcv_date' | 'escritura_date', value: string | null) => void
}) {
  const [stage, setStage] = useState<Stage>('cpcv')
  const [docs, setDocs] = useState<Doc[]>([])
  const [loading, setLoading] = useState(true)
  const [uploadingKey, setUploadingKey] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingCategory = useRef<string | null>(null)

  const fetchDocs = useCallback(async () => {
    try {
      const res = await fetch(`/api/documents?entity_type=property&entity_id=${propertyId}`)
      if (!res.ok) return
      const data = await res.json() as Doc[]
      setDocs(data.filter(d => d.category?.startsWith('cpcv:') || d.category?.startsWith('escritura:')))
    } finally {
      setLoading(false)
    }
  }, [propertyId])

  useEffect(() => { fetchDocs() }, [fetchDocs])

  function pickFiles(category: string) {
    pendingCategory.current = category
    inputRef.current?.click()
  }

  async function handleFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const category = pendingCategory.current
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!category || files.length === 0) return
    setUploadingKey(category)
    try {
      for (const file of files) {
        const fd = new FormData()
        fd.append('file', file)
        fd.append('entity_type', 'property')
        fd.append('entity_id', propertyId)
        fd.append('category', category)
        const res = await fetch('/api/documents', { method: 'POST', body: fd })
        if (!res.ok) {
          const data = await res.json().catch(() => ({}))
          toast(data.error ?? `Falha ao enviar ${file.name}`, 'error')
        }
      }
      await fetchDocs()
    } finally {
      setUploadingKey(null)
    }
  }

  async function removeDoc(doc: Doc) {
    if (!confirm(`Eliminar "${doc.name}"?`)) return
    const res = await fetch(`/api/documents/${doc.id}`, { method: 'DELETE' })
    if (!res.ok) { toast('Falha ao eliminar documento', 'error'); return }
    setDocs(prev => prev.filter(d => d.id !== doc.id))
  }

  async function saveDate(field: 'cpcv_date' | 'escritura_date', value: string) {
    const v = value || null
    const res = await fetch(`/api/properties/${propertyId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [field]: v }),
    })
    if (!res.ok) { toast('Falha ao guardar a data', 'error'); return }
    onDateChange(field, v)
  }

  const section = SECTIONS[stage]
  const dateValue = stage === 'cpcv' ? cpcvDate : escrituraDate
  const docsFor = (key: string) => docs.filter(d => d.category === `${stage}:${key}`)
  const required = [section.main, ...section.items]
  const done = required.filter(i => docsFor(i.key).length > 0).length

  const labelStyle = { fontSize: 9, letterSpacing: '0.2em', textTransform: 'uppercase' as const, color: 'var(--muted)', marginBottom: 4, fontWeight: 500 }
  const inputStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 7, padding: '7px 10px', fontSize: 12, color: 'var(--text)', outline: 'none', fontFamily: 'var(--font-body)' }

  function stageSummary(s: Stage) {
    const d = s === 'cpcv' ? cpcvDate : escrituraDate
    const sec = SECTIONS[s]
    const n = [sec.main, ...sec.items].filter(i => docs.some(doc => doc.category === `${s}:${i.key}`)).length
    return `${d ? new Date(`${d}T00:00:00`).toLocaleDateString('pt-PT') : 'sem data'} · ${n}/${sec.items.length + 1}`
  }

  function renderRow(item: Item, emphasis = false) {
    const category = `${stage}:${item.key}`
    const files = docsFor(item.key)
    const has = files.length > 0
    const isOther = item.key === OTHER.key
    return (
      <div key={item.key} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', background: emphasis ? 'var(--surface)' : 'transparent' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {!isOther && (
            <span
              aria-label={has ? 'Entregue' : 'Em falta'}
              style={{
                width: 18, height: 18, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: has ? 'rgba(90,158,132,0.15)' : 'transparent',
                border: has ? '1px solid rgba(90,158,132,0.5)' : '1px dashed var(--border)',
                color: '#5A9E84',
              }}
            >
              {has && <Icon name="check" size={11} />}
            </span>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, color: 'var(--text)', fontWeight: emphasis ? 600 : 400 }}>{item.label}</div>
            {item.hint && <div style={{ fontSize: 10, color: 'var(--muted)' }}>{item.hint}</div>}
          </div>
          <button
            onClick={() => pickFiles(category)}
            disabled={uploadingKey !== null}
            className="btn btn-soft btn-sm"
            style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}
          >
            <Icon name="upload" size={12} />
            {uploadingKey === category ? 'A enviar…' : has ? 'Juntar' : 'Anexar'}
          </button>
        </div>
        {files.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6, paddingLeft: isOther ? 0 : 26 }}>
            {files.map(doc => (
              <div key={doc.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                <Icon name={doc.file_type === 'application/pdf' ? 'file-pdf' : doc.file_type?.startsWith('image/') ? 'file-image' : 'file'} size={13} />
                <a
                  href={doc.url ?? undefined}
                  target="_blank"
                  rel="noreferrer"
                  style={{ flex: 1, minWidth: 0, color: 'var(--text)', textDecoration: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {doc.name}
                </a>
                <span style={{ color: 'var(--muted)', flexShrink: 0 }}>{formatDate(doc.created_at)}</span>
                <button
                  onClick={() => removeDoc(doc)}
                  aria-label="Eliminar documento"
                  style={{ background: 'transparent', border: 'none', color: 'var(--muted)', cursor: 'pointer', display: 'flex', padding: 2 }}
                >
                  <Icon name="trash" size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: 24 }}>
      <div className="font-display" style={{ fontSize: 15, marginBottom: 14 }}>CPCV e Escritura</div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 16 }}>
        {(['cpcv', 'escritura'] as Stage[]).map(s => (
          <button
            key={s}
            onClick={() => setStage(s)}
            style={{
              textAlign: 'left', padding: '8px 12px', borderRadius: 8, cursor: 'pointer', fontFamily: 'var(--font-body)',
              border: `1px solid ${stage === s ? 'var(--gold)' : 'var(--border)'}`,
              background: stage === s ? 'rgba(212,175,55,0.08)' : 'transparent',
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{SECTIONS[s].title}</div>
            <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>{loading ? '…' : stageSummary(s)}</div>
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
        <div>
          <div style={labelStyle}>{section.dateLabel}</div>
          <input
            key={`${stage}-${dateValue ?? ''}`}
            type="date"
            style={inputStyle}
            defaultValue={dateValue ?? ''}
            onChange={e => saveDate(section.dateField, e.target.value)}
          />
        </div>
        <div style={{ fontSize: 11, color: done === required.length ? '#5A9E84' : 'var(--muted)', paddingBottom: 8 }}>
          {done}/{required.length} documentos
        </div>
      </div>

      {loading ? (
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>A carregar…</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {renderRow(section.main, true)}
          <div style={{ ...labelStyle, marginTop: 8 }}>Documentos necessários</div>
          {section.items.map(item => renderRow(item))}
          <div style={{ marginTop: 4 }}>{renderRow(OTHER)}</div>
        </div>
      )}

      <input ref={inputRef} type="file" multiple onChange={handleFiles} style={{ display: 'none' }} />
    </div>
  )
}
