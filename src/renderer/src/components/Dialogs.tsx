import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'

// Boîtes de dialogue et notifications, appelables depuis n'importe où :
//   await ui.confirm('Supprimer ?')   await ui.prompt('Nom')   ui.toast('Fait')

interface Choice {
  label: string
  value: string
  danger?: boolean
  primary?: boolean
}

interface DialogRequest {
  id: number
  title: string
  message?: ReactNode
  input?: { value: string; placeholder?: string }
  choices: Choice[]
  resolve: (r: { choice: string | null; value: string }) => void
}

interface Toast {
  id: number
  text: string
  kind: 'info' | 'error'
}

let seq = 0
let dialogs: DialogRequest[] = []
let toasts: Toast[] = []
const listeners = new Set<() => void>()
const emit = (): void => listeners.forEach((l) => l())
let snapshot = { dialogs, toasts }

function open(req: Omit<DialogRequest, 'id' | 'resolve'>): Promise<{ choice: string | null; value: string }> {
  return new Promise((resolve) => {
    dialogs = [...dialogs, { ...req, id: ++seq, resolve }]
    snapshot = { dialogs, toasts }
    emit()
  })
}

function close(id: number, choice: string | null, value: string): void {
  const d = dialogs.find((x) => x.id === id)
  dialogs = dialogs.filter((x) => x.id !== id)
  snapshot = { dialogs, toasts }
  emit()
  d?.resolve({ choice, value })
}

export const ui = {
  async confirm(title: string, message?: ReactNode, okLabel = 'Confirmer', danger = false): Promise<boolean> {
    const r = await open({
      title,
      message,
      choices: [
        { label: 'Annuler', value: 'cancel' },
        { label: okLabel, value: 'ok', danger, primary: !danger }
      ]
    })
    return r.choice === 'ok'
  },
  async prompt(title: string, initial = '', placeholder = ''): Promise<string | null> {
    const r = await open({
      title,
      input: { value: initial, placeholder },
      choices: [
        { label: 'Annuler', value: 'cancel' },
        { label: 'Valider', value: 'ok', primary: true }
      ]
    })
    return r.choice === 'ok' && r.value.trim() ? r.value.trim() : null
  },
  async choose(title: string, message: ReactNode, choices: Choice[]): Promise<string | null> {
    return (await open({ title, message, choices })).choice
  },
  toast(text: string, kind: 'info' | 'error' = 'info'): void {
    const t = { id: ++seq, text, kind }
    toasts = [...toasts, t]
    snapshot = { dialogs, toasts }
    emit()
    setTimeout(() => {
      toasts = toasts.filter((x) => x.id !== t.id)
      snapshot = { dialogs, toasts }
      emit()
    }, kind === 'error' ? 6000 : 3000)
  }
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function DialogBox({ d }: { d: DialogRequest }) {
  const [value, setValue] = useState(d.input?.value ?? '')
  const inputRef = useRef<HTMLInputElement>(null)
  const primary = d.choices.find((c) => c.primary || c.danger)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close(d.id, null, value)}>
      <div
        className="modal dialog"
        role="dialog"
        onKeyDown={(e) => {
          if (e.key === 'Escape') close(d.id, null, value)
          if (e.key === 'Enter' && primary && (d.input || e.target === e.currentTarget)) close(d.id, primary.value, value)
        }}
        tabIndex={-1}
        ref={(el) => {
          if (el && !d.input) el.focus()
        }}
      >
        <h3>{d.title}</h3>
        {d.message && <div className="dialog-message">{d.message}</div>}
        {d.input && (
          <input
            ref={inputRef}
            className="input"
            value={value}
            placeholder={d.input.placeholder}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
        <div className="dialog-actions">
          {d.choices.map((c) => (
            <button
              key={c.value}
              className={`btn ${c.danger ? 'danger' : c.primary ? 'primary' : ''}`}
              onClick={() => close(d.id, c.value, value)}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export function DialogHost() {
  const s = useSyncExternalStore(subscribe, () => snapshot)
  return (
    <>
      {s.dialogs.map((d) => (
        <DialogBox key={d.id} d={d} />
      ))}
      <div className="toasts">
        {s.toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>
    </>
  )
}
