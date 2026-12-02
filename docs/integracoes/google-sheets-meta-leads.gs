/**
 * ImoFlow — envio automático de leads de uma folha Google Sheets para o CRM
 *
 * Serve para a folha que o Meta (Facebook/Instagram Lead Ads) preenche
 * sozinho. Cada linha nova é enviada para a pipeline configurada na ligação
 * (ou, com regras de encaminhamento, para a pipeline Comprador/Vendedor
 * conforme a resposta "interesse"/"perfil")
 * (ImoFlow → Definições → Integrações). Não é preciso importar nada.
 *
 * Instalação (uma vez, por quem tem acesso de edição à folha):
 *   1. Na folha: Extensões → Apps Script
 *   2. Apagar o que lá estiver, colar este ficheiro e preencher CHAVE em baixo
 *   3. Guardar, escolher a função "instalar" no menu de cima e carregar ▶ Executar
 *   4. Autorizar o acesso quando o Google pedir
 *
 * A partir daí corre sozinho a cada minuto. As linhas já enviadas ficam
 * memorizadas (pelo id da lead do Meta), por isso nunca são enviadas 2 vezes.
 * As leads de teste do Meta ("<test lead: dummy data…>") são ignoradas pelo CRM.
 * As leads que já estão na folha antes de instalar também são enviadas.
 */

const ENDPOINT = 'https://imoflow.vercel.app/api/inbound/leads'
const CHAVE = 'COLE_AQUI_A_CHAVE_DA_LIGACAO'
const MAX_POR_EXECUCAO = 40

function instalar() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'enviarLeads')
    .forEach(t => ScriptApp.deleteTrigger(t))
  ScriptApp.newTrigger('enviarLeads').timeBased().everyMinutes(1).create()
  enviarLeads()
}

function enviarLeads() {
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(5000)) return
  try {
    const props = PropertiesService.getScriptProperties()
    let enviadas = 0

    for (const folha of SpreadsheetApp.getActiveSpreadsheet().getSheets()) {
      const valores = folha.getDataRange().getDisplayValues()
      if (valores.length < 2) continue
      const cabecalho = valores[0].map(c => String(c).trim())
      const colId = cabecalho.indexOf('id')
      if (colId === -1) continue

      for (let i = 1; i < valores.length && enviadas < MAX_POR_EXECUCAO; i++) {
        const linha = valores[i]
        const id = String(linha[colId] || '').trim()
        if (!id || props.getProperty('enviada_' + id)) continue

        // "canal" só conta se a coluna platform (ig/fb) vier vazia
        const lead = { canal: 'meta' }
        cabecalho.forEach((col, j) => { if (col && linha[j] !== '') lead[col] = linha[j] })

        const resp = UrlFetchApp.fetch(ENDPOINT, {
          method: 'post',
          contentType: 'application/json',
          headers: { Authorization: 'Bearer ' + CHAVE },
          payload: JSON.stringify(lead),
          muteHttpExceptions: true,
        })
        const codigo = resp.getResponseCode()

        if (codigo >= 200 && codigo < 300) {
          props.setProperty('enviada_' + id, new Date().toISOString())
          enviadas++
        } else if (codigo === 401) {
          console.error('Chave inválida ou ligação desativada no ImoFlow. Paro aqui.')
          return
        } else if (codigo === 422) {
          // Sem telefone nem email válido: não adianta tentar outra vez
          props.setProperty('enviada_' + id, 'rejeitada')
          console.warn('Linha ' + (i + 1) + ' rejeitada: ' + resp.getContentText())
        } else {
          console.warn('Linha ' + (i + 1) + ' falhou (' + codigo + '), tento no próximo minuto.')
        }
      }
    }
    if (enviadas) console.log(enviadas + ' lead(s) enviada(s) para o ImoFlow.')
  } finally {
    lock.releaseLock()
  }
}

// Para usar só se quiser que as linhas que já lá estão NÃO entrem no CRM
// (correr uma vez, antes de "instalar").
function marcarExistentesComoEnviadas() {
  const props = PropertiesService.getScriptProperties()
  for (const folha of SpreadsheetApp.getActiveSpreadsheet().getSheets()) {
    const valores = folha.getDataRange().getDisplayValues()
    const colId = (valores[0] || []).map(c => String(c).trim()).indexOf('id')
    if (colId === -1) continue
    for (let i = 1; i < valores.length; i++) {
      const id = String(valores[i][colId] || '').trim()
      if (id) props.setProperty('enviada_' + id, 'ignorada')
    }
  }
}
