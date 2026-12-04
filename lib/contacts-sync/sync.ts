import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllVCards } from './carddav'
import { parseVCard, extractSiglas, cleanName, type ParsedContact } from './vcard-parser'

interface SyncResult {
  contacts_seen: number
  contacts_processed: number
}

const SIGLA_TO_TYPE: Record<string, string> = {
  CC: 'comprador',
  CV: 'vendedor',
  SCC: 'contabilista',
  SR: 'remodelacoes',
}

export async function syncContacts(
  supabase: SupabaseClient,
  agencyId: string,
  icloudUsername: string,
  icloudAppPassword: string
): Promise<SyncResult> {
  const rawCards = await fetchAllVCards(icloudUsername, icloudAppPassword)

  const { data: siglaRows } = await supabase
    .from('contact_siglas')
    .select('code')
    .eq('agency_id', agencyId)
    .eq('is_active', true)

  const knownCodes = (siglaRows ?? []).map((r) => r.code)

  const parsed: ParsedContact[] = []
  for (const raw of rawCards) {
    const contact = parseVCard(raw.data)
    if (!contact) continue

    const siglas = extractSiglas(contact.fullName, knownCodes)
    if (siglas.length === 0) continue

    contact.siglas = siglas
    contact.fullName = cleanName(contact.fullName, siglas)
    parsed.push(contact)
  }

  // Pessoas desta agência que já vieram do iCloud, indexadas pelo UID do
  // cartão. É a chave principal: muitos contactos não têm telefone nem email
  // legíveis e, sem isto, eram criados outra vez a cada sincronização.
  const byUid = new Map<string, { id: string; details: Record<string, unknown> | null }>()
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase
      .from('people')
      .select('id, details, created_at')
      .eq('agency_id', agencyId)
      .not('details->>icloud_uid', 'is', null)
      .order('created_at', { ascending: true })
      .range(from, from + 999)
    if (!data || data.length === 0) break
    for (const row of data) {
      const uid = (row.details as Record<string, unknown> | null)?.icloud_uid
      if (typeof uid === 'string' && uid && !byUid.has(uid)) {
        byUid.set(uid, { id: row.id, details: row.details as Record<string, unknown> | null })
      }
    }
    if (data.length < 1000) break
  }

  let processed = 0

  for (const contact of parsed) {
    const phone = contact.phones[0] ?? null
    const email = contact.emails[0] ?? null

    let existing: { id: string; details: Record<string, unknown> | null } | null =
      contact.uid ? byUid.get(contact.uid) ?? null : null

    if (!existing && phone) {
      const { data } = await supabase
        .from('people')
        .select('id, details')
        .eq('agency_id', agencyId)
        .eq('phone', phone)
        .limit(1)
      if (data && data.length > 0) existing = data[0]
    }

    if (!existing && email) {
      const { data } = await supabase
        .from('people')
        .select('id, details')
        .eq('agency_id', agencyId)
        .eq('email', email)
        .limit(1)
      if (data && data.length > 0) existing = data[0]
    }

    const types = contact.siglas
      .map((s) => SIGLA_TO_TYPE[s])
      .filter(Boolean)

    const details: Record<string, unknown> = {
      ...(existing?.details ?? {}),
      icloud_uid: contact.uid,
      synced_at: new Date().toISOString(),
      ...(contact.notes ? { notes_icloud: contact.notes } : {}),
    }

    // Só escreve o que o cartão traz: um campo vazio no iPhone não apaga o
    // que foi preenchido no CRM.
    const data: Record<string, unknown> = {
      name: contact.fullName,
      source: 'icloud_sync',
      details,
    }
    if (phone) data.phone = phone
    if (email) data.email = email
    if (contact.address) data.address = contact.address
    if (contact.birthday) data.birthday = contact.birthday
    if (types.length > 0) data.types = types

    if (existing) {
      const { error } = await supabase.from('people').update(data).eq('id', existing.id)
      if (error) {
        console.error(`contacts-sync: update ${existing.id} failed:`, error.message)
        continue
      }
    } else {
      const { data: created, error } = await supabase
        .from('people')
        .insert({ ...data, agency_id: agencyId, ...(contact.notes ? { notes: contact.notes } : {}) })
        .select('id')
        .single()
      if (error) {
        console.error('contacts-sync: insert failed:', error.message)
        continue
      }
      if (contact.uid && created) byUid.set(contact.uid, { id: created.id, details })
    }

    processed++
  }

  await supabase.from('contacts_sync_runs').insert({
    agency_id: agencyId,
    contacts_seen: rawCards.length,
    contacts_processed: processed,
  })

  return { contacts_seen: rawCards.length, contacts_processed: processed }
}
