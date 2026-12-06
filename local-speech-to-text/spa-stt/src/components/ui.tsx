import type { ButtonHTMLAttributes, ReactNode } from 'react'

const BUTTON_VARIANTS = {
  primary: 'bg-accent text-accent-ink hover:opacity-90',
  record: 'bg-rec text-rec-ink hover:opacity-90',
  secondary: 'border border-line bg-surface text-ink hover:bg-sunken',
  quiet: 'text-danger hover:bg-danger-surface',
}

export function Button({
  variant = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON_VARIANTS }) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON_VARIANTS[variant]} ${className}`}
      {...props}
    />
  )
}

const NOTICE_TONES = {
  danger: 'bg-danger-surface text-danger',
  warning: 'bg-warn-surface text-warn',
  success: 'bg-ok-surface text-ink',
}

export function Notice({
  tone,
  title,
  children,
  action,
}: {
  tone: keyof typeof NOTICE_TONES
  title: string
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 ${NOTICE_TONES[tone]}`}
    >
      <div className="min-w-0 flex-1 basis-60">
        <p className="font-semibold">{title}</p>
        {children && <div className="mt-1 text-sm wrap-anywhere">{children}</div>}
      </div>
      {action}
    </div>
  )
}

export function Loading({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-3 py-8 text-muted">
      <span
        aria-hidden="true"
        className="size-4 rounded-full border-2 border-line border-t-accent motion-safe:animate-spin"
      />
      {children}
    </p>
  )
}

export function Facts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {items.map(({ label, value }) => (
        <div key={label} className="min-w-0">
          <dt className="text-muted">{label}</dt>
          <dd className="font-medium wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
