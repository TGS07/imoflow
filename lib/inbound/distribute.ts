import type { SupabaseClient } from '@supabase/supabase-js'

// Divisão de leads entre contas (ex.: SATUS3 e Carolina). Ligações com o
// mesmo `distribution_group` partilham todas as leads que chegam a qualquer
// uma delas, venham de que campanha vierem:
//   1. se o contacto já existe numa das contas do grupo → vai para essa
//      (não duplicar a mesma pessoa em duas contas);
//   2. senão, à vez: a ligação que recebeu há mais tempo leva esta.
// Em caso de erro, fica na ligação original — nunca se perde a lead.

export type DistributableWebhook = {
  id: string
  agency_id: string
  distribution_group: string | null
}

const last9 = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '').slice(-9)

export async function pickDistributionTarget<W extends DistributableWebhook>(
  supabase: SupabaseClient,
  webhook: W,
  selectColumns: string,
  contact: { email: string | null; phone: string | null },
): Promise<W> {
  if (!webhook.distribution_group) return webhook
  try {
    const { data: group } = await supabase
      .from('lead_webhooks')
      .select(`${selectColumns}, last_distributed_at, created_at`)
      .eq('distribution_group', webhook.distribution_group)
      .eq('is_active', true)
    const members = (group ?? []) as unknown as (W & { last_distributed_at: string | null; created_at: string })[]
    if (members.length <= 1) return webhook

    // 1. Contacto já existente numa das contas do grupo
    const agencyIds = [...new Set(members.map(m => m.agency_id))]
    const filters = [
      contact.email ? `email.ilike.${contact.email.replace(/[%_,()]/g, '')}` : null,
      contact.phone ? 'phone.not.is.null' : null,
    ].filter(Boolean).join(',')
    if (filters) {
      const { data: people } = await supabase
        .from('people')
        .select('agency_id, phone, email')
        .in('agency_id', agencyIds)
        .or(filters)
      const target9 = last9(contact.phone)
      const existing = (people ?? []).find(p =>
        (contact.email && p.email?.toLowerCase() === contact.email.toLowerCase()) ||
        (target9.length === 9 && last9(p.phone) === target9)
      )
      if (existing) {
        const sticky = members.find(m => m.agency_id === existing.agency_id)
        if (sticky) return sticky
      }
    }

    // 2. À vez: quem recebeu há mais tempo (ou nunca recebeu)
    const next = [...members].sort((a, b) => {
      const ta = a.last_distributed_at ? Date.parse(a.last_distributed_at) : 0
      const tb = b.last_distributed_at ? Date.parse(b.last_distributed_at) : 0
      return ta - tb || Date.parse(a.created_at) - Date.parse(b.created_at)
    })[0]
    await supabase.from('lead_webhooks').update({ last_distributed_at: new Date().toISOString() }).eq('id', next.id)
    return next
  } catch (err) {
    console.error('[inbound-leads] distribution failed, keeping original webhook', err)
    return webhook
  }
}
