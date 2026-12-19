import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { BotIcon, CheckIcon, Loader2Icon, MicIcon, PhoneCallIcon, SquareIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, type CallAnalysis, type SampleCall } from '@/lib/api'
import { cn } from '@/lib/utils'

type Mode = 'sample' | 'record' | 'typed'

const STATUS_UI: Record<CallAnalysis['status'], { label: string; cls: string }> = {
  applied: { label: 'Board updated automatically', cls: 'bg-emerald-600 text-white' },
  needs_review: { label: 'Waiting for a rep to approve', cls: 'bg-amber-500 text-white' },
  no_change: { label: 'No change needed', cls: 'bg-slate-200 text-slate-700' },
  rejected_by_rules: { label: 'Blocked by board rules', cls: 'bg-red-600 text-white' },
  dismissed: { label: 'Dismissed by rep', cls: 'bg-slate-200 text-slate-700' },
  error: { label: 'Agent did not run', cls: 'bg-red-600 text-white' },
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
      toast.error(`Microphone not available: ${e instanceof Error ? e.message : String(e)}`)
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
    <div className="rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <BotIcon className="size-4 text-indigo-600" /> AI call agent
        </h3>
        <span className="text-[11px] text-muted-foreground">
          Reads the call transcript, decides if the job changed, and updates the board itself. In production the call and
          transcript come from Aircall.
        </span>
      </div>

      <div className="mt-2 flex gap-1 text-xs">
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
            className={cn('h-7 rounded-md px-2', mode === m ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-muted')}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === 'sample' && (
        <div className="mt-2 space-y-2">
          <p className="text-[11px] text-amber-700">
            Synthetic transcripts built from this job's real data: the case data has no call recordings.
          </p>
          {samples.map((s) => (
            <details key={s.key} className="rounded-md border bg-slate-50/70 text-xs">
              <summary className="flex cursor-pointer items-center gap-2 px-2 py-1.5">
                <PhoneCallIcon className="size-3.5 text-muted-foreground" />
                <span className="font-medium">{s.title}</span>
                <span className="text-muted-foreground">· expected: {s.expect}</span>
                <Button
                  size="sm"
                  className="ml-auto h-6"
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
              <pre className="whitespace-pre-wrap border-t px-3 py-2 font-sans leading-relaxed">{s.transcript}</pre>
            </details>
          ))}
        </div>
      )}

      {mode === 'record' && (
        <div className="mt-2 space-y-2 text-xs">
          <p className="text-muted-foreground">
            Play both sides of the call into the microphone (for example: “Can you come Thursday the 3rd between 10 and noon?”
            “Yes, that works.”). The audio is transcribed by OpenAI, then the agent reads the text.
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
        <div className="mt-2 space-y-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            placeholder={'Rep: …\nCustomer: …'}
            className="w-full rounded-md border bg-white p-2 text-xs"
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
        <ol className="mt-3 space-y-2">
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
    <li className="rounded-md border p-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('rounded px-1.5 text-[11px] font-medium', ui.cls)}>{ui.label}</span>
        <span className="text-muted-foreground">
          Call #{c.id} · {c.at.slice(11, 16)} · {c.source === 'sample' ? 'synthetic transcript' : c.source} · {c.model}
        </span>
      </div>
      {d && (
        <div className="mt-1.5 space-y-1">
          <p className="font-medium">{d.summary}</p>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-slate-700">
            <span>Intent: {d.intent.replace(/_/g, ' ')}</span>
            <span>
              Action: <b>{d.action === 'none' ? 'none' : d.action.replace(/_/g, ' ')}</b>
              {d.date && ` → ${d.date}`}
              {d.slot && `, ${d.slot}`}
            </span>
            <span>Confidence: {Math.round(d.confidence * 100)}%</span>
          </div>
          <p className="text-slate-600">
            <span className="text-muted-foreground">Why: </span>
            {d.reasoning}
          </p>
          {d.evidence_quote && <p className="border-l-2 pl-2 italic text-slate-600">“{d.evidence_quote}”</p>}
          {d.follow_up_for_rep && (
            <p className="text-amber-800">
              <span className="font-medium">For a rep: </span>
              {d.follow_up_for_rep}
            </p>
          )}
          {c.validation && (
            <p className="text-muted-foreground">Board rules check: {c.validation.detail}</p>
          )}
        </div>
      )}
      {c.detail && <p className="mt-1 text-red-700">{c.detail}</p>}
      {c.status === 'applied' && c.event_id && (
        <p className="mt-1 text-emerald-800">
          <CheckIcon className="mr-1 inline size-3.5" />
          Board change #{c.event_id} made by {c.applied_by === 'rep_approved' ? 'a rep (approved)' : 'the agent'}. The
          customer email follows automatically (see the timeline).
        </p>
      )}
      {c.status === 'needs_review' && (
        <div className="mt-2 flex gap-2">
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
