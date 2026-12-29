import {createApp,h} from 'vue'
import {apiPlugin} from '../../src/plugins/api'
import * as pb from '../../src/core/pb'
import BotManager from '../../src/components/BotManager.vue'
const ctx:any={set:(k:string,v:any)=>ctx[k]=v,ui:{confirm:async()=>true,toast:()=>{}}}
const calls:any[]=(window as any).calls=[]
apiPlugin.apply(ctx,{base:'/api'})
window.fetch=async(path:any,init:any)=>{
 const bin=init.body instanceof Uint8Array
 calls.push([path,bin?pb.decode(init.body):JSON.parse(init.body)])
 if(bin)return new Response(pb.build(pb.fBytes(1,pb.fNum(2,1)),pb.fBytes(2,pb.build(pb.fStr(1,'22'),pb.fStr(2,path.includes('join-group')?'群聊一':'使用者一'))),pb.fNum(3,1)))
 const data=path.endsWith('/event/list')?{list:{messageReceiveNormal:1}}:path.endsWith('permission-get')?{allowEditGroupInfo:0,allowGagMember:0,allowRemoveMember:0,allowGroupTagManage:0}:{list:[],settingsJson:[],msgId:'mock-message'}
 return Response.json({code:1,data})
}
createApp({render:()=>h(BotManager,{bot:{id:'88',name:'测试',token:'fixture'},initial:'概览'})}).provide('ctx',ctx).mount('#app')
