import type { Database } from './database'

// Usado para o cast de `agencies(onboarding_completed)` no join de `users` —
// partilhado entre app/(app)/layout.tsx e app/onboarding/page.tsx.
export type AgencyOnboardingStatus = Pick<Database['public']['Tables']['agencies']['Row'], 'onboarding_completed'>

export type Agency = {
  id: string
  name: string
  email: string
  logo_url: string | null
  plan: 'free' | 'trial' | 'starter' | 'essential' | 'pro'
  trial_ends_at: string | null
  email_from_name: string | null
  email_reply_to: string | null
  created_at: string
}

export type User = {
  id: string
  agency_id: string
  name: string
  email: string
  role: 'admin' | 'agent'
  avatar_initials: string
  theme: 'light' | 'dark'
}

export type PipelineCardField = 'name' | 'phone' | 'email' | 'zone' | 'property' | 'typology' | 'value' | 'property_type' | 'property_ref' | 'call_status' | 'source' | 'notes' | 'traits'

export type Pipeline = {
  id: string
  agency_id: string
  name: string
  position: number
  card_primary_field: PipelineCardField
  card_secondary_field: PipelineCardField
  card_fields: PipelineCardField[] | null
  card_sort: PipelineCardSort
  days_mode: PipelineDaysMode
  card_border_color: string | null
  created_at: string
}

export type PipelineCardSort = 'oldest_first' | 'newest_first' | 'hottest_first'
// Contagem de dias no card: tempo na fase, desde o último contacto, ou ambos
export type PipelineDaysMode = 'stage' | 'last_contact' | 'both'
export type ContactTemperature = 'frio' | 'fresco' | 'morno' | 'quente'
export type PropertyVisitActivity = 'muitas' | 'poucas' | 'nenhuma'

export type PipelineStage = {
  id: string
  agency_id: string
  pipeline_id: string | null
  name: string
  color: string
  position: number
  probability: number
  is_won: boolean
  is_lost: boolean
  created_at: string
}

export type CustomField = {
  id: string
  agency_id: string
  name: string
  field_type: 'text' | 'number' | 'date' | 'select' | 'multiselect' | 'boolean' | 'currency'
  options: string[] | null
  required: boolean
  position: number
  created_at: string
}

export type ContactSigla = {
  id: string
  agency_id: string
  code: string
  label: string
  is_active: boolean
  created_at: string
}

export type CustomFieldValue = {
  id: string
  lead_id: string
  field_id: string
  value_text: string | null
  value_number: number | null
  value_date: string | null
  value_json: unknown | null
  created_at: string
}

export type Person = {
  id: string
  agency_id: string
  name: string
  email: string | null
  phone: string | null
  address: string | null
  notes: string | null
  types: import('./contact').ContactTypeKey[]
  financial_capacity: import('./contact').CapacityBand | null
  source: string | null
  last_interaction_at: string | null
  details: import('./contact').ContactDetails
  is_regular: boolean
  regular_interval_days: number | null
  calendar_sync_enabled: boolean
  assigned_to: string | null
  birthday: string | null
  is_special: boolean
  special_notify_christmas: boolean
  special_notify_easter: boolean
  special_notify_birthday: boolean
  special_dates: import('./contact').ContactSpecialDate[]
  temperature: ContactTemperature | null
  traits: string[]
  next_call_at: string | null
  created_at: string
  /** Pipelines de onde o contacto foi retirado (tag vermelha). */
  pipeline_removals?: PipelineRemoval[]
}

export type PipelineRemoval = {
  pipeline_id: string
  pipeline_name: string
  removed_at: string
}

export type Organization = {
  id: string
  agency_id: string
  name: string
  email: string | null
  phone: string | null
  website: string | null
  address: string | null
  notes: string | null
  created_at: string
}

export type PropertyType = 'apartamento' | 'moradia' | 'terreno' | 'loja' | 'escritorio' | 'armazem' | 'outro'
export type PropertyStatus = 'disponivel' | 'reservado' | 'vendido' | 'arrendado'
export type PropertyCondition = 'novo' | 'usado' | 'renovado' | 'em_construcao'

export type Property = {
  id: string
  agency_id: string
  reference: string | null
  title: string
  type: PropertyType
  status: PropertyStatus
  price: number | null
  area_m2: number | null
  typology: string | null
  bedrooms: number | null
  bathrooms: number | null
  floor: string | null
  condition: PropertyCondition | null
  area_util_m2: number | null
  construction_year: number | null
  energy_certificate: string | null
  parking_spaces: number | null
  has_elevator: boolean | null
  address: string | null
  city: string | null
  zone: string | null
  postal_code: string | null
  latitude: number | null
  longitude: number | null
  description: string | null
  features: string[]
  photos: string[]
  notes: string | null
  idealista_url: string | null
  cpcv_date?: string | null
  escritura_date?: string | null
  visit_activity: PropertyVisitActivity | null
  seller_id: string | null
  buyer_id?: string | null
  buyer?: { id: string; name: string; phone: string | null; email: string | null } | null
  created_at: string
}

export type LeadSource = 'manual' | 'site' | 'instagram' | 'facebook' | 'referencia' | 'outro'

export type Lead = {
  id: string
  agency_id: string
  lead_webhook_id?: string | null // chegou por uma ligação (campanha/landing)
  assigned_to: string | null
  name: string
  email: string | null
  phone: string | null
  stage_id: string
  score: number
  source: LeadSource
  budget: number | null
  zone: string | null
  typology: string | null
  notes: string | null
  deal_value: number | null
  expected_close_date: string | null
  person_id: string | null
  organization_id: string | null
  property_id: string | null
  pipeline_id: string | null
  property_type: import('./index').PropertyType | null
  special_dates: { label: string; date: string }[]
  is_regular: boolean
  regular_interval_days: number | null
  calendar_sync_enabled: boolean
  created_at: string
  stage_entered_at: string
  users?: User
  pipeline_stages?: PipelineStage
  custom_field_values?: CustomFieldValue[]
  people?: Person
  organizations?: Organization
  properties?: Property
  pipelines?: { name: string } | null
  // Última chamada registada no contacto (contact_interactions), anexada pela API
  last_call?: { note: string | null; outcome: import('./contact').InteractionOutcome | null; created_at: string } | null
  // Última chamada/email/mensagem do contacto (para a contagem "desde o último contacto")
  last_contact_at?: string | null
  // Estado de visitas do imóvel do card (ou, na falta, de um imóvel que o contacto vende)
  visit_activity?: PropertyVisitActivity | null
}

export type Contact = {
  id: string
  lead_id: string
  user_id: string | null
  type: 'chamada' | 'visita' | 'email' | 'whatsapp' | 'nota'
  title: string
  description: string | null
  note: string | null
  created_at: string
  users?: User
}

export type Task = {
  id: string
  lead_id: string
  assigned_to: string | null
  title: string
  due_date: string | null
  completed: boolean
  created_at: string
}

export type EmailSent = {
  id: string
  lead_id: string
  sent_by: string | null
  subject: string
  body: string
  status: 'sent' | 'failed'
  sent_at: string
}

export type { ActivityType, Activity } from './activity'
export type { AutomationTriggerType, AutomationActionType, AutomationRule, AutomationLog, AutomationEvent } from './automation'
export type { ReportPeriod, ReportKpis, ReportFunnelEntry, ReportSourceEntry, ReportTimeEntry, ReportAgentEntry, ReportsData } from './reports'
export type { WebFormField, WebForm } from './web-form'
export type { WhatsAppTemplate, WhatsAppMessage } from './whatsapp'
export { WEB_FORM_FIELD_LABELS, OPTIONAL_FORM_FIELDS } from './web-form'
export type { ContactDetails, ContactInteraction, ContactInteractionType, ContactSpecialDate, InteractionOutcome } from './contact'
