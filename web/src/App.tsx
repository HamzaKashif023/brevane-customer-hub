import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { SAMPLE_ITEMS, SAMPLE_PROMPT } from '@/data/sample'
import { api, type ChatResult, type Health, type Provider } from '@/lib/api'

export default function App() {
  const [health, setHealth] = useState<Health | null>(null)
  const [healthErr, setHealthErr] = useState<string | null>(null)
  const [prompt, setPrompt] = useState(SAMPLE_PROMPT)
  const [result, setResult] = useState<ChatResult | null>(null)
  const [provider, setProvider] = useState<Provider>('openai')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.health().then(setHealth).catch((e) => setHealthErr(String(e)))
  }, [])

  async function run() {
    setLoading(true)
    setError(null)
    try {
      setResult(await api.chat(prompt, provider))
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Hackathon starter</h1>
        {health ? (
          <Badge variant="secondary">API ok</Badge>
        ) : (
          <Badge variant="destructive">{healthErr ? 'API offline' : 'checking API...'}</Badge>
        )}
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Demo path: ask the AI</CardTitle>
          <CardDescription>
            Calls FastAPI at /api/ai/chat. Without an API key it returns a labelled mock reply.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} />
          <div className="flex gap-2">
            {(['anthropic', 'openai'] as const).map((p) => (
              <Button key={p} size="sm" variant={provider === p ? 'default' : 'outline'} onClick={() => setProvider(p)}>
                {p === 'anthropic' ? 'Claude' : 'OpenAI'}
              </Button>
            ))}
          </div>
          <Button onClick={run} disabled={loading || !prompt.trim()}>
            {loading ? 'Thinking...' : 'Run'}
          </Button>
          {error && <p className="text-sm text-red-600">{error}</p>}
          {result && (
            <div className="space-y-2 rounded-md border p-3">
              <div className="flex gap-2">
                <Badge variant="outline">{result.provider}</Badge>
                {result.mock && <Badge variant="destructive">Mock response</Badge>}
              </div>
              {result.error && <p className="text-xs text-muted-foreground">Fallback reason: {result.error}</p>}
              <p className="whitespace-pre-wrap text-sm">{result.text}</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Items <Badge variant="outline">Sample data</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-1 text-sm">
            {SAMPLE_ITEMS.map((i) => (
              <li key={i.id} className="flex justify-between">
                <span>{i.title}</span>
                <span className="text-muted-foreground">{i.status}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </main>
  )
}
