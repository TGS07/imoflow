import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { syncNextCallActivity, applyNoteCall } from '@/lib/calendar/next-call-activity'

type LeadWithStage = {
  id: string
  stage_id: string
  pipeline_stages?: { is_won: boolean; is_lost: boolean } | null
  [key: string]: unknown
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data, error } = await supabase
    .from('people')
    .select(`*, leads(id, name, stage_id, pipeline_id, deal_value, expected_close_date, created_at, property_id, properties(id, title, status, price, reference, visit_activity), pipeline_stages(name, color, is_won, is_lost), pipelines(name)),
      pipeline_removals:contact_pipeline_removals(pipeline_id, pipeline_name, removed_at),
      properties_as_seller:properties!seller_id(id, title, status, price, reference, visit_activity),
      properties_as_buyer:properties!buyer_id(id, title, status, price, reference, visit_activity),
      property_consultants(id, properties(id, title, status, price, reference, visit_activity))`)
    .eq('id', id)
    .single()

  if (error) {
    const status = error.code === 'PGRST116' ? 404 : 500
    return NextResponse.json({ error: error.message }, { status })
  }

  // Cadência efetiva de notificação (ver spec
  // 2026-07-28-cadencia-notificacao-contacto-design.md): para cada lead
  // ativo (etapa não ganha/perdida), expor o interval_days da regra
  // `stage_recurring` da etapa atual, se existir. Vai buscar todas as regras
  // `stage_recurring` ativas (RLS já restringe à agência do utilizador,
  // como o resto desta rota) e filtra em JS — mesmo padrão de
  // `matchesTriggerConfig` em lib/automations/engine.ts. Evita N+1: uma
  // query, não uma por lead.
  const leads = (data.leads ?? []) as LeadWithStage[]
  const activeStageIds = new Set(
    leads
      .filter(l => l.pipeline_stages && !l.pipeline_stages.is_won && !l.pipeline_stages.is_lost)
      .map(l => l.stage_id)
  )

  const stageRecurringByStage = new Map<string, number>()
  if (activeStageIds.size > 0) {
    const { data: rules } = await supabase
      .from('automation_rules')
      .select('trigger_config')
      .eq('trigger_type', 'stage_recurring')
      .eq('is_active', true)
    for (const rule of rules ?? []) {
      const cfg = rule.trigger_config as Record<string, unknown>
      const stageId = cfg.stage_id as string | undefined
      const intervalDays = Number(cfg.interval_days ?? 0)
      if (stageId && activeStageIds.has(stageId) && intervalDays > 0) {
        stageRecurringByStage.set(stageId, intervalDays)
      }
    }
  }

  const leadsWithRecurring = leads.map(l => ({
    ...l,
    stage_recurring_days: stageRecurringByStage.get(l.stage_id) ?? null,
  }))

  return NextResponse.json({ ...data, leads: leadsWithRecurring })
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const allowed = [
    'name', 'email', 'phone', 'address', 'notes', 'types', 'financial_capacity', 'source', 'details',
    'assigned_to', 'is_regular', 'birthday', 'regular_interval_days', 'calendar_sync_enabled',
    'is_special', 'special_notify_christmas', 'special_notify_easter', 'special_notify_birthday', 'special_dates',
    'temperature', 'traits', 'next_call_at',
  ] as const
  const update: Record<string, unknown> = {}
  for (const k of allowed) if (k in body) update[k] = body[k]
  if ('traits' in update) {
    update.traits = Array.isArray(update.traits)
      ? [...new Set((update.traits as unknown[]).filter((t): t is string => typeof t === 'string').map(t => t.trim()).filter(Boolean))].slice(0, 20)
      : []
  }

  const { data, error } = await supabase
    .from('people')
    .update(update)
    .eq('id', id)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Próxima chamada → entrada 'chamada' no calendário, no dia/hora escolhidos
  // (next_call_due = ISO com a hora; sem hora vai para o primeiro horário
  // livre de 10 min a partir das 09:00 — ver lib/calendar/call-slots.ts).
  if ('next_call_at' in update) {
    await syncNextCallActivity(
      supabase,
      data,
      (update.next_call_at as string | null) ?? null,
      typeof body.next_call_due === 'string' ? body.next_call_due : null,
      user.id,
    )
  }

  // Manter as notas dos negócios do contacto em sincronia com a ficha
  if ('notes' in update) {
    await supabase.from('leads').update({ notes: update.notes }).eq('person_id', id)
    // "ligar a 25/11 - 17h" nas notas → próxima chamada + calendário
    if (!('next_call_at' in update)) {
      const date = await applyNoteCall(supabase, id, update.notes as string | null, user.id)
      if (date) return NextResponse.json({ ...data, next_call_at: date })
    }
  }

  return NextResponse.json(data)
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { error } = await supabase.from('people').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
