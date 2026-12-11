import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveContactPropertyCandidates } from '@/lib/pipeline/resolve-contact-property'

// Mantém os cards da pipeline (leads.property_id) alinhados com as
// associações imóvel↔contacto feitas no contacto ou na ficha do imóvel
// (properties.seller_id / buyer_id / property_consultants). Sem isto, associar
// um imóvel a um contacto não aparecia no card, e o consultor acabava por
// criar contactos duplicados para "ligar" o imóvel.

type LeadRow = {
  id: string
  property_id: string | null
  zone: string | null
  typology: string | null
  budget: number | null
  pipeline_stages: { is_won: boolean; is_lost: boolean } | null
}

async function activeLeadsOf(supabase: SupabaseClient, personId: string): Promise<LeadRow[]> {
  const { data } = await supabase
    .from('leads')
    .select('id, property_id, zone, typology, budget, pipeline_stages(is_won, is_lost)')
    .eq('person_id', personId)
  return ((data ?? []) as unknown as LeadRow[])
    .filter(l => !l.pipeline_stages || (!l.pipeline_stages.is_won && !l.pipeline_stages.is_lost))
}

// Liga o imóvel aos cards ativos da pessoa que ainda não têm imóvel.
// Cards que já têm outro imóvel não são tocados (pode ser um negócio
// diferente). Zona/tipologia/orçamento só são preenchidos se estiverem vazios.
export async function attachPropertyToPersonLeads(
  supabase: SupabaseClient,
  personId: string | null | undefined,
  propertyId: string
) {
  if (!personId) return
  const leads = (await activeLeadsOf(supabase, personId)).filter(l => !l.property_id)
  if (leads.length === 0) return

  const { data: property } = await supabase
    .from('properties')
    .select('zone, typology, price')
    .eq('id', propertyId)
    .maybeSingle()

  await Promise.all(leads.map(l => supabase
    .from('leads')
    .update({
      property_id: propertyId,
      ...(l.zone == null && property?.zone ? { zone: property.zone } : {}),
      ...(l.typology == null && property?.typology ? { typology: property.typology } : {}),
      ...(l.budget == null && property?.price != null ? { budget: property.price } : {}),
    })
    .eq('id', l.id)))
}

// Desliga o imóvel dos cards ativos da pessoa — mas só se ela já não estiver
// associada a esse imóvel de nenhuma outra forma (vendedor, comprador,
// consultor). Corre depois de a associação ter sido removida.
export async function detachPropertyFromPersonLeads(
  supabase: SupabaseClient,
  agencyId: string,
  personId: string | null | undefined,
  propertyId: string
) {
  if (!personId) return
  const remaining = await resolveContactPropertyCandidates(supabase, agencyId, personId)
  if (remaining.some(p => p.id === propertyId)) return

  const leads = (await activeLeadsOf(supabase, personId)).filter(l => l.property_id === propertyId)
  if (leads.length === 0) return
  await supabase.from('leads').update({ property_id: null }).in('id', leads.map(l => l.id))
}
