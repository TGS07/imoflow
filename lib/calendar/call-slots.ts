import type { SupabaseClient } from '@supabase/supabase-js'

// Distribui as chamadas do calendário por horários separados, em vez de
// ficarem todas à mesma hora: cada chamada ocupa 10 minutos, entre as 09:00
// e as 19:00 (hora de Lisboa). Quando o dia enche, passa para o dia seguinte.

export const CALL_MINUTES = 10
export const CALL_DAY_START = 9 * 60 // 09:00
export const CALL_DAY_END = 19 * 60 // última chamada começa às 18:50
const DEFAULT_BUSY_MINUTES = 45 // outras atividades sem fim definido (igual ao CalendarTimeGrid)
const MAX_DAYS_AHEAD = 60
const MINUTE = 60 * 1000

export type BusyInterval = { start: number; end: number } // epoch ms

// Converte "YYYY-MM-DD" + "HH:MM" em hora de Lisboa para ISO (UTC), sem
// depender do fuso do servidor (a Vercel corre em UTC).
export function lisbonToIso(date: string, time: string): string {
  const asUtc = new Date(`${date}T${time}:00Z`)
  const lisbon = new Date(asUtc.toLocaleString('en-US', { timeZone: 'Europe/Lisbon' }))
  const utc = new Date(asUtc.toLocaleString('en-US', { timeZone: 'UTC' }))
  return new Date(asUtc.getTime() - (lisbon.getTime() - utc.getTime())).toISOString()
}

// Data de hoje em Lisboa (YYYY-MM-DD), independente do fuso do servidor.
export function todayLisbon(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(now)
}

// Data (YYYY-MM-DD) e minuto do dia em Lisboa de um instante.
export function lisbonDateAndMinute(at: Date): { date: string; minute: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at)
  const h = Number(parts.find(p => p.type === 'hour')?.value ?? 0)
  const m = Number(parts.find(p => p.type === 'minute')?.value ?? 0)
  return { date: todayLisbon(at), minute: h * 60 + m }
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  return new Date(d.getTime() + days * 24 * 60 * MINUTE).toISOString().slice(0, 10)
}

function hhmm(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
}

// Primeiro horário livre de 10 minutos a partir de `date` às `fromMinute`
// (arredondado para cima aos 10 minutos). Puro: não toca na BD.
// Uma hora explícita fora do horário (ex. 08:00 ou 20:00) é respeitada se
// estiver livre; se não, segue para o horário livre seguinte.
export function pickCallSlot(
  date: string,
  fromMinute: number,
  busy: BusyInterval[],
  explicitTime = false,
): { start: string; end: string } {
  const first = Math.ceil(Math.max(0, fromMinute) / CALL_MINUTES) * CALL_MINUTES
  for (let day = 0; day <= MAX_DAYS_AHEAD; day++) {
    const d = addDays(date, day)
    // 1.º dia: a partir da hora pedida (quem chama passa 09:00 por omissão);
    // dias seguintes: desde as 09:00.
    const startMin = day === 0 ? first : CALL_DAY_START
    const endMin = day === 0 && explicitTime ? Math.max(CALL_DAY_END, startMin + CALL_MINUTES) : CALL_DAY_END
    for (let m = startMin; m + CALL_MINUTES <= endMin && m + CALL_MINUTES <= 24 * 60; m += CALL_MINUTES) {
      const start = Date.parse(lisbonToIso(d, hhmm(m)))
      const end = start + CALL_MINUTES * MINUTE
      if (!busy.some(b => b.start < end && b.end > start)) {
        return { start: new Date(start).toISOString(), end: new Date(end).toISOString() }
      }
    }
  }
  // Agenda completamente cheia (não deve acontecer): fica à hora pedida.
  const start = Date.parse(lisbonToIso(date, hhmm(Math.min(first, 24 * 60 - CALL_MINUTES))))
  return { start: new Date(start).toISOString(), end: new Date(start + CALL_MINUTES * MINUTE).toISOString() }
}

// Atividades abertas (não-'tarefa') do utilizador a partir de `fromDate`,
// como intervalos ocupados. As tarefas não têm hora real, por isso não bloqueiam.
export async function loadBusy(
  supabase: SupabaseClient,
  userId: string,
  fromDate: string,
  toDate: string = addDays(fromDate, MAX_DAYS_AHEAD + 1),
): Promise<BusyInterval[]> {
  const { data, error } = await supabase
    .from('activities')
    .select('type, due_date, end_date')
    .eq('assigned_to', userId)
    .eq('completed', false)
    .neq('type', 'tarefa')
    .gte('due_date', lisbonToIso(fromDate, '00:00'))
    .lt('due_date', lisbonToIso(toDate, '00:00'))
  if (error) console.error('Failed to load busy calendar slots:', error.message)
  return (data ?? []).flatMap(a => {
    const start = Date.parse(a.due_date as string)
    if (Number.isNaN(start)) return []
    const endParsed = a.end_date ? Date.parse(a.end_date as string) : NaN
    const fallback = (a.type === 'chamada' ? CALL_MINUTES : DEFAULT_BUSY_MINUTES) * MINUTE
    return [{ start, end: Number.isNaN(endParsed) || endParsed <= start ? start + fallback : endParsed }]
  })
}

// Horário para uma nova chamada do utilizador. `date`/`fromMinute` são o dia
// e a hora pretendidos (sem hora → 09:00); nunca agenda no passado.
export async function findCallSlot(
  supabase: SupabaseClient,
  userId: string,
  date: string | null,
  fromMinute: number | null = null,
  now: Date = new Date(),
): Promise<{ start: string; end: string }> {
  const nowL = lisbonDateAndMinute(now)
  const day = date && date > nowL.date ? date : nowL.date
  let minute = fromMinute ?? CALL_DAY_START
  if (day === nowL.date) minute = Math.max(minute, nowL.minute)
  const busy = await loadBusy(supabase, userId, day)
  return pickCallSlot(day, minute, busy, fromMinute != null)
}
