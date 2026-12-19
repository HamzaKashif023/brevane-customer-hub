import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'

type RepCall = {
  accept: (o?: object) => void
  disconnect: () => void
  on: (ev: string, fn: (...a: unknown[]) => void) => void
}
type RepDevice = {
  register: () => Promise<void>
  destroy: () => void
  updateToken: (t: string) => void
  on: (ev: string, fn: (...a: unknown[]) => void) => void
}

export type RepLine = 'off' | 'ready' | 'talking' | 'error'

/**
 * The hub as a phone: registers this browser with Twilio so that, when a rep presses Answer,
 * the caller is bridged here and both sides can talk (laptop microphone and speakers).
 */
export function useRepPhone() {
  const [line, setLine] = useState<RepLine>('off')
  const [detail, setDetail] = useState<string | null>(null)
  const call = useRef<RepCall | null>(null)

  useEffect(() => {
    let alive = true
    let device: RepDevice | null = null
    ;(async () => {
      try {
        const cfg = await api.phoneConfig()
        if (!cfg.voice_enabled || !alive) return
        const [{ Device }, tok] = await Promise.all([import('@twilio/voice-sdk'), api.phoneRepToken()])
        if (!alive) return
        let ice = tok.ice_servers
        device = new Device(tok.token, { logLevel: 'error' }) as unknown as RepDevice
        device.on('tokenWillExpire', async () => {
          const t = await api.phoneRepToken().catch(() => null)
          if (t && device) {
            ice = t.ice_servers
            device.updateToken(t.token)
          }
        })
        device.on('incoming', (c: unknown) => {
          const rc = c as RepCall
          call.current = rc
          const end = () => {
            call.current = null
            setLine('ready')
          }
          rc.on('disconnect', end)
          rc.on('cancel', end)
          rc.on('error', (e: unknown) => {
            setDetail((e as { message?: string })?.message ?? String(e))
            end()
          })
          rc.on('accept', () => setLine('talking'))
          rc.accept(ice?.length ? { rtcConfiguration: { iceServers: ice } } : undefined)
        })
        device.on('error', (e: unknown) => setDetail((e as { message?: string })?.message ?? String(e)))
        await device.register()
        if (alive) setLine('ready')
      } catch (e) {
        if (alive) {
          setLine('error')
          setDetail(e instanceof Error ? e.message : String(e))
        }
      }
    })()
    return () => {
      alive = false
      call.current?.disconnect()
      device?.destroy()
    }
  }, [])

  return { line, detail, hangUp: () => call.current?.disconnect() }
}
