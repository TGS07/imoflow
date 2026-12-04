export interface ParsedContact {
  uid: string
  fullName: string
  emails: string[]
  phones: string[]
  birthday: string | null
  address: string | null
  notes: string | null
  siglas: string[]
}

// Linhas do vCard já "desdobradas" (RFC 6350 §3.2: uma linha que começa por
// espaço/tab continua a anterior). Os nomes das propriedades podem vir com
// prefixo de grupo — o iPhone escreve muitos telefones e emails como
// "item1.TEL;type=pref:…" — por isso o prefixo "xxx." é ignorado.
function unfold(vcard: string): string {
  return vcard.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '')
}

function propRegex(field: string, flags: string): RegExp {
  return new RegExp(`^(?:[A-Za-z0-9-]+\\.)?${field}[;:](.*)$`, flags)
}

function getField(vcard: string, field: string): string | null {
  const match = unfold(vcard).match(propRegex(field, 'im'))
  return match ? match[1].trim() : null
}

function getAllFields(vcard: string, field: string): string[] {
  const regex = propRegex(field, 'gim')
  const text = unfold(vcard)
  const results: string[] = []
  let match
  while ((match = regex.exec(text)) !== null) {
    results.push(match[1].trim())
  }
  return results
}

// Valores de texto vêm escapados: "\n" quebra de linha, "\," "\;" "\\"
function unescapeText(s: string): string {
  return s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1')
}

function extractValue(line: string): string {
  const colonIdx = line.indexOf(':')
  return colonIdx >= 0 ? line.substring(colonIdx + 1).trim() : line.trim()
}

function cleanStr(s: string): string {
  return unescapeText(s).replace(/&#\d+;/g, '').replace(/[\r\n]/g, '').trim()
}

function decodeName(vcard: string): string {
  const fnLine = getField(vcard, 'FN')
  if (fnLine) return cleanStr(extractValue(fnLine.includes(':') ? fnLine : `:${fnLine}`))

  const nLine = getField(vcard, 'N')
  if (nLine) {
    const val = extractValue(nLine.includes(':') ? nLine : `:${nLine}`)
    const parts = val.split(';').map((p) => cleanStr(p)).filter(Boolean)
    return parts.length >= 2 ? `${parts[1]} ${parts[0]}` : parts.join(' ')
  }

  return ''
}

function normalizePhone(raw: string): string {
  let num = raw.replace(/^tel:/i, '').replace(/[^\d+]/g, '')
  if (num.startsWith('+351')) num = num.slice(4)
  else if (num.startsWith('00351')) num = num.slice(5)
  if (num.startsWith('+') && num.length > 1) {
    const digits = num.slice(1)
    if (digits.startsWith('351') && digits.length >= 12) num = digits.slice(3)
    else num = digits
  }
  num = num.replace(/^0+/, '')
  if (/^[239]\d{8}$/.test(num)) return num
  return raw.replace(/^tel:/i, '').replace(/[^\d+]/g, '')
}

function parsePhones(vcard: string): string[] {
  const lines = getAllFields(vcard, 'TEL')
  return lines.map((l) => {
    const val = extractValue(l.includes(':') ? l : `:${l}`)
    return normalizePhone(val)
  }).filter(Boolean)
}

function parseEmails(vcard: string): string[] {
  const lines = getAllFields(vcard, 'EMAIL')
  return lines.map((l) => {
    const val = extractValue(l.includes(':') ? l : `:${l}`)
    return val.replace(/^mailto:/i, '').trim().toLowerCase()
  }).filter((e) => e.includes('@'))
}

function parseBirthday(vcard: string): string | null {
  const line = getField(vcard, 'BDAY')
  if (!line) return null
  const val = extractValue(line.includes(':') ? line : `:${line}`)
  const match = val.match(/(\d{4})-?(\d{2})-?(\d{2})/)
  if (match) return `${match[1]}-${match[2]}-${match[3]}`
  return null
}

function parseAddress(vcard: string): string | null {
  const line = getField(vcard, 'ADR')
  if (!line) return null
  const val = extractValue(line.includes(':') ? line : `:${line}`)
  const parts = val
    .split(/(?<!\\);/)
    .map((p) => unescapeText(p).replace(/\n/g, ', ').trim())
    .filter(Boolean)
  return parts.length > 0 ? parts.join(', ') : null
}

function parseNotes(vcard: string): string | null {
  const line = getField(vcard, 'NOTE')
  if (!line) return null
  return unescapeText(extractValue(line.includes(':') ? line : `:${line}`)).trim() || null
}

function parseUid(vcard: string): string {
  const line = getField(vcard, 'UID')
  if (!line) return ''
  return extractValue(line.includes(':') ? line : `:${line}`)
}

export function extractSiglas(name: string, knownCodes: string[]): string[] {
  const found: string[] = []
  for (const code of knownCodes) {
    const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`\\b${escaped}\\b`, 'i')
    if (regex.test(name)) found.push(code.toUpperCase())
  }
  return found
}

export function cleanName(name: string, siglas: string[]): string {
  let cleaned = name
  for (const s of siglas) {
    const escaped = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    cleaned = cleaned.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), '')
  }
  return cleaned
    .replace(/&#\d+;/g, '')
    .replace(/[\r\n]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,./\-_|:;]+|[\s,./\-_|:;]+$/g, '')
    .trim()
}

export function parseVCard(vcard: string): ParsedContact | null {
  if (!vcard.includes('BEGIN:VCARD')) return null

  const fullName = decodeName(vcard)
  if (!fullName) return null

  return {
    uid: parseUid(vcard),
    fullName,
    emails: parseEmails(vcard),
    phones: parsePhones(vcard),
    birthday: parseBirthday(vcard),
    address: parseAddress(vcard),
    notes: parseNotes(vcard),
    siglas: [],
  }
}
