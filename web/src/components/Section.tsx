import type { ReactNode } from 'react'

export function Section({
  title,
  count,
  right,
  children,
}: {
  title: string
  count?: number | null
  right?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="rounded-lg border bg-card">
      <header className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <h3 className="text-sm font-semibold">
          {title}
          {typeof count === 'number' && <span className="ml-1.5 font-normal text-muted-foreground">({count})</span>}
        </h3>
        {right}
      </header>
      <div className="p-3">{children}</div>
    </section>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-2 text-center text-xs text-muted-foreground">{children}</p>
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{children}</div>
  )
}
