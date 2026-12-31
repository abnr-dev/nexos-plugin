// Roda o Codex CLI desta máquina, da OpenAI, no lugar do Claude Code, só para escrever o código dos cards de um projeto que o escolheu.
// Conversa, Chrome e atualização do plugin continuam com o Claude.
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { command } from './claude.mjs'

export class CodexError extends Error {
  constructor(code, detail = '') {
    super(detail || code)
    this.code = code
  }
}

// NEXOS_CODEX_BIN aponta para outro executável, ou para o arquivo .js do Codex. No Windows, o Codex instalado pelo npm é um .cmd, que
// não abre direto: aí vale o .js que ele chama, procurado nas pastas do PATH.
export function codexBin(env = process.env, platform = process.platform) {
  if (env.NEXOS_CODEX_BIN) return env.NEXOS_CODEX_BIN
  if (platform !== 'win32') return 'codex'
  for (const dir of (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean)) {
    if (existsSync(join(dir, 'codex.exe'))) return join(dir, 'codex.exe')
    const js = join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    if (existsSync(join(dir, 'codex.cmd')) && existsSync(js)) return js
  }
  return 'codex'
}

// Trabalho com código, na cópia do repositório, sem ninguém para aprovar. O que segura o Codex é o isolamento dele, e não uma lista de comandos:
// - read: análise. Lê o disco e não grava nada.
// - check: validação. As checagens do projeto (testes, build) gravam arquivo, então precisam escrever na cópia; o que ficar mudado o
//   conector desfaz no fim, como já faz com o Claude.
// - write: desenvolvimento e a cena da prova.
// Nunca passa disso, nem com "Liberar todos os comandos" ligado no projeto: fora da cópia nada se grava, e a rede fica desligada mesmo
// que a configuração da máquina a ligue. Sem rede não há push nem publicação; quem envia a branch é o conector, depois do clique de uma pessoa.
// folders: pastas a mais (anexos, prints). Só entram onde há escrita, porque a leitura já alcança o disco.
export const codexArgs = (model, mode = 'read', folders = []) => [
  'exec', '--json', '--ephemeral', '--skip-git-repo-check',
  '--sandbox', mode === 'read' ? 'read-only' : 'workspace-write',
  '-c', 'approval_policy="never"', '-c', 'web_search="disabled"', '-c', 'sandbox_workspace_write.network_access=false',
  ...(model ? ['-m', model] : []),
  ...(mode === 'read' ? [] : folders.flatMap((f) => ['--add-dir', f])),
  // O pedido vai pela entrada do programa: não há o limite da linha de comando.
  '-',
]

// Conversa do chat pelo Codex: só responde. Não há como tirar dele a leitura do disco, então roda sem escrita, sem rede e sem busca, numa
// pasta vazia, e o pedido diz para responder só com texto. Quem liga o computador pelo Codex aceita isso na hora de conectar.
export const codexChatArgs = (model) => [
  'exec', '--json', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only',
  '-c', 'approval_policy="never"', '-c', 'web_search="disabled"',
  ...(model ? ['-m', model] : []),
  '-',
]
export const CHAT_NOTE = 'Você está numa conversa de chat. Responda só com texto, a partir do que está escrito abaixo. Não rode comandos e não leia arquivos deste computador: nada daqui faz parte da conversa.'

// O ambiente sem os segredos do nexos e sem as chaves e marcas das outras IAs. CODEX_HOME e a chave da OpenAI ficam: são do próprio Codex.
export const codexEnv = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^(NEXOS_|GEMINI_|ANTHROPIC_|CLAUDE)/i.test(k)))

const failure = (text) => new CodexError(/log ?in|authenticat|unauthorized|oauth|401|api key/i.test(text) ? 'codex_login' : /limit|429|quota|credit/i.test(text) ? 'engine_limit' : 'engine_failed', text.slice(0, 400))

// null quando está instalado e logado; senão o código do motivo. Demorou a responder: não trava a fila por isso, e o card diz o motivo se falhar.
export function codexProblem(bin) {
  return new Promise((done) =>
    execFile(...command(bin, ['login', 'status']), { env: codexEnv(process.env), timeout: 15_000, windowsHide: true }, (err) => {
      if (!err || err.killed) return done(null)
      done(err.code === 'ENOENT' ? 'codex_missing' : 'codex_login')
    }))
}

// O que o Codex conta, um evento por linha. onSession: o número da sessão. onText: cada mensagem dele. onTool: cada comando que rodou e cada
// arquivo que mudou, com os mesmos nomes que o Claude usa, para o andamento do card sair igual. O texto final é a última mensagem.
// Evento que este conector não conhece e linha que não é evento passam em branco: o Codex muda o que conta de uma versão para outra.
export function runCodex({ bin, args, prompt, cwd, env = {}, signal, onText, onTool, onSession }) {
  return new Promise((ok, fail) => {
    const child = spawn(...command(bin, args), { cwd, env: { ...codexEnv(process.env), ...env }, windowsHide: true, signal })
    let rest = ''
    let stderr = ''
    let session = ''
    let text = ''
    let done = false
    let failed = ''
    let warned = ''
    const told = new Set()
    const line = (raw) => {
      if (!raw.startsWith('{')) return
      let ev
      try {
        ev = JSON.parse(raw)
      } catch {
        return
      }
      if (ev.type === 'thread.started' && typeof ev.thread_id === 'string' && !session) {
        session = ev.thread_id
        onSession?.(session)
      }
      else if (ev.type === 'turn.completed') done = true
      else if (ev.type === 'turn.failed') failed = String(ev.error?.message ?? 'o Codex não terminou')
      // Também avisa de coisa que ele mesmo contorna, como uma ligação refeita: só vale como motivo se o trabalho não terminar.
      else if (ev.type === 'error') warned = String(ev.message ?? '')
      else if (typeof ev.type === 'string' && ev.type.startsWith('item.') && ev.item && typeof ev.item === 'object') {
        const { item } = ev
        if (item.type === 'agent_message' && ev.type === 'item.completed' && typeof item.text === 'string') {
          text = item.text
          onText?.(text)
        }
        // O mesmo item volta ao começar, ao andar e ao terminar: conta uma vez só.
        else if (item.type === 'command_execution' && typeof item.command === 'string' && !told.has(item.id ?? item.command)) {
          told.add(item.id ?? item.command)
          onTool?.('Bash', { command: item.command })
        } else if (item.type === 'file_change' && ev.type === 'item.completed') {
          for (const c of Array.isArray(item.changes) ? item.changes : []) if (typeof c?.path === 'string') onTool?.(c.kind === 'add' ? 'Write' : 'Edit', { file_path: c.path })
        } else if (item.type === 'error' && typeof item.message === 'string') warned = item.message
      }
    }
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      const lines = (rest + chunk).split('\n')
      rest = lines.pop()
      lines.forEach((l) => line(l.trim()))
    })
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      if (stderr.length < 4000) stderr += chunk
    })
    child.on('error', (err) => fail(err.code === 'ENOENT' ? new CodexError('codex_missing') : err))
    child.on('close', (code) => {
      line(rest.trim())
      // Terminou bem e disse o resultado: vale, mesmo que esta versão do Codex não avise o fim do jeito esperado.
      if (code !== 0 || failed || (!done && !text)) return fail(failure(failed || warned || stderr || `saiu com código ${code}`))
      ok({ text, session, costUsd: 0 })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(prompt)
  })
}
