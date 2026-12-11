import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { attachPropertyToPersonLeads, detachPropertyFromPersonLeads } from '@/lib/pipeline/sync-person-property'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data, error } = await supabase
    .from('properties')
    .select(`*, seller:people!seller_id(id, name, phone, email),
      buyer:people!buyer_id(id, name, phone, email),
      leads(id, name, stage_id, deal_value, person_id, created_at, pipeline_stages(name, color), people(name)),
      property_consultants(id, person_id, people(id, name, phone, email))`)
    .eq('id', id)
    .single()

  if (error) {
    const status = error.code === 'PGRST116' ? 404 : 500
    return NextResponse.json({ error: error.message }, { status })
  }
  return NextResponse.json(data)
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const touchesPeople = 'seller_id' in body || 'buyer_id' in body

  // Estado anterior do vendedor/comprador, para sincronizar os cards da
  // pipeline de quem entra e de quem sai.
  const { data: before } = touchesPeople
    ? await supabase.from('properties').select('seller_id, buyer_id, agency_id').eq('id', id).maybeSingle()
    : { data: null }

  const { data, error } = await supabase
    .from('properties')
    .update(body)
    .eq('id', id)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  if (before) {
    for (const key of ['seller_id', 'buyer_id'] as const) {
      if (!(key in body) || before[key] === data[key]) continue
      await detachPropertyFromPersonLeads(supabase, before.agency_id, before[key], id)
      await attachPropertyToPersonLeads(supabase, data[key], id)
    }
  }

  return NextResponse.json(data)
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { error } = await supabase.from('properties').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
