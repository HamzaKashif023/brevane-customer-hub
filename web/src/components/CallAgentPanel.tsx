import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { BotIcon, CheckIcon, Loader2Icon, MicIcon, PhoneCallIcon, SquareIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, type CallAnalysis, type SampleCall } from '@/lib/api'
import { cn } from '@/lib/utils'

type Mode = 'sample' | 'record' | 'typed'

const STATUS_UI: Record<CallAnalysis['status'], { label: string; cls: string }> = {
  applied: { label: 'Board updated automatically', cls: 'bg-emerald-50 text-emerald-700' },
  needs_review: { label: 'Waiting for a rep to approve', cls: 'bg-amber-50 text-amber-800' },
  no_change: { label: 'No change needed', cls: 'bg-slate-100 text-slate-700' },
  rejected_by_rules: { label: 'Blocked by board rules', cls: 'bg-red-50 text-red-700' },
  dismissed: { label: 'Dismissed by rep', cls: 'bg-slate-100 text-slate-700' },
  error: { label: 'Agent did not run', cls: 'bg-red-50 text-red-700' },
}

/** Call -> transcript -> AI decision -> board change -> automatic email. */
export function CallAgentPanel({ jobId, onChanged }: { jobId: string; onChanged: () => void }) {
  const [mode, setMode] = useState<Mode>('sample')
  const [samples, setSamples] = useState<SampleCall[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [history, setHistory] = useState<CallAnalysis[]>([])
  const [recording, setRecording] = useState(false)
  const recRef = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])

  useEffect(() => {
    api.sampleCalls(jobId).then((r) => setSamples(r.samples ?? [])).catch(() => setSamples([]))
    api.agentCalls(jobId).then((r) => setHistory([...(r.calls ?? [])].reverse())).catch(() => {})
  }, [jobId])

  async function analyze(transcript: string, source: 'sample' | 'recording' | 'typed', tag: string) {
    setBusy(tag)
    try {
      const r = await api.analyzeCall(jobId, transcript, source)
      setHistory((h) => [r.call, ...h])
      if (r.call.status === 'applied') toast.success('The AI agent updated the board. The customer email is going out automatically.')
      else toast(STATUS_UI[r.call.status].label)
      onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  async function startRec() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      chunks.current = []
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data)
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        setBusy('transcribe')
        try {
          const r = await api.transcribe(new Blob(chunks.current, { type: rec.mimeType || 'audio/webm' }))
          setText(r.text)
          toast.success(`Transcribed with ${r.model}. Check it, then let the agent read it.`)
        } catch (e) {
          toast.error(e instanceof Error ? e.message : String(e))
        } finally {
          setBusy(null)
        }
      }
      rec.start()
      recRef.current = rec
      setRecording(true)
    } catch (e) {
      toast.error('Microphone not available', { description: e instanceof Error ? e.message : String(e) })
    }
  }

  function stopRec() {
    recRef.current?.stop()
    setRecording(false)
  }

  async function review(c: CallAnalysis, ok: boolean) {
    setBusy(`review-${c.id}`)
    try {
      const r = ok ? await api.approveCall(c.id) : await api.dismissCall(c.id)
      setHistory((h) => h.map((x) => (x.id === c.id ? r.call : x)))
      onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex items-start gap-3">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
          <BotIcon className="size-4" />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900">AI call agent</h3>
          <p className="text-xs text-slate-500">
            Reads the call transcript, decides if the job changed, and updates the board itself. In production the call and
            transcript come from Aircall.
          </p>
        </div>
      </div>

      <div className="mt-3 inline-flex gap-0.5 rounded-lg bg-slate-100 p-0.5 text-xs">
        {(
          [
            ['sample', 'Sample calls'],
            ['record', 'Record a call (mic)'],
            ['typed', 'Paste a transcript'],
          ] as [Mode, string][]
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={cn(
              'h-7 rounded-md px-2.5 font-medium transition-colors',
              mode === m ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === 'sample' && (
        <div className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
          {samples.map((s) => (
            <details key={s.key} className="text-xs">
              <summary className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-slate-50">
                <PhoneCallIcon className="size-3.5 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-slate-900">{s.title}</div>
                  <div className="flex flex-wrap gap-x-1.5 text-xs">
                    <span className="text-slate-500">Expected</span>
                    <span className="text-slate-700">{s.expect}</span>
                  </div>
                </div>
                <Button
                  size="sm"
                  className="h-7 shrink-0"
                  disabled={busy !== null}
                  onClick={(e) => {
                    e.preventDefault()
                    analyze(s.transcript, 'sample', s.key)
                  }}
                >
                  {busy === s.key ? <Loader2Icon className="animate-spin" /> : <BotIcon />}
                  Let the agent read it
                </Button>
              </summary>
              <pre className="whitespace-pre-wrap border-t border-slate-100 bg-slate-50/60 px-3 py-2.5 font-sans leading-relaxed text-slate-700">
                {s.transcript}
              </pre>
            </details>
          ))}
        </div>
      )}

      {mode === 'record' && (
        <div className="mt-3 space-y-2 text-xs">
          <p className="text-slate-500">
            Play both sides of the call into the microphone, for example “Can you come Thursday the 3rd between 10 and noon?”
            “Yes, that works.” The audio is transcribed by OpenAI, then the agent reads the text.
          </p>
          {recording ? (
            <Button size="sm" variant="destructive" onClick={stopRec}>
              <SquareIcon /> Stop and transcribe
            </Button>
          ) : (
            <Button size="sm" onClick={startRec} disabled={busy !== null}>
              {busy === 'transcribe' ? <Loader2Icon className="animate-spin" /> : <MicIcon />}
              {busy === 'transcribe' ? 'Transcribing…' : 'Start recording'}
            </Button>
          )}
        </div>
      )}

      {(mode === 'typed' || (mode === 'record' && text)) && (
        <div className="mt-3 space-y-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            placeholder="Paste the call here, one speaker per line"
            className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-sm text-slate-700 placeholder:text-slate-400 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
          <Button
            size="sm"
            disabled={busy !== null || !text.trim()}
            onClick={() => analyze(text, mode === 'record' ? 'recording' : 'typed', 'typed')}
          >
            {busy === 'typed' ? <Loader2Icon className="animate-spin" /> : <BotIcon />}
            Let the agent read it
          </Button>
        </div>
      )}

      {history.length > 0 && (
        <ol className="mt-4 space-y-2">
          {history.map((c) => (
            <AnalysisCard key={c.id} c={c} busy={busy === `review-${c.id}`} onReview={(ok) => review(c, ok)} />
          ))}
        </ol>
      )}
    </div>
  )
}

function AnalysisCard({ c, busy, onReview }: { c: CallAnalysis; busy: boolean; onReview: (ok: boolean) => void }) {
  const d = c.decision
  const ui = STATUS_UI[c.status]
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', ui.cls)}>{ui.label}</span>
        <span className="text-slate-500">Call #{c.id}</span>
        <span className="tabular-nums text-slate-500">{c.at.slice(11, 16)}</span>
        <span className="text-slate-500">{c.source === 'sample' ? 'Sample call' : c.source}</span>
        <span className="font-mono text-slate-400">{c.model}</span>
      </div>
      {d && (
        <div className="mt-2 space-y-2">
          <p className="text-sm font-medium text-slate-900">{d.summary}</p>
          <dl className="flex flex-wrap gap-x-6 gap-y-1.5">
            <div>
              <dt className="text-xs font-medium text-slate-500">Intent</dt>
              <dd className="text-slate-900">{d.intent.replace(/_/g, ' ')}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Action</dt>
              <dd className="flex flex-wrap gap-x-1.5 text-slate-900">
                <span className="font-semibold">{d.action === 'none' ? 'none' : d.action.replace(/_/g, ' ')}</span>
                {d.date && <span>{d.date}</span>}
                {d.slot && <span>{d.slot}</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Confidence</dt>
              <dd className="text-slate-900">{Math.round(d.confidence * 100)}%</dd>
            </div>
          </dl>
          <div>
            <div className="text-xs font-medium text-slate-500">Why</div>
            <p className="text-slate-700">{d.reasoning}</p>
          </div>
          {d.evidence_quote && (
            <p className="border-l-2 border-slate-200 pl-2.5 italic text-slate-600">“{d.evidence_quote}”</p>
          )}
          {d.follow_up_for_rep && (
            <div className="rounded-lg bg-amber-50 px-2.5 py-2 text-amber-800">
              <div className="font-medium">For a rep</div>
              <p>{d.follow_up_for_rep}</p>
            </div>
          )}
          {c.validation && (
            <div>
              <div className="text-xs font-medium text-slate-500">Board rules check</div>
              <p className="text-slate-700">{c.validation.detail}</p>
            </div>
          )}
        </div>
      )}
      {c.detail && <p className="mt-2 rounded-lg bg-red-50 px-2.5 py-2 text-red-700">{c.detail}</p>}
      {c.status === 'applied' && c.event_id && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-2 text-emerald-800">
          <CheckIcon className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Board change #{c.event_id} made by {c.applied_by === 'rep_approved' ? 'a rep after approval' : 'the agent'}. The
            customer email follows automatically and shows in the timeline.
          </span>
        </p>
      )}
      {c.status === 'needs_review' && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" className="h-7" disabled={busy} onClick={() => onReview(true)}>
            <CheckIcon /> Approve change
          </Button>
          <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => onReview(false)}>
            <XIcon /> Dismiss
          </Button>
        </div>
      )}
    </li>
  )
}
