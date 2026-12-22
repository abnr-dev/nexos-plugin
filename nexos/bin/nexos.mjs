#!/usr/bin/env node
// Conector do nexos: liga o Claude Code deste computador ao chat do time. Um arquivo só, sem dependências (Node 22+).
import { execFile, execFileSync, spawn } from 'node:child_process'
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chatArgs, claudeProblem, runClaude, workArgs } from './claude.mjs'

const HOME = process.env.NEXOS_HOME ?? join(homedir(), '.nexos')
const CONFIG = join(HOME, 'config.json')
const PID = join(HOME, 'ligado.pid')
const LOG = join(HOME, 'conector.log')
const BIN = process.env.NEXOS_CLAUDE_BIN || 'claude'
const run = promisify(execFile)

const read = () => {
  try {
    return { connections: [], projects: {}, ...JSON.parse(readFileSync(CONFIG, 'utf8')) }
  } catch {
    return { connections: [], projects: {} }
  }
}
function write(config) {
  mkdirSync(HOME, { recursive: true, mode: 0o700 })
  // Só o dono lê: aqui ficam os tokens das conexões.
  writeFileSync(`${CONFIG}.novo`, JSON.stringify(config, null, 2), { mode: 0o600 })
  renameSync(`${CONFIG}.novo`, CONFIG)
}

// Ligado = o processo existe e tocou no arquivo há menos de 45 s (o número do processo pode ter sido reaproveitado).
function running() {
  try {
    const pid = Number(readFileSync(PID, 'utf8'))
    if (Date.now() - statSync(PID).mtimeMs > 45_000) return null
    process.kill(pid, 0)
    return pid
  } catch {
    return null
  }
}

const say = (...a) => console.log(...a)
const PROBLEMS = {
  claude_missing: 'O Claude Code não foi encontrado neste computador.',
  engine_login: 'O Claude Code não está logado. Abra "claude" no terminal e entre na sua conta.',
}

async function connect(url, code, flags) {
  if (!url || !code) throw new Error('Uso: nexos.mjs conectar <endereço do nexos> <código>')
  const base = new URL(url).origin
  const configDir = flags.conta ? resolve(flags.conta) : undefined
  const problem = await claudeProblem(BIN, configDir)
  if (problem) throw new Error(PROBLEMS[problem])
  const name = flags.nome || `Claude de ${hostname()}`
  const res = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name, host: hostname() }) })
  if (!res.ok) throw new Error(res.status === 404 ? 'O código venceu ou já foi usado. Gere outro na tela do nexos.' : res.status === 429 ? 'Muitas tentativas. Espere 10 minutos.' : `O nexos respondeu ${res.status}.`)
  const { token, id } = await res.json()
  const config = read()
  config.connections.push({ url: base, id, token, name, ...(configDir ? { configDir } : {}) })
  write(config)
  stop()
  start()
  say(`Conectado: ${name} está ligado a ${base}. Veja o ponto verde na tela do nexos.`)
}

// Ligar junto com a máquina. O conector roda de uma cópia na pasta dele, porque a do plugin muda a cada atualização.
const COPY = join(HOME, 'conector')
const UNIT = join(homedir(), '.config', 'systemd', 'user', 'nexos.service')
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
const hasUnit = () => process.platform === 'linux' && existsSync(UNIT)
function copyBin() {
  const from = dirname(fileURLToPath(import.meta.url))
  if (resolve(from) === resolve(COPY)) return
  mkdirSync(COPY, { recursive: true, mode: 0o700 })
  for (const f of ['nexos.mjs', 'claude.mjs']) copyFileSync(join(from, f), join(COPY, f))
}
const unitText = () => `[Unit]\nDescription=Conector do nexos\nAfter=network-online.target\n\n[Service]\nExecStart="${process.execPath}" "${join(COPY, 'nexos.mjs')}" ligar\nEnvironment="PATH=${process.env.PATH}"\nEnvironment="NEXOS_HOME=${HOME}"\nRestart=always\nRestartSec=5\n\n[Install]\nWantedBy=default.target\n`

async function service(action = 'ligar') {
  if (!['ligar', 'desligar'].includes(action)) throw new Error('Uso: nexos.mjs servico ligar|desligar')
  const on = action === 'ligar'
  if (process.platform === 'win32') {
    if (on) {
      copyBin()
      await run('reg', ['add', RUN_KEY, '/v', 'nexos', '/t', 'REG_SZ', '/d', `"${process.execPath}" "${join(COPY, 'nexos.mjs')}" iniciar`, '/f'])
      start()
    } else await run('reg', ['delete', RUN_KEY, '/v', 'nexos', '/f']).catch(() => {})
    return say(on ? 'Pronto: o conector liga sozinho quando você entra no Windows.' : 'O conector não liga mais sozinho com o Windows.')
  }
  if (process.platform !== 'linux') throw new Error('Por enquanto, só Linux e Windows ligam sozinhos. Aqui, use: nexos.mjs iniciar')
  const ctl = (...a) => run('systemctl', ['--user', ...a])
  if (!on) {
    await ctl('disable', '--now', 'nexos').catch(() => {})
    rmSync(UNIT, { force: true })
    return say('Serviço removido e conector desligado.')
  }
  stop()
  copyBin()
  mkdirSync(dirname(UNIT), { recursive: true })
  writeFileSync(UNIT, unitText())
  await ctl('daemon-reload')
  await ctl('enable', 'nexos')
  await ctl('restart', 'nexos')
  // Sem isto o serviço para quando a pessoa sai do SSH.
  const stays = await run('loginctl', ['enable-linger']).then(() => true, () => false)
  say(stays ? 'Pronto: o conector roda como serviço e volta sozinho quando a máquina reinicia.' : 'O serviço está ligado, mas para ao sair do SSH. Rode uma vez: sudo loginctl enable-linger $USER')
}

// Em segundo plano, sem prender o terminal.
function start() {
  if (hasUnit()) {
    execFileSync('systemctl', ['--user', 'start', 'nexos'])
    return true
  }
  if (running()) return false
  mkdirSync(HOME, { recursive: true, mode: 0o700 })
  if (existsSync(LOG) && statSync(LOG).size > 1_000_000) rmSync(LOG)
  const out = openSync(LOG, 'a')
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'ligar'], { detached: true, stdio: ['ignore', out, out], windowsHide: true, cwd: HOME })
  writeFileSync(PID, String(child.pid))
  child.unref()
  closeSync(out)
  return true
}

function stop() {
  if (hasUnit()) execFileSync('systemctl', ['--user', 'stop', 'nexos'])
  const pid = running()
  if (pid) process.kill(pid)
  rmSync(PID, { force: true })
  return !!pid
}

function status() {
  const config = read()
  const pid = running()
  say(pid ? `Conector ligado (processo ${pid}).` : 'Conector desligado. Ligue com: nexos.mjs iniciar')
  for (const c of config.connections) say(`- ${c.name}: ${c.url}`)
  if (!config.connections.length) say('Nenhuma conexão. No nexos, abra "Agentes e IAs" e clique em Conectar Claude.')
  for (const [key, dir] of Object.entries(config.projects)) say(`- projeto ${key}: ${dir}`)
}

async function project(key, dir) {
  if (!key || !dir) throw new Error('Uso: nexos.mjs projeto <chave> <pasta do repositório>')
  const { stdout } = await run('git', ['-C', resolve(dir), 'rev-parse', '--show-toplevel']).catch(() => {
    throw new Error('Essa pasta não é um repositório git.')
  })
  const config = read()
  config.projects[key.toLowerCase()] = resolve(stdout.trim())
  write(config)
  if (stop()) start()
  say(`Projeto ${key.toLowerCase()} liberado: os cards dele podem rodar em cópias de ${resolve(stdout.trim())}. Para tirar: nexos.mjs esquecer ${key.toLowerCase()}`)
}

const git = (cwd, ...args) => run('git', ['-C', cwd, ...args], { maxBuffer: 32 * 1024 * 1024, windowsHide: true }).then((r) => r.stdout.trim())

// Um card: cópia separada do repositório (worktree), Claude com ferramentas só ali, commit local na branch. Nunca dá push
// e nunca mexe na pasta em que a pessoa está trabalhando.
async function work(job, conn, signal, send) {
  const dir = read().projects[job.project]
  if (!dir) throw Object.assign(new Error('projeto não liberado'), { code: 'project_not_allowed' })
  if (!/^nexos\/card-[a-z0-9-]{1,80}$/.test(job.branch)) throw new Error('branch inválida')
  const tree = join(HOME, 'trabalho', `${job.project}-${basename(job.branch)}`)
  const step = (text) => send({ t: 'step', id: job.id, text: text.slice(0, 600) })
  if (!existsSync(tree)) {
    const exists = await git(dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${job.branch}`).catch(() => '')
    await git(dir, 'worktree', 'add', ...(exists ? [tree, job.branch] : ['-b', job.branch, tree]))
  }
  step(`Cópia pronta na branch ${job.branch}`)
  const start = await git(tree, 'merge-base', 'HEAD', await git(dir, 'rev-parse', 'HEAD'))
  const { text } = await runClaude({
    bin: BIN, args: workArgs(job.model), prompt: job.prompt, cwd: tree, configDir: conn.configDir, signal,
    onTool: (name, input) => step(`${name}: ${String(input.description ?? input.file_path ?? input.command ?? input.pattern ?? '').replace(tree, '.')}`),
  })
  await git(tree, 'add', '-A')
  if (await git(tree, 'status', '--porcelain')) await git(tree, '-c', 'user.name=nexos', '-c', 'user.email=nexos@localhost', 'commit', '-q', '-m', job.title)
  const head = await git(tree, 'rev-parse', 'HEAD')
  const [files, diff] = await Promise.all([git(tree, 'diff', '--stat', start, 'HEAD'), git(tree, 'diff', start, 'HEAD')])
  return { summary: text.slice(0, 50_000), branch: job.branch, commit: head === start ? null : head, files: files.slice(0, 20_000), diff: diff.slice(0, 400_000) }
}

function keep(conn) {
  let tries = 0
  const open = () => {
    const jobs = new Map()
    const socket = new WebSocket(`${conn.url.replace(/^http/, 'ws')}/ws/machine`, { headers: { authorization: `Bearer ${conn.token}` } })
    const send = (ev) => socket.readyState === 1 && socket.send(JSON.stringify(ev))
    const hello = async () => send({ t: 'hello', projects: Object.keys(read().projects), problem: await claudeProblem(BIN, conn.configDir) })
    let timer
    socket.onopen = () => {
      tries = 0
      say(new Date().toISOString(), 'ligado a', conn.url)
      void hello()
      timer = setInterval(hello, 5 * 60_000)
    }
    socket.onmessage = async (e) => {
      const job = JSON.parse(e.data)
      if (job.t === 'stop') return jobs.get(job.id)?.abort()
      if (job.t !== 'chat' && job.t !== 'work') return
      const abort = new AbortController()
      jobs.set(job.id, abort)
      let buffer = ''
      let flush
      const push = () => {
        flush = undefined
        send({ t: 'text', id: job.id, text: buffer })
        buffer = ''
      }
      try {
        let result
        if (job.t === 'work') result = await work(job, conn, abort.signal, send)
        else {
          await runClaude({
            bin: BIN, args: chatArgs(job.system, job.model), prompt: job.prompt, configDir: conn.configDir, signal: abort.signal,
            onText: (t) => {
              buffer += t
              flush ??= setTimeout(push, 30)
            },
          })
        }
        clearTimeout(flush)
        if (buffer) push()
        send({ t: 'end', id: job.id, ...(result ? { result } : {}) })
      } catch (err) {
        clearTimeout(flush)
        if (!abort.signal.aborted) say(new Date().toISOString(), 'falhou:', err.message)
        send({ t: 'end', id: job.id, error: typeof err.code === 'string' && /^[a-z_]+$/.test(err.code) ? err.code : 'engine_failed', detail: String(err.message).slice(0, 900) })
      }
      jobs.delete(job.id)
    }
    socket.onerror = () => {}
    socket.onclose = (e) => {
      clearInterval(timer)
      for (const j of jobs.values()) j.abort()
      if (e.code === 4401) {
        // Removida na tela do nexos: esquece o token.
        say(new Date().toISOString(), 'conexão removida:', conn.name)
        const config = read()
        write({ ...config, connections: config.connections.filter((c) => c.token !== conn.token) })
        return
      }
      if (e.code === 4409) return say('ligado em outro processo')
      setTimeout(open, Math.min(1000 * 2 ** tries++, 30_000))
    }
  }
  open()
}

function serve() {
  const other = running()
  if (other && other !== process.pid) return say(`Já está ligado (processo ${other}).`)
  const { connections } = read()
  if (!connections.length) return say('Nenhuma conexão para ligar.')
  writeFileSync(PID, String(process.pid))
  setInterval(() => {
    // O arquivo sumiu ou é de outro processo: pediram para parar.
    if (!existsSync(PID) || Number(readFileSync(PID, 'utf8')) !== process.pid) process.exit(0)
    utimesSync(PID, new Date(), new Date())
  }, 10_000)
  connections.forEach(keep)
}

const [command, ...rest] = process.argv.slice(2)
const flags = {}
const args = []
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[++i]
  else args.push(rest[i])
}
const commands = {
  conectar: () => connect(args[0], args[1], flags),
  ligar: serve,
  iniciar: () => say(start() ? 'Conector ligado.' : 'O conector já estava ligado.'),
  servico: () => service(args[0]),
  parar: () => say(stop() ? 'Conector desligado.' : 'O conector já estava desligado.'),
  status,
  projeto: () => project(args[0], args[1]),
  esquecer: () => {
    const config = read()
    delete config.projects[args[0]?.toLowerCase()]
    write(config)
    if (stop()) start()
    say('Projeto esquecido.')
  },
  // Ao abrir o Claude Code: se há conexão e o conector está parado, liga. Sem conexão, fica calado.
  sessao: () => {
    if (!read().connections.length) return
    if (existsSync(COPY)) copyBin()
    start()
  },
}
try {
  if (!commands[command]) throw new Error(`Comandos: ${Object.keys(commands).filter((c) => c !== 'sessao').join(', ')}`)
  await commands[command]()
} catch (err) {
  console.error(err.cause?.code === 'ECONNREFUSED' ? 'O nexos não respondeu nesse endereço. Ele está aberto?' : err.message)
  process.exitCode = 1
}
