import type { ReactNode } from 'react'

/** Tooltip body for recharts charts: a title and rows of colour swatch, name and value. */
export function TooltipBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-border/50 bg-background grid min-w-36 gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs shadow-xl">
      <div className="font-medium">{title}</div>
      {children}
    </div>
  )
}

export function TooltipRow({ name, value, color }: { name: string; value: string; color?: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: color ?? 'transparent' }} />
      <span className="text-muted-foreground flex-1">{name}</span>
      <span className="text-foreground font-mono font-medium tabular-nums">{value}</span>
    </div>
  )
}
