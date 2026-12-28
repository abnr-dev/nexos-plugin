// A prova de um card: abre o projeto na cópia dele, tira prints e grava um vídeo com o Chrome ou o Edge deste computador.
// Sem dependências: fala com o navegador pelo protocolo de depuração dele. Só visita o endereço local do próprio projeto.
import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as openPort } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { claudeEnv } from './claude.mjs'

const run = promisify(execFile)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const win = process.platform === 'win32'
// O motivo de não haver prova. Nunca derruba o card.
// scene: arrumar o projeto por um momento pode resolver (faltam dados ou configuração nesta cópia).
export class NoProof extends Error {
  constructor(text, scene = false) {
    super(text)
    this.scene = scene
  }
}

const LOCKS = [['package-lock.json', 'npm', 'npm ci --ignore-scripts --no-audit --no-fund'], ['pnpm-lock.yaml', 'pnpm', 'pnpm install --frozen-lockfile --ignore-scripts'], ['yarn.lock', 'yarn', 'yarn install --frozen-lockfile --ignore-scripts']]
const readPackage = (tree) => {
  try {
    return JSON.parse(readFileSync(join(tree, 'package.json'), 'utf8'))
  } catch {
    return null
  }
}
// npx nunca baixa nada: só roda o que o projeto já instalou. No Windows, comando escrito como VAR=valor só funciona no bash do Git.
export function npmEnv(tree) {
  const unix = Object.values(readPackage(tree)?.scripts ?? {}).some((s) => /(^|&&\s*)[A-Z_][A-Z0-9_]*=\S/.test(s))
  const bash = win && unix && [process.env.CLAUDE_CODE_GIT_BASH_PATH, join(process.env.PROGRAMFILES ?? 'C:/Program Files', 'Git/bin/bash.exe'), join(process.env.LOCALAPPDATA ?? 'C:/', 'Programs/Git/bin/bash.exe')].find((p) => p && existsSync(p))
  return { npm_config_yes: 'false', ...(bash ? { npm_config_script_shell: bash } : {}) }
}
// Os comandos são fixos (nada vem do card), por isso podem passar pelo terminal, que no Windows é quem acha o npm.
const shell = (command, cwd, signal, timeout) => run(command, { cwd, signal, timeout, shell: true, windowsHide: true, maxBuffer: 32 * 1024 * 1024, env: claudeEnv(process.env) })

// A cópia nasce sem as dependências, e sem elas os testes não rodam. Os scripts de instalação delas não são executados.
export async function prepare(tree, signal, step) {
  const pack = readPackage(tree)
  const lock = LOCKS.find(([file]) => existsSync(join(tree, file)))
  if (!pack || !lock || existsSync(join(tree, 'node_modules'))) return
  // Só onde o repositório ignora a pasta: ela nunca pode entrar no commit.
  if (!(await run('git', ['-C', tree, 'check-ignore', '-q', 'node_modules/x']).then(() => true, () => false))) return
  step('Instalando as dependências do projeto')
  try {
    await shell(lock[2], tree, signal, 8 * 60_000)
    if (pack.dependencies?.['@prisma/client'] ?? pack.devDependencies?.prisma) await shell('npx --no-install prisma generate', tree, signal, 3 * 60_000)
  } catch (err) {
    if (signal.aborted) throw err
    step(`As dependências não instalaram: ${String(err.stderr || err.message).trim().split('\n').slice(0, 3).join(' ').slice(0, 300)}`)
  }
}

const freePort = () => new Promise((ok, fail) => {
  const s = openPort().once('error', fail).listen(0, '127.0.0.1', () => {
    const { port } = s.address()
    s.close(() => ok(port))
  })
})

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.woff2': 'font/woff2' }
async function serveFolder(root) {
  const port = await freePort()
  const server = createServer((req, res) => {
    let path = resolve(root, `.${decodeURIComponent(new URL(req.url, 'http://x').pathname)}`)
    if (!extname(path)) path = join(path, 'index.html')
    if (!path.startsWith(root + sep) || path.includes(`${sep}.git${sep}`) || !existsSync(path)) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream' }).end(readFileSync(path))
  })
  await new Promise((r) => server.listen(port, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${port}`, close: () => (server.closeAllConnections(), server.close()) }
}

function kill(child) {
  if (child.exitCode !== null) return Promise.resolve()
  const gone = new Promise((r) => child.once('close', r))
  if (win) execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {})
  else {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {}
  }
  return Promise.race([gone, wait(5000)])
}

// Sobe o projeto. O endereço é o que ele mesmo escreve no terminal; quem não escreve, atende na porta pedida por PORT.
async function open(tree, wanted, signal, step) {
  const pack = readPackage(tree)
  const script = wanted || ['dev', 'start', 'preview', 'serve'].find((s) => pack?.scripts?.[s])
  if (!script || !pack?.scripts?.[script]) {
    if (existsSync(join(tree, 'index.html'))) return serveFolder(resolve(tree))
    throw new NoProof(wanted ? `o projeto não tem o comando npm run ${wanted}` : 'o projeto não tem uma tela que abra com npm run dev')
  }
  if (!/^[\w:.-]{1,60}$/.test(script)) throw new NoProof('o nome do comando não é válido')
  if (!existsSync(join(tree, 'node_modules')) && Object.keys({ ...pack.dependencies, ...pack.devDependencies }).length) throw new NoProof('as dependências do projeto não foram instaladas')
  step(`Abrindo o projeto com npm run ${script}`)
  const port = await freePort()
  const child = spawn(`npm run ${script}`, { cwd: tree, shell: true, windowsHide: true, detached: !win, env: { ...claudeEnv(process.env), ...npmEnv(tree), PORT: String(port), BROWSER: 'none', NO_COLOR: '1', NEXT_TELEMETRY_DISABLED: '1' } })
  let out = ''
  const add = (d) => (out = (out + d).slice(-20_000))
  child.stdout.on('data', add)
  child.stderr.on('data', add)
  child.on('error', () => {})
  const answers = (url) => fetch(url, { signal: AbortSignal.timeout(20_000), redirect: 'manual' }).then(() => true, () => false)
  try {
    for (const end = Date.now() + 90_000; Date.now() < end; await wait(400)) {
      signal.throwIfAborted()
      if (child.exitCode !== null) throw new NoProof(`o projeto fechou ao abrir: ${out.trim().split('\n').slice(-4).join(' ').slice(0, 400)}`, true)
      const said = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)/.exec(out.replace(/\x1b\[[\d;]*m/g, ''))
      const url = said ? `http://localhost:${said[1]}` : `http://localhost:${port}`
      if (await answers(url)) return { url, close: () => kill(child) }
    }
    throw new NoProof('o projeto não abriu em um minuto e meio', true)
  } catch (err) {
    await kill(child)
    throw err
  }
}

function findBrowser() {
  const { PROGRAMFILES: a, 'PROGRAMFILES(X86)': b, LOCALAPPDATA: c } = process.env
  const list = process.env.NEXOS_BROWSER ? [process.env.NEXOS_BROWSER]
    : win ? [a, b, c].filter(Boolean).flatMap((d) => [join(d, 'Google/Chrome/Application/chrome.exe'), join(d, 'Microsoft/Edge/Application/msedge.exe')])
      : process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
        : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge', join(homedir(), '.local/bin/chromium')]
  return list.find((p) => existsSync(p))
}

async function browser(signal) {
  const bin = findBrowser()
  if (!bin) throw new NoProof('não achei o Chrome nem o Edge neste computador')
  const profile = mkdtempSync(join(tmpdir(), 'nexos-prova-'))
  const child = spawn(bin, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank'], { stdio: 'ignore', windowsHide: true, detached: !win })
  child.on('error', () => {})
  const close = async () => {
    await kill(child)
    rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
  }
  try {
    const file = join(profile, 'DevToolsActivePort')
    for (const end = Date.now() + 20_000; !existsSync(file) || readFileSync(file, 'utf8').split('\n').length < 2; await wait(100)) {
      signal.throwIfAborted()
      if (Date.now() > end || child.exitCode !== null) throw new NoProof('o navegador não abriu')
    }
    const [port, path] = readFileSync(file, 'utf8').split('\n')
    const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`)
    await new Promise((ok, fail) => ((socket.onopen = ok), (socket.onerror = () => fail(new NoProof('o navegador não respondeu')))))
    const asked = new Map()
    const heard = new Set()
    let next = 0
    socket.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (!m.id) return heard.forEach((h) => h(m))
      const p = asked.get(m.id)
      asked.delete(m.id)
      if (m.error) p?.fail(new Error(m.error.message))
      else p?.ok(m.result)
    }
    socket.onclose = () => asked.forEach((p) => p.fail(new NoProof('o navegador fechou')))
    const send = (method, params = {}, sessionId) => new Promise((ok, fail) => {
      const id = ++next
      asked.set(id, { ok, fail })
      socket.send(JSON.stringify({ id, method, params, sessionId }))
      setTimeout(() => asked.delete(id) && fail(new NoProof('o navegador demorou demais')), 60_000).unref()
    })
    const tab = async () => {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
      const call = (method, params) => send(method, params, sessionId)
      await call('Page.enable')
      const on = (method, fn) => {
        const h = (m) => m.sessionId === sessionId && m.method === method && fn(m.params)
        heard.add(h)
        return () => heard.delete(h)
      }
      const js = async (expression) => {
        const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
        return r.result.value
      }
      return { call, on, js }
    }
    return { tab, close }
  } catch (err) {
    await close()
    throw err
  }
}

const SIZES = [{ name: 'computador', width: 1280, height: 800, mobile: false }, { name: 'celular', width: 390, height: 844, mobile: true }]

async function visit(tab, url, size) {
  await tab.call('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile })
  await tab.call('Network.enable')
  let status = 0
  let busy = 0
  let quiet = Date.now()
  const off = [
    tab.on('Network.responseReceived', (p) => p.type === 'Document' && (status = p.response.status)),
    tab.on('Network.requestWillBeSent', (p) => p.type !== 'EventSource' && (busy++, (quiet = Date.now()))),
    tab.on('Network.loadingFinished', () => (busy--, (quiet = Date.now()))),
    tab.on('Network.loadingFailed', () => (busy--, (quiet = Date.now()))),
  ]
  // De uma página vazia: com #id, ir para o mesmo endereço só rolaria a tela, sem carregar de novo.
  await tab.call('Page.navigate', { url: 'about:blank' })
  const { errorText } = await tab.call('Page.navigate', { url })
  if (errorText) throw new NoProof(`a tela não abriu (${errorText})`)
  // Pronta: carregou e a rede parou por meio segundo. Página que nunca para de pedir coisas tem limite.
  for (const end = Date.now() + 25_000; Date.now() < end; await wait(100)) {
    if (Date.now() - quiet > (busy > 0 ? 3000 : 500) && (await tab.js('document.readyState').catch(() => '')) === 'complete') break
  }
  await tab.js('document.fonts.ready.then(() => 1)').catch(() => {})
  off.forEach((f) => f())
  return status
}

// Os quadros da tela viram um vídeo dentro do próprio navegador, que já sabe gravar vídeo.
// stay: a parte da tela que mudou já está à vista; fica nela em vez de rolar a página.
async function record(chrome, tab, size, stay) {
  const frames = []
  const off = tab.on('Page.screencastFrame', (p) => {
    frames.push({ data: p.data, at: p.metadata.timestamp })
    void tab.call('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {})
  })
  await tab.call('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: size.width, maxHeight: size.height, everyNthFrame: 2 })
  await wait(700)
  // Rola a página inteira, devagar, até 10 segundos.
  if (stay) await wait(5000)
  else await tab.js(`(async () => { const end = document.documentElement.scrollHeight - innerHeight; const ms = Math.min(10000, Math.max(800, end * 1.6)); const t0 = performance.now(); for (;;) { const k = Math.min(1, (performance.now() - t0) / ms); scrollTo({ top: end * k, behavior: 'instant' }); if (k === 1) return; await new Promise(requestAnimationFrame) } })()`)
  await wait(700)
  await tab.call('Page.stopScreencast')
  off()
  if (frames.length < 2) return null
  // Uma página vazia nossa: o codificador de vídeo só existe em endereço local ou seguro.
  const port = await freePort()
  const server = createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<title>nexos</title>'))
  await new Promise((r) => server.listen(port, '127.0.0.1', r))
  try {
    const studio = await chrome.tab()
    await visit(studio, `http://127.0.0.1:${port}/`, size)
    await studio.js(`window.shots = []; 1`)
    for (const f of frames) await studio.js(`shots.push({ at: ${Math.round((f.at - frames[0].at) * 1000)}, src: 'data:image/jpeg;base64,${f.data}' }); 1`)
    const { width, height, chunks } = await studio.js(`(async () => {
      const chunks = []; let failed; let key = -9999; let width, height
      const enc = new VideoEncoder({ error: (e) => (failed = e), output: (c) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); let s = ''; for (let k = 0; k < b.length; k += 32768) s += String.fromCharCode(...b.subarray(k, k + 32768)); chunks.push({ at: c.timestamp / 1000, key: c.type === 'key', data: btoa(s) }) } })
      for (const { at, src } of shots) {
        const i = await createImageBitmap(await (await fetch(src)).blob())
        if (!width) { width = i.width; height = i.height; enc.configure({ codec: 'vp8', width, height, bitrate: 2000000, latencyMode: 'quality' }) }
        const f = new VideoFrame(i, { timestamp: at * 1000 }); const keyFrame = at - key >= 2000; if (keyFrame) key = at
        enc.encode(f, { keyFrame }); f.close(); i.close()
      }
      await enc.flush(); if (failed) throw failed
      return { width, height, chunks }
    })()`)
    return webm(width, height, chunks.map((c) => ({ ...c, data: Buffer.from(c.data, 'base64') })))
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

// O menor arquivo .webm que os navegadores tocam: um cabeçalho, uma faixa e um bloco a cada quadro-chave.
function webm(width, height, chunks) {
  const el = (id, ...body) => {
    const data = Buffer.concat(body)
    const size = Buffer.alloc(8)
    size.writeBigUInt64BE((1n << 56n) | BigInt(data.length))
    return Buffer.concat([Buffer.from(id, 'hex'), size, data])
  }
  const n = (v) => {
    const b = Buffer.alloc(4)
    b.writeUInt32BE(v)
    return b
  }
  const float = Buffer.alloc(8)
  float.writeDoubleBE(chunks.at(-1).at + 400)
  const clusters = []
  for (const c of chunks) {
    if (c.key || !clusters.length) clusters.push({ at: Math.round(c.at), blocks: [] })
    const k = clusters.at(-1)
    const head = Buffer.from([0x81, 0, 0, c.key ? 0x80 : 0])
    head.writeInt16BE(Math.round(c.at) - k.at, 1)
    k.blocks.push(el('a3', head, c.data))
  }
  return Buffer.concat([
    el('1a45dfa3', el('4286', n(1)), el('42f7', n(1)), el('42f2', n(4)), el('42f3', n(8)), el('4282', Buffer.from('webm')), el('4287', n(2)), el('4285', n(2))),
    el('18538067',
      el('1549a966', el('2ad7b1', n(1_000_000)), el('4489', float), el('4d80', Buffer.from('nexos')), el('5741', Buffer.from('nexos'))),
      el('1654ae6b', el('ae', el('d7', n(1)), el('73c5', n(1)), el('83', n(1)), el('86', Buffer.from('V_VP8')), el('e0', el('b0', n(width)), el('ba', n(height))))),
      ...clusters.map((c) => el('1f43b675', el('e7', n(c.at)), ...c.blocks))),
  ])
}

const shoot = async (tab, clip) => Buffer.from((await tab.call('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 }, captureBeyondViewport: true } : {}) })).data, 'base64')

// Põe à vista a parte da tela com aquele id. false: ela não existe.
async function reach(tab, page) {
  const id = page.split('#')[1]
  if (!id) return true
  const there = await tab.js(`(() => { const el = document.getElementById(${JSON.stringify(id)}); if (!el) return false; const top = el.getBoundingClientRect().top + scrollY; scrollTo({ top: Math.max(0, top - Math.max(16, (innerHeight - el.offsetHeight) / 2)), behavior: 'instant' }); return true })()`)
  // O que entra em cena ao rolar, e as imagens que só carregam quando aparecem.
  await wait(1200)
  return there
}

// A página inteira, até 5 telas de altura. Passa por ela antes, para o que só carrega ao rolar.
async function whole(tab, size) {
  const height = await tab.js('document.documentElement.scrollHeight')
  if (height <= size.height + 40) return null
  await tab.js(`(async () => { for (let y = 0; y < Math.min(${size.height * 5}, document.documentElement.scrollHeight); y += innerHeight * 0.8) { scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 200)) } scrollTo({ top: 0, behavior: 'instant' }) })()`)
  await wait(500)
  return { x: 0, y: 0, width: size.width, height: Math.min(height, size.height * 5) }
}

// Devolve os arquivos em `out`, o que houver a observar e as telas que não deu para mostrar (erro, ou a parte pedida não está lá). Lança NoProof quando não dá para provar nada.
// Quem valida testa o sistema como uma pessoa: o projeto sobe aqui, num navegador sem janela e sem as contas de ninguém, e o Claude
// manda abrir, clicar, escrever e tirar print pelo comando nexos-qa. Só anda dentro do sistema local: página de fora não abre.
export async function qaSession({ tree, script, out, signal, step }) {
  const site = await open(tree, script, signal, step)
  let chrome, server
  const close = async () => { server?.closeAllConnections(); server?.close(); await chrome?.close(); await site.close() }
  try {
    chrome = await browser(signal)
    const tab = await chrome.tab()
    mkdirSync(out, { recursive: true })
    const local = (url) => { try { return /^(about|data|blob):/.test(url) || ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) } catch { return false } }
    await tab.call('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document' }] })
    tab.on('Fetch.requestPaused', (p) => void tab.call(local(p.request.url) ? 'Fetch.continueRequest' : 'Fetch.failRequest', local(p.request.url) ? { requestId: p.requestId } : { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {}))
    let size = SIZES[0]
    let shots = 0
    const settle = async () => { await wait(900); for (const end = Date.now() + 8000; Date.now() < end && (await tab.js('document.readyState').catch(() => '')) !== 'complete'; await wait(150)); }
    // O que uma pessoa veria: o texto da tela, e o que dá para clicar e preencher.
    const view = () => tab.js(`(() => {
      const seen = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' }
      const name = (e) => (e.getAttribute('aria-label') || e.innerText || e.value || e.title || e.getAttribute('placeholder') || e.name || '').replace(/\\s+/g, ' ').trim().slice(0, 80)
      const uniq = (l) => [...new Set(l.filter(Boolean))].slice(0, 60)
      const clicks = uniq([...document.querySelectorAll('button, a[href], [role=button], [role=tab], [role=menuitem], [role=switch], input[type=submit], input[type=button], input[type=checkbox], input[type=radio], summary')].filter(seen).map(name))
      const label = (e) => (e.labels && e.labels[0] ? e.labels[0].innerText : e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.name || e.id || '').replace(/\\s+/g, ' ').trim().slice(0, 80)
      const fields = uniq([...document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable=true]')].filter(seen).map((e) => label(e) + (e.value ? ' = ' + String(e.value).slice(0, 60) : '')))
      return ['Endereço: ' + location.pathname + location.search + location.hash, 'Título: ' + document.title, '', (document.body.innerText || '').replace(/\\n{3,}/g, '\\n\\n').slice(0, 6000), '', 'Dá para clicar em: ' + (clicks.join(' | ') || 'nada'), 'Campos: ' + (fields.join(' | ') || 'nenhum')].join('\\n')
    })()`)
    const find = (kind, text) => tab.js(`(() => {
      const want = ${JSON.stringify(String(text))}.replace(/\\s+/g, ' ').trim().toLowerCase()
      const seen = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' }
      const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim().toLowerCase()
      const all = [...document.querySelectorAll(${kind === 'field' ? `'input:not([type=hidden]), textarea, select, [contenteditable=true]'` : `'button, a[href], [role=button], [role=tab], [role=menuitem], [role=switch], input[type=submit], input[type=button], input[type=checkbox], input[type=radio], summary, label, [onclick]'`})].filter(seen)
      const names = (e) => [e.getAttribute('aria-label'), e.innerText, e.value, e.title, e.getAttribute('placeholder'), e.name, e.id, e.labels && e.labels[0] && e.labels[0].innerText].map(norm).filter(Boolean)
      const el = all.find((e) => names(e).includes(want)) || all.find((e) => names(e).some((n) => n.includes(want)))
      if (!el) return null
      el.scrollIntoView({ block: 'center' })
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })()`)
    const mouse = async ({ x, y }) => {
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await tab.call('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 })
    }
    const acts = {
      abrir: async ([path = '/']) => {
        if (!/^\/(?!\/)/.test(path)) return 'Só caminhos do próprio sistema, como /pedidos. Endereço de fora não abre aqui.'
        const status = await visit(tab, site.url + path, size)
        return `${status >= 400 ? `A página respondeu com erro ${status}.\n` : ''}${await view()}`
      },
      ler: () => view(),
      clicar: async ([text = '']) => {
        const at = await find('click', text)
        if (!at) return `Não achei nada para clicar com o texto "${text}".\n\n${await view()}`
        await mouse(at)
        await settle()
        return view()
      },
      escrever: async ([field = '', value = '']) => {
        const at = await find('field', field)
        if (!at) return `Não achei o campo "${field}".\n\n${await view()}`
        await mouse(at)
        await tab.js(`(() => { const e = document.activeElement; if (e && 'select' in e) e.select(); else if (e && e.isContentEditable) document.execCommand('selectAll'); return 1 })()`)
        await tab.call('Input.insertText', { text: String(value).slice(0, 4000) })
        return `Escrito em "${field}".`
      },
      tecla: async ([key = 'Enter']) => {
        const k = { Enter: ['Enter', 13, '\r'], Tab: ['Tab', 9, ''], Escape: ['Escape', 27, ''] }[key]
        if (!k) return 'Teclas aceitas: Enter, Tab, Escape.'
        for (const type of ['keyDown', 'keyUp']) await tab.call('Input.dispatchKeyEvent', { type, key: k[0], code: k[0], windowsVirtualKeyCode: k[1], ...(type === 'keyDown' && k[2] ? { text: k[2] } : {}) })
        await settle()
        return view()
      },
      print: async () => {
        const { data } = await tab.call('Page.captureScreenshot', { format: 'png' })
        const path = join(out, `teste-${++shots}.png`)
        writeFileSync(path, Buffer.from(data, 'base64'))
        return `Print guardado. Abra com a ferramenta Read: ${path}`
      },
      celular: async () => { size = SIZES[1]; await tab.call('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: true }); return 'Agora no tamanho de celular (390 px).' },
      computador: async () => { size = SIZES[0]; await tab.call('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: false }); return 'Agora no tamanho de computador (1280 px).' },
    }
    const token = randomBytes(18).toString('hex')
    // Um pedido por vez: o navegador é um só.
    let line = Promise.resolve()
    server = createServer((req, res) => {
      let body = ''
      req.on('data', (d) => (body.length < 20_000 ? (body += d) : req.destroy()))
      req.on('end', () => {
        if (req.method !== 'POST' || req.url !== `/${token}`) return void res.writeHead(404).end()
        line = line.then(async () => {
          try {
            const { act, args } = JSON.parse(body)
            const run = Object.hasOwn(acts, act) ? acts[act] : null
            if (!run) return void res.writeHead(400).end(`Não conheço "${act}". Use: abrir, ler, clicar, escrever, tecla, print, celular, computador.`)
            const text = await run(Array.isArray(args) ? args.map(String) : [])
            if (shots <= 30) step(`Testando no navegador: ${act} ${(args ?? []).join(' ').slice(0, 80)}`)
            res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(String(text).slice(0, 12_000))
          } catch (err) {
            res.writeHead(500).end(`Não deu: ${err instanceof Error ? err.message : err}`)
          }
        })
      })
    })
    const port = await freePort()
    await new Promise((r) => server.listen(port, '127.0.0.1', r))
    return { url: site.url, env: { NEXOS_QA: `http://127.0.0.1:${port}/${token}` }, close }
  } catch (err) {
    await close()
    throw err
  }
}

export async function prove({ tree, script, pages, out, signal, step }) {
  await prepare(tree, signal, step)
  const site = await open(tree, script, signal, step)
  let chrome
  try {
    chrome = await browser(signal)
    rmSync(out, { recursive: true, force: true })
    mkdirSync(out, { recursive: true })
    const files = []
    const notes = []
    const missing = new Set()
    const tab = await chrome.tab()
    // Com o movimento do site, mesmo que este computador peça menos.
    const motion = (value) => tab.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] })
    await motion('no-preference')
    for (const [i, page] of pages.entries()) {
      for (const size of SIZES) {
        signal.throwIfAborted()
        let status
        try {
          status = await visit(tab, site.url + page, size)
        } catch (err) {
          if (!(err instanceof NoProof)) throw err
          notes.push(`${page}: ${err.message}`)
          missing.add(page)
          break
        }
        if (status >= 400) missing.add(page)
        if (status >= 400 && size === SIZES[0]) notes.push(`${page} respondeu com erro ${status}`)
        const print = (data, name, label, height = size.height) => {
          const path = join(out, `${i + 1}-${size.name}${name}.png`)
          writeFileSync(path, data)
          files.push({ kind: 'print', path, page, label: `${page} no ${size.name}${label}`, width: size.width, height })
          step(`Print: ${page} no ${size.name}${label}`)
        }
        const part = page.includes('#')
        const found = await reach(tab, page)
        if (!found) missing.add(page)
        if (!found && size === SIZES[0]) notes.push(`${page}: não achei essa parte na tela, o print é da página`)
        const clip = part && found ? null : await whole(tab, size)
        const first = await shoot(tab, clip)
        print(first, '', '', clip?.height)
        if (clip) continue
        // Tela que se mexe: um segundo momento e, no computador, como fica para quem pediu menos movimento.
        await wait(1500)
        const second = await shoot(tab)
        if (second.equals(first)) continue
        print(second, '-depois', ', um momento depois')
        if (size !== SIZES[0]) continue
        await motion('reduce')
        try {
          await visit(tab, site.url + page, size)
          await reach(tab, page)
          const calm = await shoot(tab)
          print(calm, '-calmo', ', com movimento reduzido')
          await wait(1500)
          if (!(await shoot(tab)).equals(calm)) notes.push(`${page}: com movimento reduzido, algo na tela continua se mexendo`)
        } finally {
          await motion('no-preference')
        }
      }
    }
    if (!files.length) throw new NoProof(notes.join('; '), true)
    // O vídeo é da primeira tela que abriu.
    const first = files[0].page
    try {
      await visit(tab, site.url + first, SIZES[0])
      const stay = first.includes('#') && (await reach(tab, first))
      const made = await record(chrome, tab, SIZES[0], stay)
      if (made) {
        const path = join(out, 'video.webm')
        writeFileSync(path, made)
        files.push({ kind: 'video', path, label: first, width: SIZES[0].width, height: SIZES[0].height })
        step(`Vídeo: ${first}`)
      }
    } catch (err) {
      signal.throwIfAborted()
      notes.push(`o vídeo não foi gravado: ${err.message.slice(0, 200)}`)
    }
    return { files, notes, missing: [...missing] }
  } finally {
    await Promise.all([chrome?.close(), site.close()])
  }
}
