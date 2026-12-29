<script setup lang="ts">
import { computed, inject } from 'vue'
import { shareBitrates, shareFrameRates, shareResolutions, type ScreenShareProfile } from '../core/screen-share'

const ctx = inject<any>('ctx')
const calls = ctx.calls
const profile = computed<ScreenShareProfile>(() => calls.state.screenProfile)
function audioChange(event: Event) { const el = event.target as HTMLInputElement; void calls.setScreenProfile({ ...profile.value, audio: el.checked }, el.ownerDocument.defaultView?.navigator.mediaDevices) }
const outgoing=computed(()=>{
  const sample=calls.state.shareStats
  if(!sample || !calls.state.sharing)return ''
  return [
    sample.videoHeight ? sample.videoHeight+'p' : '',
    Number.isFinite(sample.videoFps) ? Math.round(sample.videoFps)+' FPS' : '',
    Number.isFinite(sample.videoBps) ? Math.round(sample.videoBps/1000)+' kbps' : '',
    Number.isFinite(sample.rtt) ? '往返 '+Math.round(sample.rtt*1000)+' ms' : '',
  ].filter(Boolean).join(' · ')
})
const actual = computed<MediaTrackSettings | null>(() => calls.state.screenActual)
async function change(key: "height" | "fps" | "mbps", event: Event) {
  const select = event.currentTarget as HTMLSelectElement
  await calls.setScreenProfile({ ...profile.value, [key]: Number(select.value) })
  select.value = String(profile.value[key])
}
</script>

<template>
  <fieldset class="share-settings" :disabled="calls.state.videoPending">
    <legend>屏幕共享</legend>
    <div class="share-fields">
      <label>分辨率<select :value="profile.height" @change="change('height', $event)">
        <option v-for="height in shareResolutions" :key="height" :value="height">{{ height ? height + 'p' : '原始分辨率' }}</option>
      </select></label>
      <label>帧率<select :value="profile.fps" @change="change('fps', $event)">
        <option v-for="fps in shareFrameRates" :key="fps" :value="fps">{{ fps ? fps + ' FPS' : '跟随来源' }}</option>
      </select></label>
      <label>码率上限<select :value="profile.mbps" @change="change('mbps', $event)">
        <option v-for="mbps in shareBitrates" :key="mbps" :value="mbps">{{ mbps ? mbps + ' Mbps' : '自动' }}</option>
      </select></label>
    </div>
    <label class="share-audio"><input type="checkbox" :checked="profile.audio"
      @change="audioChange" /> 共享电脑音频</label>
    <p v-if="profile.audio">共享时在系统选择器里勾选共享音频。已在共享时会立即应用；缺少音轨时可在当前通话中选择音频来源。</p>
    <p v-if="actual?.width && actual?.height" class="share-actual" role="status">
      当前采集 {{ actual.width }} × {{ actual.height }}<template v-if="actual.frameRate"> · {{ Number(actual.frameRate.toFixed(1)) }} FPS</template>
    </p>
    <p v-if="outgoing" class="share-actual">实际发送 {{ outgoing }}</p>
    <p>弱网时优先降低共享帧率，尽量保留文字细节。网络恢复后逐步提升画质。</p>
  </fieldset>
</template>

<style scoped>
.share-settings { display:grid; gap:8px; min-width:0; margin:0; padding:10px 12px 12px; border:1px solid var(--line); border-radius:12px; color:var(--fg); }
.share-settings legend { padding:0 5px; font-size:13px; font-weight:650; }
.share-fields { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,94px),1fr)); gap:8px; }
.share-fields label { display:grid; gap:5px; min-width:0; font-size:12px; color:var(--fg2); }
.share-fields select { min-width:0; width:100%; }
.share-settings p { margin:0; font-size:12px; line-height:1.45; color:var(--fg2); }
.share-settings .share-actual { color:var(--fg); font-weight:650; }
</style>
