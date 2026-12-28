// Roda o Claude Code desta máquina. O mesmo arquivo serve ao conector (plugin) e ao servidor do nexos.
import { execFile, spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

export class ClaudeError extends Error {
  constructor(code, detail = '') {
    super(detail || code)
    this.code = code
  }
}

const base = (model) => ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--strict-mcp-config', '--no-session-persistence', ...(model ? ['--model', model] : [])]

// Conversa: sem ferramentas, sem MCP, sem as personalizações da máquina e fora de qualquer projeto. Quem escreve num
// canal não alcança arquivo nem comando do computador onde o Claude roda.
export const chatArgs = (system, model) => [...base(model), '--safe-mode', '--tools', '', '--system-prompt', system]

// Trabalho com código, na cópia do repositório: lê, edita e roda os testes do projeto. Sem rede, sem push e sem os
// comandos fora da lista; o que não está liberado é recusado, porque não há ninguém para aprovar.
// readOnly: análise e validação, sem as ferramentas de editar. folders: pastas a mais que ele pode ler.
// checks: comandos do package.json que o time liberou a mais no projeto. O que publica nunca entra.
const CHECKS = ['npm test', ...['test', 'typecheck', 'lint', 'build'].map((s) => `npm run ${s}`)].flatMap((c) => [c, c.replace('npm', 'pnpm'), c.replace('npm', 'yarn')])
  .concat('npx tsc', 'npx tsx --test', 'npx vitest run', 'npx jest', 'npx eslint', 'node --test')
const extra = (checks) => checks.filter((s) => /^(?!.*(?:deploy|publish|release))[\w:.-]{1,60}$/i.test(s)).map((s) => `npm run ${s}`)
// qa: quem valida pode testar o sistema no navegador, pelo comando nexos-qa.
// all: o dono deste computador liberou todos os comandos para quem desenvolve no projeto. Só vale na etapa que edita; enviar e publicar seguem recusados.
const NEVER = ['git push', 'npm publish', 'pnpm publish', 'yarn publish', 'yarn npm publish', 'gh'].map((c) => `Bash(${c}:*)`)
export const workArgs = (model, readOnly, folders = [], checks = [], qa = false, all = false) => all && !readOnly ? [
  ...base(model), ...folders.flatMap((f) => ['--add-dir', f]), '--permission-mode', 'acceptEdits', '--setting-sources', 'project',
  '--tools', 'Read,Edit,Write,Glob,Grep,Bash,TodoWrite', '--allowedTools', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'TodoWrite', 'Bash', '--disallowedTools', ...NEVER,
] : [
  ...base(model), ...folders.flatMap((f) => ['--add-dir', f]), '--permission-mode', readOnly ? 'default' : 'acceptEdits', '--setting-sources', 'project',
  '--tools', `Read,${readOnly ? '' : 'Edit,Write,'}Glob,Grep,Bash,TodoWrite`, '--allowedTools', 'Read', ...(readOnly ? [] : ['Edit', 'Write']), 'Glob', 'Grep', 'TodoWrite',
  ...['git status', 'git diff', 'git log', 'git show', 'ls', 'file', ...CHECKS, ...extra(checks), ...(qa ? ['nexos-qa'] : [])].map((c) => `Bash(${c}:*)`),
]

// No Chrome da pessoa: só as ferramentas do navegador, e cada passo passa antes por guarda.mjs. A sessão fica guardada para dar
// para continuar na mesma aba depois que a pessoa entrar numa conta ou confirmar algo.
const CHROME = 'mcp__claude-in-chrome'
export function browseArgs(model, { rules, system, resume }) {
  const guard = [process.execPath, fileURLToPath(new URL('guarda.mjs', import.meta.url))].map((p) => `"${p.replaceAll('\\', '/')}"`).join(' ')
  const settings = { hooks: { PreToolUse: [{ matcher: `${CHROME}__.*`, hooks: [{ type: 'command', command: `${guard} ${Buffer.from(JSON.stringify(rules)).toString('base64url')}`, timeout: 20 }] }] } }
  const never = ['javascript_tool', 'file_upload', 'upload_image', 'gif_creator', 'read_console_messages', 'read_network_requests', 'switch_browser', 'resize_window', ...(rules.act ? [] : ['form_input'])]
  return [...base(model).filter((a) => a !== '--no-session-persistence'), ...(resume ? ['--resume', resume] : []), '--chrome', '--setting-sources', '', '--disable-slash-commands', '--tools', '', '--permission-mode', 'dontAsk',
    '--allowedTools', CHROME, '--disallowedTools', never.map((t) => `${CHROME}__${t}`).join(','), '--settings', JSON.stringify(settings), '--system-prompt', system]
}

// O ambiente sem os segredos do nexos e sem as marcas de outra sessão do Claude Code que tenha aberto este processo.
export function claudeEnv(env, configDir) {
  const keep = /^CLAUDE_(CONFIG_DIR|CODE_(OAUTH_TOKEN|USE_|GIT_BASH_PATH))/
  const clean = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(NEXOS_|GEMINI_|OPENAI_)/.test(k) && (!k.startsWith('CLAUDE') || keep.test(k))))
  return configDir ? { ...clean, CLAUDE_CONFIG_DIR: configDir } : clean
}

const failure = (text) => new ClaudeError(/log ?in|authenticat|oauth|401/i.test(text) ? 'engine_login' : /limit|429|credit/i.test(text) ? 'engine_limit' : 'engine_failed', text.slice(0, 400))

// NEXOS_CLAUDE_BIN pode apontar para o arquivo .js do Claude Code instalado pelo npm (no Windows o .cmd não abre direto).
export const command = (bin, args) => (/\.[cm]?js$/.test(bin) ? [process.execPath, [bin, ...args]] : [bin, args])

// null quando está instalado e logado; senão o código do motivo.
export function claudeProblem(bin, configDir) {
  return new Promise((done) =>
    execFile(...command(bin, ['auth', 'status']), { env: claudeEnv(process.env, configDir), timeout: 15_000, windowsHide: true }, (err, stdout) => {
      if (err && err.code === 'ENOENT') return done('claude_missing')
      done(/"loggedIn":\s*false/.test(stdout) ? 'engine_login' : null)
    }))
}

// onText: o texto aos pedaços. onTool: cada ferramenta usada (só existe no trabalho com código).
// onImage: cada print que ele tirou, em base64.
// files: PDF e imagens (name, mime, data em base64) que vão dentro do pedido, sem passar pelo disco.
// onSession: o número da sessão, assim que o Claude o diz. Com ele dá para continuar depois de uma queda.
export function runClaude({ bin, args, prompt, files = [], cwd = tmpdir(), configDir, env = {}, signal, onText, onTool, onImage, onSession }) {
  return new Promise((ok, fail) => {
    const child = spawn(...command(bin, files.length ? [...args, '--input-format', 'stream-json'] : args), { cwd, env: { ...claudeEnv(process.env, configDir), ...env }, windowsHide: true, signal })
    let rest = ''
    let stderr = ''
    let wrote = false
    let result = null
    let session = ''
    const line = (raw) => {
      if (!raw.startsWith('{')) return
      let ev
      try {
        ev = JSON.parse(raw)
      } catch {
        return
      }
      if (!session && typeof ev.session_id === 'string' && ev.session_id) onSession?.((session = ev.session_id))
      if (ev.type === 'stream_event' && ev.event?.delta?.type === 'text_delta') {
        wrote = true
        onText?.(ev.event.delta.text)
      } else if (ev.type === 'assistant') {
        for (const part of ev.message?.content ?? []) if (part.type === 'tool_use') onTool?.(part.name, part.input ?? {})
      } else if (ev.type === 'user' && onImage) {
        for (const part of Array.isArray(ev.message?.content) ? ev.message.content : []) for (const c of Array.isArray(part.content) ? part.content : []) if (c.type === 'image' && c.source?.data) onImage(c.source.data, c.source.media_type)
      } else if (ev.type === 'result') result = ev
    }
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      const lines = (rest + chunk).split('\n')
      rest = lines.pop()
      lines.forEach(line)
    })
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      if (stderr.length < 4000) stderr += chunk
    })
    child.on('error', (err) => fail(err.code === 'ENOENT' ? new ClaudeError('claude_missing') : err))
    child.on('close', (code) => {
      line(rest)
      if (code !== 0 || !result || result.is_error) return fail(failure(result?.result || stderr || `saiu com código ${code}`))
      if (!wrote && result.result) onText?.(result.result)
      ok({ text: result.result ?? '', session: result.session_id ?? '', costUsd: result.total_cost_usd ?? 0 })
    })
    child.stdin.on('error', () => {})
    if (!files.length) return child.stdin.end(prompt)
    const seen = files.map((f) => ({ type: f.mime === 'application/pdf' ? 'document' : 'image', source: { type: 'base64', media_type: f.mime, data: f.data } }))
    child.stdin.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content: [...seen, { type: 'text', text: prompt }] } })}\n`)
  })
}
