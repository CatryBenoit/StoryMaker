import { forwardRef, useEffect, useImperativeHandle, useState } from 'react'
import { EditorContent, ReactRenderer, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Mention from '@tiptap/extension-mention'
import { Placeholder } from '@tiptap/extension-placeholder'
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion'
import type { RichNode } from '@shared/types'
import { api, errorMessage } from '../api'
import { displayName, matchEntities, typeLook, ws } from '../state'
import { ui } from './Dialogs'

// ─────────────────────────────────────────────────────────────
// Mention @ : le nœud ne stocke que l'identifiant de la fiche (et
// éventuellement l'alias choisi). Le texte affiché est lu en direct
// dans l'état global : renommer une fiche met à jour tous les textes.
// ─────────────────────────────────────────────────────────────

type MentionItem =
  | { kind: 'entity'; id: string; name: string; alias: string | null; typeId: string | null }
  | { kind: 'create'; name: string }

const LiveMention = Mention.extend({
  addNodeView() {
    return ({ node: initialNode }) => {
      let node = initialNode
      const dom = document.createElement('span')
      dom.className = 'mention'
      dom.contentEditable = 'false'
      const render = () => {
        const state = ws.get()
        const id = node.attrs.id as string
        const entity = state.entityById.get(id)
        const look = typeLook(state, entity?.typeId ?? null)
        dom.textContent = displayName(entity, node.attrs.label as string | null)
        dom.classList.toggle('broken', !entity)
        dom.style.setProperty('--mention-color', entity ? look.color : '#e5484d')
        dom.title = entity
          ? `${look.name}${node.attrs.label && node.attrs.label !== entity.name ? ` — ${entity.name}` : ''} · clic pour ouvrir`
          : 'Lien cassé : la fiche a été supprimée'
      }
      render()
      const unsubscribe = ws.subscribe(render)
      dom.addEventListener('click', (e) => {
        e.preventDefault()
        if (ws.get().entityById.has(node.attrs.id as string)) ws.openEntity(node.attrs.id as string)
      })
      return {
        dom,
        update: (updated) => {
          if (updated.type !== node.type) return false
          node = updated
          render()
          return true
        },
        destroy: unsubscribe
      }
    }
  }
}).configure({
  renderText: ({ node }) => displayName(ws.get().entityById.get(node.attrs.id as string), node.attrs.label as string | null),
  renderHTML: ({ node }) => [
    'span',
    { 'data-type': 'mention', 'data-id': node.attrs.id, 'data-label': node.attrs.label ?? '' },
    displayName(ws.get().entityById.get(node.attrs.id as string), node.attrs.label as string | null)
  ],
  suggestion: {
    char: '@',
    allowSpaces: true,
    items: ({ query }): MentionItem[] => {
      const matches = matchEntities(ws.get().entities, query, 8)
      const items: MentionItem[] = matches.map((m) => ({
        kind: 'entity',
        id: m.entity.id,
        name: m.entity.name,
        alias: m.alias,
        typeId: m.entity.typeId
      }))
      const q = query.trim()
      const exact = matches.some((m) => (m.alias ?? m.entity.name).toLowerCase() === q.toLowerCase())
      // Au-delà de 4 mots sans résultat, on considère que l'utilisateur écrit du texte normal.
      if (q && !exact && (items.length > 0 || q.split(/\s+/).length <= 4)) items.push({ kind: 'create', name: q })
      return items
    },
    command: ({ editor, range, props }) => {
      const item = props as unknown as MentionItem
      const insert = (id: string, label: string | null) =>
        editor
          .chain()
          .focus()
          .insertContentAt(range, [
            { type: 'mention', attrs: { id, label } },
            { type: 'text', text: ' ' }
          ])
          .run()
      if (item.kind === 'entity') {
        insert(item.id, item.alias)
        return
      }
      // Crée une fiche libre à la volée : on la classera plus tard.
      api.entities
        .create(null, item.name)
        .then((e) => {
          ws.upsertEntity(e)
          insert(e.id, null)
          ui.toast(`Fiche libre « ${e.name} » créée`)
        })
        .catch((err) => ui.toast(errorMessage(err), 'error'))
    },
    render: () => {
      let component: ReactRenderer<MentionListHandle, MentionListProps> | null = null
      const place = (props: SuggestionProps<MentionItem>) => {
        const rect = props.clientRect?.()
        const el = component?.element as HTMLElement | undefined
        if (!rect || !el) return
        const below = rect.bottom + 4
        const fitsBelow = below + 320 < window.innerHeight
        el.style.left = `${Math.min(rect.left, window.innerWidth - 340)}px`
        el.style.top = fitsBelow ? `${below}px` : ''
        el.style.bottom = fitsBelow ? '' : `${window.innerHeight - rect.top + 4}px`
      }
      return {
        onStart: (props: SuggestionProps<MentionItem>) => {
          component = new ReactRenderer(MentionList, { props: { items: props.items, command: props.command }, editor: props.editor })
          const el = component.element as HTMLElement
          el.className = 'mention-popup'
          document.body.appendChild(el)
          place(props)
        },
        onUpdate: (props: SuggestionProps<MentionItem>) => {
          component?.updateProps({ items: props.items, command: props.command })
          place(props)
        },
        onKeyDown: (props: SuggestionKeyDownProps) => {
          if (props.event.key === 'Escape') {
            component?.destroy()
            component?.element.remove()
            component = null
            return true
          }
          return component?.ref?.onKeyDown(props.event) ?? false
        },
        onExit: () => {
          component?.element.remove()
          component?.destroy()
          component = null
        }
      }
    }
  }
})

interface MentionListProps {
  items: MentionItem[]
  command: (item: MentionItem) => void
}

interface MentionListHandle {
  onKeyDown: (e: KeyboardEvent) => boolean
}

const MentionList = forwardRef<MentionListHandle, MentionListProps>(function MentionList({ items, command }, ref) {
  const [index, setIndex] = useState(0)
  useEffect(() => setIndex(0), [items])

  useImperativeHandle(ref, () => ({
    onKeyDown: (e) => {
      if (!items.length) return false
      if (e.key === 'ArrowDown') {
        setIndex((i) => (i + 1) % items.length)
        return true
      }
      if (e.key === 'ArrowUp') {
        setIndex((i) => (i - 1 + items.length) % items.length)
        return true
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        command(items[index])
        return true
      }
      return false
    }
  }))

  if (!items.length) return null
  const state = ws.get()
  return (
    <div className="mention-list">
      {items.map((item, i) => {
        if (item.kind === 'create') {
          return (
            <button key="create" className={`mention-option ${i === index ? 'active' : ''}`} onMouseDown={(e) => (e.preventDefault(), command(item))}>
              <span className="mention-option-icon">＋</span>
              <span>
                Créer la fiche libre <b>« {item.name} »</b>
              </span>
            </button>
          )
        }
        const look = typeLook(state, item.typeId)
        return (
          <button key={item.id + (item.alias ?? '')} className={`mention-option ${i === index ? 'active' : ''}`} onMouseDown={(e) => (e.preventDefault(), command(item))}>
            <span className="mention-option-icon">{look.icon}</span>
            <span className="grow">
              {item.alias ?? item.name}
              {item.alias && <span className="muted small"> — alias de {item.name}</span>}
            </span>
            <span className="muted small">{look.name}</span>
          </button>
        )
      })}
    </div>
  )
})

// ─────────────────────────────────────────────────────────────

function Toolbar({ editor }: { editor: Editor }) {
  const [, force] = useState(0)
  useEffect(() => {
    const update = () => force((x) => x + 1)
    editor.on('transaction', update)
    return () => {
      editor.off('transaction', update)
    }
  }, [editor])
  const btn = (label: string, title: string, active: boolean, run: () => void) => (
    <button type="button" className={`tool ${active ? 'active' : ''}`} title={title} onMouseDown={(e) => (e.preventDefault(), run())}>
      {label}
    </button>
  )
  const c = () => editor.chain().focus()
  return (
    <div className="toolbar">
      {btn('G', 'Gras (Ctrl+B)', editor.isActive('bold'), () => c().toggleBold().run())}
      {btn('I', 'Italique (Ctrl+I)', editor.isActive('italic'), () => c().toggleItalic().run())}
      {btn('S', 'Barré', editor.isActive('strike'), () => c().toggleStrike().run())}
      <span className="tool-sep" />
      {btn('T1', 'Titre', editor.isActive('heading', { level: 2 }), () => c().toggleHeading({ level: 2 }).run())}
      {btn('T2', 'Sous-titre', editor.isActive('heading', { level: 3 }), () => c().toggleHeading({ level: 3 }).run())}
      <span className="tool-sep" />
      {btn('•', 'Liste', editor.isActive('bulletList'), () => c().toggleBulletList().run())}
      {btn('1.', 'Liste numérotée', editor.isActive('orderedList'), () => c().toggleOrderedList().run())}
      {btn('❝', 'Citation', editor.isActive('blockquote'), () => c().toggleBlockquote().run())}
      <span className="tool-sep" />
      {btn('@', 'Lier une fiche', false, () => c().insertContent('@').run())}
    </div>
  )
}

export function RichEditor({
  value,
  onChange,
  placeholder
}: {
  value: RichNode | null
  onChange: (doc: RichNode) => void
  placeholder?: string
}) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, link: { openOnClick: false } }),
      Placeholder.configure({ placeholder: placeholder ?? 'Écris ici… tape @ pour lier une fiche.' }),
      LiveMention
    ],
    content: value ?? undefined,
    onUpdate: ({ editor }) => onChange(editor.getJSON() as RichNode)
  })

  if (!editor) return null
  return (
    <div className="rich-editor">
      <Toolbar editor={editor} />
      <EditorContent editor={editor} className="rich-content" />
    </div>
  )
}
