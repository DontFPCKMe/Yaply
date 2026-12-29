export interface ConversationTarget {
  id: string
  type: number
  name: string
  avatar?: string
  remark?: string
}

export const conversationTargetKey = (target: ConversationTarget) => target.type + ':' + target.id

export function conversationTargets(conversations: ConversationTarget[] = [], friends: ConversationTarget[] = []) {
  const targets = new Map(conversations.map(target => [conversationTargetKey(target), target]))
  for (const friend of friends) {
    const target = { ...friend, type: 1 }
    const key = conversationTargetKey(target)
    const existing = targets.get(key)
    targets.set(key, existing ? { ...existing, remark: friend.remark || existing.remark } : target)
  }
  return [...targets.values()]
}
