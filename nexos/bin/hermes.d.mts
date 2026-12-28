export class HermesError extends Error { code: string; constructor(code: string, detail?: string) }
export function hermesProblem(bin: string): Promise<string | null>
export function runHermes(opts: {
  bin: string; system: string; prompt: string; files?: { name: string; mime: string; data: string }[]; cwd?: string; all?: boolean; signal?: AbortSignal
  onText?: (text: string) => void
}): Promise<{ text: string }>
