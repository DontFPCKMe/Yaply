import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatPlugin } from '../src/plugins/chat.ts'

class LocalStorage {
  data = new Map()
  getItem(key) { return this.data.get(key) ?? null }
  setItem(key, value) { this.data.set(key, String(value)) }
  removeItem(key) { this.data.delete(key) }
}
globalThis.localStorage = new LocalStorage()
globalThis.window = Object.assign(new EventTarget(), { innerHeight: 800 })
globalThis.document = Object.assign(new EventTarget(), { hidden: false, visibilityState: 'visible', hasFocus: () => true, documentElement: { dataset: {} } })
const turn = () => new Promise(resolve => setImmediate(resolve))
const room = id => ({ id, type: 2, name: id })
const msg = (id, text, ts = Date.now()) => ({ id, ts, senderId: 'other', sender: 'Other', type: 1, content: { text } })
const session = (channel, id, content = {}, kind = 1) => ({ id, channel, user: { id: 'other', name: 'Other' }, timestamp: Date.now(), raw: { type: kind, content }, elements: [] })
function harness({ messages = async () => [], recallLoad = async () => ({}) } = {}) {
  const listeners = new Map(), cleanups = []
  const ctx = {
    api: { messages, messagesBefore: async () => [], messagesAround: async () => [], conversations: async () => [], dismiss: async () => {}, recall: async () => {} },
    auth: { state: { status: 'guest', user: { id: 'me', name: 'Me' } } },
    storage: { load: async key => key === 'recall' ? recallLoad() : ({}), save: async () => {} },
    console: { state: { currentPage: '/' }, goto() {} },
    ui: { toast() {}, dismissMessages() {} }, logger: { info() {}, error() {} },
    on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn) },
    emit(name, ...args) { for (const fn of listeners.get(name) || []) fn(...args) },
    set(key, value) { ctx[key] = value },
    effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup); return cleanup },
    inject() {},
  }
  chatPlugin.apply(ctx)
  return { ctx, chat: ctx.chat, dispose() { for (const fn of cleanups.reverse()) fn(); listeners.clear() } }
}

test('recall scrubs content and stale polling cannot revive it', async () => {
  const c = room('a'), h = harness({messages:async()=>[msg('old','original')]})
  try {
    await h.chat.open(c)
    h.ctx.emit('message-recalled', { ...session(c, 'old'), recalled:true })
    await h.chat.loadMessages(true)
    const m = h.chat.state.messages.find(x=>x.id==='old')
    assert.equal(m.recalled,true)
    assert.deepEqual(m.content,{})
    assert.deepEqual(m.elements,[])
  } finally { h.dispose() }
})
test('a batch keeps successful recalls scoped to the original conversation', async () => {
  globalThis.localStorage = new LocalStorage()
  let finish
  const pending = new Promise(resolve => { finish = resolve })
  const h = harness({ messages: async () => [msg('same-id', 'original'), msg('other-id', 'another')] })
  const calls = []
  h.ctx.api.recall = async (channel, type, id) => {
    calls.push([channel, type, id])
    if (id === 'same-id') await pending
  }
  try {
    await h.chat.open(room('original'))
    h.chat.selectAll()
    const batch = h.chat.recall(['same-id', 'other-id'])
    await h.chat.open(room('next'))
    h.chat.startSelecting('same-id')
    finish()
    await batch
    assert.deepEqual(calls, [['original', 2, 'same-id'], ['original', 2, 'other-id']])
    assert.equal(h.chat.state.messages.find(message => message.id === 'same-id').recalled, undefined)
    assert.deepEqual(h.chat.state.selected, ['same-id'])
    await h.chat.open(room('original'))
    assert.equal(h.chat.state.messages.find(message => message.id === 'same-id').recalled, true)
  } finally { h.dispose() }
})
