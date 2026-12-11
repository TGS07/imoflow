// Envio de SMS através de um telemóvel Android com a app «SMS Gateway for
// Android» (https://sms-gate.app) em modo Cloud server. O CRM pede à cloud da
// app e o telemóvel envia o SMS com o seu cartão — o Mac não tem de estar ligado.
//
// Variáveis: SMS_GATEWAY_USERNAME, SMS_GATEWAY_PASSWORD (aparecem na app),
// SMS_GATEWAY_URL opcional (servidor próprio; por defeito a cloud pública).

const DEFAULT_URL = 'https://api.sms-gate.app/3rdparty/v1'

export function isSmsConfigured(): boolean {
  return !!(process.env.SMS_GATEWAY_USERNAME && process.env.SMS_GATEWAY_PASSWORD)
}

/** Normaliza para +351XXXXXXXXX (aceita 9 dígitos PT, 00351…, +…). null se inválido. */
export function normalizePhone(raw: string): string | null {
  const s = raw.replace(/[\s().-]/g, '')
  if (!s) return null
  let digits: string
  if (s.startsWith('+')) digits = s.slice(1)
  else if (s.startsWith('00')) digits = s.slice(2)
  else if (/^[29]\d{8}$/.test(s)) digits = `351${s}`
  else digits = s
  if (!/^\d{8,15}$/.test(digits)) return null
  return `+${digits}`
}

export async function sendSms(phoneNumbers: string[], text: string): Promise<boolean> {
  if (!isSmsConfigured() || phoneNumbers.length === 0) return false
  const base = (process.env.SMS_GATEWAY_URL || DEFAULT_URL).replace(/\/+$/, '')
  const auth = Buffer.from(`${process.env.SMS_GATEWAY_USERNAME}:${process.env.SMS_GATEWAY_PASSWORD}`).toString('base64')
  try {
    const res = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
      body: JSON.stringify({ textMessage: { text: text.slice(0, 600) }, phoneNumbers }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) {
      console.error('[sms] gateway respondeu', res.status, (await res.text().catch(() => '')).slice(0, 300))
      return false
    }
    return true
  } catch (err) {
    console.error('[sms] falhou', err instanceof Error ? err.message : err)
    return false
  }
}
