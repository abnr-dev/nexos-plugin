// O plugin se atualiza sozinho. O nexos só avisa que há versão nova; o código vem do repositório de onde o plugin foi instalado,
// pelo próprio Claude Code, e nunca do nexos.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { claudeEnv, command } from './claude.mjs'

const run = promisify(execFile)
export const newer = (a, b) => /^\d+\.\d+\.\d+$/.test(a) && a.localeCompare(b, 'en', { numeric: true }) > 0

// O conector ligado pelo Codex CLI roda de uma cópia do repositório do plugin, sem o Claude Code: a versão nova vem do mesmo
// repositório, pelo git. dir: a pasta da cópia. file: o conector dentro dela.
export async function fetchClone({ dir, file }, current) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -o BatchMode=yes' }
  await run('git', ['-C', dir, 'pull', '--ff-only'], { env, timeout: 180_000, windowsHide: true })
  const path = join(dir, file)
  // Um arquivo quebrado deixaria o computador desligado: ele precisa abrir antes da troca.
  const { stdout } = await run(process.execPath, [path, 'versao'], { timeout: 20_000, windowsHide: true })
  if (!newer(stdout.trim(), current)) throw new Error('a versão nova ainda não chegou ao repositório do plugin')
  return path
}

// Baixa a versão nova e devolve o conector dela, já conferido. Nada é trocado aqui.
export async function fetchNew(bin, current, configDir) {
  // Sem ninguém no teclado, o git que pedir senha falha na hora em vez de esperar.
  const env = { ...claudeEnv(process.env, configDir), GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -o BatchMode=yes' }
  const claude = async (...args) => (await run(...command(bin, ['plugin', ...args]), { env, timeout: 180_000, windowsHide: true, maxBuffer: 20_000_000 })).stdout
  const mine = async () => {
    const all = JSON.parse(await claude('list', '--json'))
    return (Array.isArray(all) ? all : []).filter((p) => /^nexos@/.test(p.id) && p.enabled !== false).map((p) => ({ id: p.id, dir: p.readFromFolder ?? p.installPath, scope: p.scope }))
  }
  const [plugin] = await mine()
  if (!plugin) throw new Error('o plugin do nexos não está instalado neste Claude Code')
  await claude('marketplace', 'update', plugin.id.slice(plugin.id.indexOf('@') + 1))
  await claude('update', plugin.id, ...(plugin.scope ? ['--scope', plugin.scope] : []), '--json')
  for (const { dir } of await mine()) {
    const file = join(dir ?? '', 'bin', 'nexos.mjs')
    if (!dir || !existsSync(file) || !newer(JSON.parse(readFileSync(join(dir, '.claude-plugin', 'plugin.json'), 'utf8')).version, current)) continue
    // Um arquivo quebrado deixaria o computador desligado: ele precisa abrir antes da troca.
    const { stdout } = await run(process.execPath, [file, 'versao'], { timeout: 20_000, windowsHide: true })
    if (newer(stdout.trim(), current)) return file
  }
  throw new Error('a versão nova ainda não chegou ao repositório do plugin')
}
