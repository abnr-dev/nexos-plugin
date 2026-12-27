#!/usr/bin/env node
// Confere cada passo do Claude no Chrome antes de ele acontecer. O Claude Code chama este arquivo com o passo na entrada; sair com
// código 2 recusa. Qualquer dúvida ou erro também recusa: do outro lado está o navegador da pessoa, com as contas dela abertas.
import { pathToFileURL } from 'node:url'

const LOOK = ['tabs_context_mcp', 'tabs_create_mcp', 'tabs_close_mcp', 'list_connected_browsers', 'select_browser', 'navigate', 'get_page_text', 'read_page', 'find', 'computer', 'browser_batch']
const SEE = ['screenshot', 'zoom', 'scroll', 'scroll_to', 'wait', 'hover']

const site = (url) => {
  const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(url) && !/^[\w.-]+:\d+(\/|$)/.test(url) ? url : `https://${url}`)
  if (!/^https?:$/.test(u.protocol)) throw new Error('só páginas http e https')
  return u
}

// rules: { act, sites, never }. act: a pessoa confirmou, e ele pode clicar e escrever. never: o endereço do próprio nexos.
// null: pode. Texto: o motivo da recusa, que o Claude lê.
export function refuse(tool, input, rules) {
  const name = tool.replace(/^mcp__claude-in-chrome__/, '')
  if (![...LOOK, ...(rules.act ? ['form_input'] : [])].includes(name)) return rules.act ? 'Esta ferramenta não é liberada aqui.' : 'Aqui você só olha: sem clicar, escrever ou preencher. Se a tarefa precisar disso, pare e diga o que falta.'
  if (name === 'browser_batch') {
    if (!Array.isArray(input.actions)) return 'Lista de passos inválida.'
    for (const a of input.actions) {
      const why = a.name === 'browser_batch' ? 'Uma lista não entra em outra.' : refuse(String(a.name), a.input ?? {}, rules)
      if (why) return why
    }
    return null
  }
  if (name === 'computer' && !rules.act && !SEE.includes(input.action)) return 'Aqui você só olha: sem clicar, escrever ou arrastar. Se a tarefa precisar disso, pare e diga o que falta.'
  if (name === 'navigate') {
    if (['back', 'forward'].includes(input.url)) return null
    const u = site(String(input.url))
    if (rules.never.includes(u.host)) return 'O próprio nexos não se abre por aqui.'
    const host = u.hostname.replace(/^www\./, '')
    if (!rules.sites.some((s) => host === s || host.endsWith(`.${s}`))) return `${host} não está entre os sites combinados (${rules.sites.join(', ')}). Se a tarefa precisar dele, pare e diga.`
  }
  return null
}

// Os passos em poucas letras, para a tela contar o que está acontecendo. Nunca o texto escrito nem o endereço inteiro.
export function stepsOf(tool, input) {
  const name = tool.replace(/^mcp__claude-in-chrome__/, '')
  if (name === 'browser_batch') return (Array.isArray(input.actions) ? input.actions : []).flatMap((a) => stepsOf(String(a.name), a.input ?? {}))
  if (name === 'navigate') {
    try {
      return ['back', 'forward'].includes(input.url) ? [] : [`open ${site(String(input.url)).hostname}`]
    } catch {
      return []
    }
  }
  if (['get_page_text', 'read_page', 'find'].includes(name)) return ['read']
  if (name === 'form_input') return ['fill']
  if (name !== 'computer') return []
  return /click/.test(input.action) ? ['click'] : ['type', 'key'].includes(input.action) ? ['fill'] : ['screenshot', 'zoom', 'scroll'].includes(input.action) ? ['read'] : []
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let raw = ''
  process.stdin.setEncoding('utf8').on('data', (c) => (raw += c)).on('end', () => {
    let why
    try {
      const { tool_name, tool_input } = JSON.parse(raw)
      why = refuse(tool_name, tool_input ?? {}, JSON.parse(Buffer.from(process.argv[2], 'base64url').toString()))
    } catch (err) {
      why = `Passo recusado: ${err.message}`
    }
    if (!why) return
    process.stderr.write(why)
    process.exitCode = 2
  })
}
