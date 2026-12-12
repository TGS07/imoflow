import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { isWhatsAppConfigured } from '@/lib/whatsapp/send'
import { isSmsConfigured, normalizePhone } from '@/lib/sms/gateway'

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase
    .from('users')
    .select('agency_id')
    .eq('id', user.id)
    .single()
  if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 })

  const { data, error } = await supabase
    .from('agencies')
    .select('id, name, email, logo_url, email_from_name, email_reply_to, followup_first_days, followup_second_days, onboarding_completed, onboarding_state, feed_token, lead_sms_phones')
    .eq('id', profile.agency_id)
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ...data, whatsapp_configured: isWhatsAppConfigured(), sms_configured: isSmsConfigured() })
}

export async function PATCH(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase
    .from('users')
    .select('agency_id, role')
    .eq('id', user.id)
    .single()
  if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 })
  if (profile.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  let body: {
    name?: string
    logo_url?: string | null
    email_from_name?: string | null
    email_reply_to?: string | null
    followup_first_days?: number
    followup_second_days?: number
    lead_sms_phones?: string[] | string
  }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const updates: Record<string, string | number | null | string[]> = {}
  if ('name' in body) {
    const name = body.name?.trim() || ''
    if (!name || name.length > 200) {
      return NextResponse.json({ error: 'name inválido (1–200 caracteres)' }, { status: 400 })
    }
    updates.name = name
  }
  if ('logo_url' in body) {
    updates.logo_url = body.logo_url?.trim() || null
  }
  if ('email_from_name' in body) {
    updates.email_from_name = body.email_from_name?.trim() || null
  }
  if ('email_reply_to' in body) {
    const replyTo = body.email_reply_to?.trim() || null
    if (replyTo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo)) {
      return NextResponse.json({ error: 'email_reply_to inválido' }, { status: 400 })
    }
    updates.email_reply_to = replyTo
  }
  if ('followup_first_days' in body) {
    const n = Number(body.followup_first_days)
    if (!Number.isInteger(n) || n < 1 || n > 365) {
      return NextResponse.json({ error: 'followup_first_days inválido (1–365)' }, { status: 400 })
    }
    updates.followup_first_days = n
  }
  if ('followup_second_days' in body) {
    const n = Number(body.followup_second_days)
    if (!Number.isInteger(n) || n < 1 || n > 365) {
      return NextResponse.json({ error: 'followup_second_days inválido (1–365)' }, { status: 400 })
    }
    updates.followup_second_days = n
  }

  if ('lead_sms_phones' in body) {
    const raw = Array.isArray(body.lead_sms_phones) ? body.lead_sms_phones : String(body.lead_sms_phones ?? '').split(/[,;\n]/)
    const phones: string[] = []
    for (const r of raw) {
      if (!String(r).trim()) continue
      const n = normalizePhone(String(r))
      if (!n) return NextResponse.json({ error: `Número inválido: ${r}` }, { status: 400 })
      if (!phones.includes(n)) phones.push(n)
    }
    if (phones.length > 2) return NextResponse.json({ error: 'Máximo 2 números' }, { status: 400 })
    updates.lead_sms_phones = phones
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 })
  }

  const { data, error } = await supabase
    .from('agencies')
    .update(updates)
    .eq('id', profile.agency_id)
    .select('id, name, email, logo_url, email_from_name, email_reply_to, followup_first_days, followup_second_days, onboarding_completed, onboarding_state, feed_token, lead_sms_phones')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}
