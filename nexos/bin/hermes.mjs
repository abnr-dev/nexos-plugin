// O Hermes Agent instalado nesta máquina, chamado para um pedido só: ele responde e sai. Diferente do Claude da conversa, que roda sem
// ferramenta nenhuma, o Hermes usa as dele (navegador, terminal, arquivos) e age direto. Por isso só roda onde o dono da máquina ligou.
import { execFile, spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export class HermesError extends Error {
  constructor(code, detail = '') {
    super(detail || code)
    this.code = code
  }
}

// null quando está instalado; senão o código do motivo. Se falta escolher o modelo, o próprio Hermes diz na resposta.
export function hermesProblem(bin) {
  return new Promise((done) => execFile(bin, ['--version'], { timeout: 30_000, windowsHide: true }, (err) => done(err ? 'hermes_missing' : null)))
}

const failure = (text) => new HermesError(/ProviderNotConfigured|hermes setup|hermes model/i.test(text) ? 'hermes_setup' : /401|unauthor|authenticat|log ?in/i.test(text) ? 'hermes_login' : /429|rate.?limit|quota|credit/i.test(text) ? 'engine_limit' : 'hermes_failed', text.slice(0, 600))

// all: sem pedir confirmação para comando perigoso (não há ninguém no terminal para confirmar; sem isso o Hermes recusa esses comandos).
// files: só a primeira imagem vai junto, que é o que o Hermes aceita num pedido único.
export function runHermes({ bin, system, prompt, files = [], cwd = tmpdir(), all = false, signal, onText }) {
  return new Promise((ok, fail) => {
    const image = files.find((f) => f.mime.startsWith('image/'))
    const dir = image ? mkdtempSync(join(tmpdir(), 'nexos-hermes-')) : null
    const clean = () => { if (dir) rmSync(dir, { recursive: true, force: true }) }
    const args = ['chat', '--query-file', '-', '--format', 'stream-json', '--source', 'tool', ...(all ? ['--yolo'] : [])]
    if (image) {
      const path = join(dir, `anexo.${image.mime.split('/')[1].replace(/[^a-z0-9]/g, '') || 'png'}`)
      writeFileSync(path, Buffer.from(image.data, 'base64'))
      args.push('--image', path)
    }
    let child
    try {
      child = spawn(bin, args, { cwd, windowsHide: true, signal })
    } catch (err) {
      clean()
      return fail(err)
    }
    let rest = ''
    let stderr = ''
    let result = null
    const line = (raw) => {
      if (!raw.startsWith('{')) return
      try {
        const ev = JSON.parse(raw)
        if (ev.type === 'result') result = ev
      } catch { /* linha que não é evento */ }
    }
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      const lines = (rest + chunk).split('\n')
      rest = lines.pop()
      lines.forEach(line)
    })
    child.stderr.setEncoding('utf8').on('data', (chunk) => { if (stderr.length < 4000) stderr += chunk })
    child.on('error', (err) => { clean(); fail(err.code === 'ENOENT' ? new HermesError('hermes_missing') : err) })
    child.on('close', (code) => {
      clean()
      line(rest)
      if (!result) return fail(failure(stderr || `saiu com código ${code}`))
      if (result.exit_code || result.error) return fail(failure(String(result.error || result.text || stderr)))
      const text = String(result.text ?? '')
      if (text) onText?.(text)
      ok({ text })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(system ? `${system}\n\n---\n\n${prompt}` : prompt)
  })
}
