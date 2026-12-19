// All backend calls live here. The UI never calls fetch directly.
// Vite proxies /api -> http://127.0.0.1:8000 (see vite.config.ts).

export type Health = { status: string; anthropic_key: boolean; openai_key: boolean }
export type Provider = 'anthropic' | 'openai'
export type ChatResult = { text: string; provider: string; mock: boolean; error: string | null }

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  return res.json() as Promise<T>
}

export const api = {
  health: () => req<Health>('/health'),
  chat: (prompt: string, provider: Provider = 'openai') =>
    req<ChatResult>('/ai/chat', { method: 'POST', body: JSON.stringify({ prompt, provider }) }),
}
