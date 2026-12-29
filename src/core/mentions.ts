import { reactive } from 'vue'

export interface MentionHint {
  seq: number
  sender: string
  senderId: string
}

interface MentionMessage {
  id: string
  seq?: number
  ts?: number
  senderId?: string
  right?: boolean
  recalled?: boolean
  recallTs?: number
  content?: { mentioned_id?: string[] }
}

interface MentionInbox {
  messages: Map<string, MentionMessage>
  hints: Map<number, MentionHint>
  seen: Set<string | number>
  probed: Set<number>
  serverMarked: boolean
  scanning: boolean
  unread: number
  scanned: number
  cursor: string
  oldestSeq: number
}

function retainBounded<K, V>(map: Map<K, V>, key: K, value: V, limit: number) {
  map.set(key, value)
  if (map.size > limit) map.delete(map.keys().next().value!)
}

export function createMentionInbox() {
  const inboxes = reactive(new Map<string, MentionInbox>())
  function get(key: string) {
    if (!inboxes.has(key)) retainBounded(inboxes, key, {
      messages: new Map(), hints: new Map(), seen: new Set(), probed: new Set(),
      serverMarked: false, scanning: false, unread: 0, scanned: 0, cursor: '', oldestSeq: 0,
    }, 80)
    return inboxes.get(key)!
  }

  function capture(key: string, marked: boolean, unread: number, hints: MentionHint[] = []) {
    if (!marked && !inboxes.has(key)) return
    const inbox = get(key)
    if (marked) {
      let newHint = false
      for (const hint of hints) {
        if (inbox.seen.has(hint.seq) || inbox.hints.has(hint.seq)
          || [...inbox.messages.values()].some(m => m.seq === hint.seq)) continue
        retainBounded(inbox.hints, hint.seq, hint, 120)
        newHint = true
      }
      if ((!inbox.serverMarked && (!hints.length || hints.some(hint => !inbox.seen.has(hint.seq)))) || newHint) {
        inbox.scanning = true
        inbox.cursor = ''
        inbox.probed.clear()
        inbox.oldestSeq = inbox.scanned = 0
        inbox.unread = unread > 0 ? unread : (hints.length ? 0 : 30)
      } else if (inbox.scanning && !inbox.cursor) {
        inbox.unread = Math.max(inbox.unread, unread)
      }
    }
    inbox.serverMarked = marked
  }

  function remember(key: string, message: MentionMessage, accountId: string, verified = false) {
    if (!message.id || !accountId || message.right || message.senderId === accountId) return
    const mention = message.content?.mentioned_id?.some(id => String(id) === accountId)
    if (!message.recalled && !message.recallTs && !verified && !mention) return
    if ((message.recalled || message.recallTs) && !inboxes.has(key)) return
    const inbox = get(key)
    if (inbox.seen.has(message.id) || (message.seq && inbox.seen.has(message.seq))) return
    if (message.seq) inbox.hints.delete(message.seq)
    if (message.recalled || message.recallTs) {
      dismiss(inbox, message)
    } else {
      retainBounded(inbox.messages, message.id, message, 120)
    }
  }

  function dismiss(inbox: MentionInbox, message: MentionMessage) {
    inbox.messages.delete(message.id)
    inbox.seen.add(message.id)
    if (message.seq) {
      inbox.seen.add(message.seq)
      inbox.hints.delete(message.seq)
    }
    while (inbox.seen.size > 400) inbox.seen.delete(inbox.seen.values().next().value!)
  }

  return { capture, remember, dismiss, peek: (key: string) => inboxes.get(key), clear: () => inboxes.clear() }
}
