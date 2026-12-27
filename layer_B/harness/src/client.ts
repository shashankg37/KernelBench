import { existsSync, readFileSync } from 'node:fs'

const file = new URL('../runtime.json', import.meta.url)
const config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as { apiUrl?: string; model?: string } : {}
export const modelId = () => config.model ?? process.env.LAYER_B_HARNESS_MODEL ?? 'agnes-3.0-pro'
export const apiBase = () => config.apiUrl ?? process.env.LAYER_B_API_URL ?? 'http://127.0.0.1:8766'

export async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(apiBase() + path, {
    method, headers: { 'content-type': 'application/json' }, signal,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!response.ok) throw new Error(`Layer B ${method} ${path} returned HTTP ${response.status}`)
  return await response.json() as T
}

