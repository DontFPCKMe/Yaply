import { defineAsyncComponent, shallowRef, watch } from 'vue'
import type { Context } from '../core/context'

export const lakesidePlugin = {
  name: 'lakeside', inject: ['api', 'auth', 'ui', 'console'], provide: ['lakeside'],
  apply(ctx: Context) {
    // Retain in-progress edits when moving between screens, never across accounts.
    const editor = shallowRef(null), pending = shallowRef(null)
    const stop = watch(() => ctx.auth.state.user?.id, () => { editor.value = null; pending.value = null }, { flush: 'sync' })
    ctx.on('dispose', stop)
    ctx.set('lakeside', { editor, pending })
    const component = defineAsyncComponent(() => import('../console/pages/lakeside/LakesidePage.vue'))
    ctx.console.addEntry((cc: any) => cc.page({ path: '/lakeside', name: '湖畔', icon: 'lakeside', order: 171, component }))
  },
}
