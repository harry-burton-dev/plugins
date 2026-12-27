export type Draft = {
  item?: string; digest?: string // the item it is about, as it was shown
  decision?: string; reason?: string; fault?: string; entry?: string; conditions?: string; table?: string; duty?: string
  stands?: string; ruling?: string; rule?: string; warnings?: Record<string, { Category?: string; Sentence?: string }>; ticks?: Record<string, boolean>; terms?: string[]
}
export type Rec = {
  'Record ID': string; Kind: string; Run: string; Stage: string; Target: string; 'Seen digest': string
  Decision: string; Details: Record<string, unknown>; Reason: string; By: string; At: string; Replaces: string
}

export type Open = { work: string; code: string }
export type Last = { ok: boolean; text: string; isBack: boolean; record?: Rec; title: string }

declare module 'claude-code' {
  interface PluginState {
    'derivation-operator': {
      open: Shaped<Open | null>
      tick: number
      place: Shaped<{ file: string; id: string }>
      draft: Shaped<Draft>
      later: Shaped<string[]>
      last: Shaped<Last | null>
      note: string
      name: string
      saving: boolean
    }
  }
}
