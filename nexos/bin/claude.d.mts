export class ClaudeError extends Error { code: string; constructor(code: string, detail?: string) }
export function chatArgs(system: string, model?: string | null): string[]
export function workArgs(model?: string | null, readOnly?: boolean, folders?: string[], checks?: string[], qa?: boolean, all?: boolean): string[]
export function browseArgs(model: string | null | undefined, opts: { rules: { act: boolean; sites: string[]; never: string[] }; system: string; resume?: string | null }): string[]
export function claudeEnv(env: Record<string, string | undefined>, configDir?: string): Record<string, string | undefined>
export function claudeProblem(bin: string, configDir?: string): Promise<string | null>
export function runClaude(opts: {
  bin: string; args: string[]; prompt: string; files?: { name: string; mime: string; data: string }[]; cwd?: string; configDir?: string; signal?: AbortSignal
  onText?: (text: string) => void; onTool?: (name: string, input: Record<string, unknown>) => void; onImage?: (data: string, mime: string) => void
}): Promise<{ text: string; session: string; costUsd: number }>
