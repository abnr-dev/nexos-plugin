export class CodexError extends Error { code: string; constructor(code: string, detail?: string) }
export function codexBin(env?: Record<string, string | undefined>, platform?: string): string
export function codexArgs(model?: string | null, mode?: 'read' | 'check' | 'write', folders?: string[]): string[]
export function codexChatArgs(model?: string | null): string[]
export const CHAT_NOTE: string
export function codexEnv(env: Record<string, string | undefined>): Record<string, string | undefined>
export function codexProblem(bin: string): Promise<string | null>
export function runCodex(opts: {
  bin: string; args: string[]; prompt: string; cwd?: string; env?: Record<string, string | undefined>; signal?: AbortSignal
  onText?: (text: string) => void; onTool?: (name: string, input: Record<string, unknown>) => void; onSession?: (session: string) => void
}): Promise<{ text: string; session: string; costUsd: number }>
