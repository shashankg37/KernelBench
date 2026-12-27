import { existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

type RuntimeConfig = {
  apiUrl?: string
  generatorSelector?: string
  sys1Enabled?: boolean
  sys1Route?: string
}

// Harness may host plugins in an already-running daemon whose environment
// predates the launcher. The packaged configuration travels with the plugin.
const configFile = process.env.KERNELBENCH_PLUGIN_CONFIG_FILE
  ? pathToFileURL(process.env.KERNELBENCH_PLUGIN_CONFIG_FILE)
  : new URL('../runtime.json', import.meta.url)
const runtime: RuntimeConfig = existsSync(configFile)
  ? JSON.parse(readFileSync(configFile, 'utf8')) as RuntimeConfig
  : {}
export const apiBase = () => runtime.apiUrl ?? process.env.KERNELBENCH_API_URL ?? 'http://127.0.0.1:8765'
export const generatorRoute = () => runtime.generatorSelector ?? process.env.AGNES_GENERATOR_SELECTOR ?? ''
export const sys1Enabled = () => runtime.sys1Enabled ?? process.env.KERNELBENCH_SYS1_ENABLED === 'true'
export const sys1Route = () => runtime.sys1Route ?? process.env.AGNES_SYS1_ROUTE

export class BackendError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function request<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal,
  })
  const payload: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const detail = payload && typeof payload === 'object' && 'detail' in payload
      ? (typeof payload.detail === 'string' ? payload.detail : JSON.stringify(payload.detail))
      : `Backend returned HTTP ${response.status}`
    throw new BackendError(detail, response.status)
  }
  if (payload === undefined) throw new Error('KernelBench backend returned invalid JSON')
  return payload as T
}

