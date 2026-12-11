// app/api/people/[id]/interactions/route.ts
import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import type { InteractionOutcome } from '@/types'
import { OUTCOMES_BY_TYPE, CONTACT_INTERACTION_TYPES, daysUntil } from '@/lib/contacts/engagement'
import { completeNextCallActivity, syncNextCallActivity, todayLisbon } from '@/lib/calendar/next-call-activity'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data, error } = await supabase
    .from('contact_interactions')
    .select('*, users(name, avatar_initials)')
    .eq('person_id', id)
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase.from('users').select('agency_id').eq('id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 })

  const body = await request.json() as { type: string; note?: string; outcome?: string | null }
  const outcome = body.outcome && (OUTCOMES_BY_TYPE[body.type] ?? []).includes(body.outcome as InteractionOutcome)
    ? body.outcome as InteractionOutcome
    : null
  const { data, error } = await supabase
    .from('contact_interactions')
    .insert({ agency_id: profile.agency_id, person_id: id, user_id: user.id, type: body.type, note: body.note || null, outcome })
    .select('*, users(name, avatar_initials)')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // denormalizar última interação no contacto (a temperatura é sempre escolhida
  // à mão). Um contacto feito no dia (ou depois) da "próxima chamada" agendada
  // dá-a por cumprida.
  const personUpdate: Record<string, unknown> = { last_interaction_at: data.created_at }
  if ((CONTACT_INTERACTION_TYPES as readonly string[]).includes(body.type)) {
    const { data: person } = await supabase.from('people').select('next_call_at').eq('id', id).single()
    if (person?.next_call_at && daysUntil(person.next_call_at) <= 0) personUpdate.next_call_at = null
  }
  await supabase.from('people').update(personUpdate).eq('id', id)
  if ('next_call_at' in personUpdate) await completeNextCallActivity(supabase, id)

  // Chamada sem resposta → volta a ligar amanhã, automaticamente: fica a
  // próxima chamada do contacto (calendário + notificação + card a piscar no
  // dia). Se já houver uma marcada para antes disso, mantém-se essa.
  if (body.type === 'chamada' && outcome === 'nao_atendeu') {
    const [y, m, d] = todayLisbon().split('-').map(Number)
    const t = new Date(Date.UTC(y, m - 1, d + 1))
    const tomorrow = t.toISOString().slice(0, 10)
    const { data: person } = await supabase
      .from('people')
      .select('id, name, agency_id, assigned_to, phone, next_call_at')
      .eq('id', id)
      .single()
    const current = person?.next_call_at ?? null
    const keepCurrent = current && current.slice(0, 10) > todayLisbon() && current.slice(0, 10) <= tomorrow
    if (person && !keepCurrent) {
      const { error: nextErr } = await supabase.from('people').update({ next_call_at: tomorrow }).eq('id', id)
      if (nextErr) console.error('Failed to schedule retry call:', nextErr.message)
      else await syncNextCallActivity(supabase, person, tomorrow, null, user.id)
    }
  }

  return NextResponse.json(data, { status: 201 })
}
