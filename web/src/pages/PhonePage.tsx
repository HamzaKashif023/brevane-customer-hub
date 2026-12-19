import { useEffect, useRef, useState } from 'react'
import { Loader2Icon, PhoneIcon, PhoneOffIcon } from 'lucide-react'
import { api, type PhoneConfig } from '@/lib/api'
import { cn } from '@/lib/utils'

type Phase = 'idle' | 'connecting' | 'ringing' | 'live' | 'ended' | 'error'
type Mode = 'voice' | 'signal'

type VoiceCall = { disconnect: () => void; on: (ev: string, fn: (...a: unknown[]) => void) => void }
type VoiceDevice = { connect: (o?: object) => Promise<VoiceCall>; destroy: () => void }

function mmss(s: number) {
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Phone screen for the linked mobile (open #/call on the phone).
 * Green button = a real browser call through Twilio to the n8n incoming-call workflow (you hear the greeting);
 * if audio can't start, it rings the hub through the same workflow without audio.
 */
export function PhonePage() {
  const [cfg, setCfg] = useState<PhoneConfig | null>(null)
  const [cfgErr, setCfgErr] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [mode, setMode] = useState<Mode | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [secs, setSecs] = useState(0)
  const device = useRef<VoiceDevice | null>(null)
  const call = useRef<VoiceCall | null>(null)

  useEffect(() => {
    api.phoneConfig().then(setCfg).catch((e) => setCfgErr(e instanceof Error ? e.message : String(e)))
    return () => {
      call.current?.disconnect()
      device.current?.destroy()
    }
  }, [])

  useEffect(() => {
    if (phase !== 'live' && phase !== 'ringing') return
    const t = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [phase])

  async function signal(reason?: string) {
    setMode('signal')
    setPhase('ringing')
    if (reason) setNote(reason)
    try {
      await api.phoneDial()
      setPhase('live')
      setTimeout(() => setPhase((p) => (p === 'live' ? 'ended' : p)), 6000)
    } catch (e) {
      setPhase('error')
      setNote(e instanceof Error ? e.message : String(e))
    }
  }

  async function voice() {
    setMode('voice')
    setPhase('connecting')
    try {
      const [{ Device }, tok] = await Promise.all([import('@twilio/voice-sdk'), api.phoneVoiceToken()])
      const d = new Device(tok.token, { logLevel: 'error' }) as unknown as VoiceDevice
      device.current = d
      const ice = tok.ice_servers?.length ? { rtcConfiguration: { iceServers: tok.ice_servers } } : {}
      const c = await d.connect(ice)
      call.current = c
      setPhase('ringing')
      c.on('accept', () => setPhase('live'))
      c.on('disconnect', () => setPhase('ended'))
      c.on('cancel', () => setPhase('ended'))
      c.on('reject', () => setPhase('ended'))
      c.on('error', (err: unknown) => {
        const msg = (err as { message?: string })?.message ?? String(err)
        setNote(`The audio could not connect on this network (${msg}). Try again, switch between Wi-Fi and mobile data, or use “Ring without audio”.`)
        setPhase('error')
      })
    } catch (e) {
      // No microphone permission, blocked audio, token not configured...: still ring the hub, without audio.
      const msg = e instanceof Error ? e.message : String(e)
      device.current?.destroy()
      device.current = null
      await signal(`Audio could not start (${msg}). The hub was rung without audio.`)
    }
  }

  function start() {
    setSecs(0)
    setNote(null)
    if (cfg?.voice_enabled) void voice()
    else void signal()
  }

  async function hangUp() {
    call.current?.disconnect()
    setPhase('ended')
    try {
      const r = await api.phoneHangup()
      setNote(r.missed ? 'You hung up before anyone answered. The hub logged a missed call and queued a callback.' : null)
    } catch {
      /* the call is over either way */
    }
  }

  const active = phase === 'connecting' || phase === 'ringing' || phase === 'live'
  const status =
    phase === 'connecting'
      ? 'Connecting…'
      : phase === 'ringing'
        ? `Calling… ${mmss(secs)}`
        : phase === 'live'
          ? mode === 'voice'
            ? `In call ${mmss(secs)}`
            : 'Connected. Your file is on the agent’s screen'
          : phase === 'ended'
            ? 'Call ended'
            : phase === 'error'
              ? 'Call failed'
              : cfg?.voice_enabled
                ? 'Tap to call'
                : 'Tap to call (no audio)'

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-between bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 px-6 pt-16 pb-14 text-white select-none">
      <div className="flex flex-col items-center gap-4 text-center">
        <div
          className={cn(
            'flex size-28 items-center justify-center rounded-full bg-emerald-600 text-5xl font-semibold',
            active && 'animate-pulse',
          )}
        >
          B
        </div>
        <div>
          <div className="text-2xl font-semibold">{cfg?.line_name ?? 'Brévane customer service'}</div>
          <div className="mt-1.5 text-sm text-slate-400">Refrigeration &amp; kitchen</div>
          <div className="mt-2 flex items-center justify-center gap-2 text-xs font-medium text-slate-300">
            <span className="rounded-full bg-white/10 px-2.5 py-0.5">Paris</span>
            <span className="rounded-full bg-white/10 px-2.5 py-0.5">Lyon</span>
          </div>
        </div>
        <div className={cn('text-lg', phase === 'error' ? 'text-red-400' : 'text-slate-200')} aria-live="polite">
          {status}
        </div>
        {note ? <p className="max-w-xs text-sm text-amber-300" data-note>{note}</p> : null}
      </div>

      <div className="flex flex-col items-center gap-6">
        {active ? (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => void hangUp()}
              aria-label="Cut call"
              className="flex size-20 items-center justify-center rounded-full bg-red-600 shadow-lg active:scale-95"
            >
              <PhoneOffIcon className="size-9" />
            </button>
            <span className="text-sm text-slate-300">Cut call</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={start}
            disabled={!cfg?.phone_configured}
            aria-label="Call Brévane customer service"
            className="flex size-20 items-center justify-center rounded-full bg-emerald-500 shadow-lg shadow-emerald-500/30 active:scale-95 disabled:opacity-40"
          >
            {cfg ? <PhoneIcon className="size-9" /> : <Loader2Icon className="size-8 animate-spin" />}
          </button>
        )}
        <div className="text-center text-xs text-slate-500">
          {cfgErr
            ? `Server unreachable (${cfgErr})`
            : cfg && !cfg.phone_configured
              ? 'No linked mobile is set on the server.'
              : cfg?.caller_display
                ? `Calling from ${cfg.caller_display}`
                : null}
          {cfg?.voice_enabled && !active ? (
            <button type="button" onClick={() => { setSecs(0); setNote(null); void signal() }} className="mt-3 block w-full text-slate-400 underline">
              Ring without audio
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
