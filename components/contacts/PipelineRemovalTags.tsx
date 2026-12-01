'use client'
import type { PipelineRemoval } from '@/types'

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

// Tags vermelhas «Retirado · <pipeline>» — o contacto foi tirado dessa
// pipeline. Com `onDismiss`, cada tag tem um × para a limpar.
export function PipelineRemovalTags({
  removals,
  onDismiss,
  compact = false,
}: {
  removals: PipelineRemoval[] | undefined
  onDismiss?: (pipelineId: string) => void
  compact?: boolean
}) {
  if (!removals || removals.length === 0) return null
  const sorted = [...removals].sort((a, b) => b.removed_at.localeCompare(a.removed_at))
  return (
    <span className="pipeline-removal-tags">
      {sorted.map(r => (
        <span
          key={r.pipeline_id}
          className="pipeline-removal-tag"
          title={`Retirado da pipeline «${r.pipeline_name}» em ${fmtDate(r.removed_at)}`}
        >
          {compact ? `Retirado · ${r.pipeline_name}` : `Retirado da pipeline ${r.pipeline_name} · ${fmtDate(r.removed_at)}`}
          {onDismiss && (
            <button
              type="button"
              aria-label={`Tirar tag da pipeline ${r.pipeline_name}`}
              onClick={e => { e.stopPropagation(); onDismiss(r.pipeline_id) }}
              className="pipeline-removal-tag-x"
            >
              ×
            </button>
          )}
        </span>
      ))}
    </span>
  )
}
