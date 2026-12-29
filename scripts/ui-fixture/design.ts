import { DEFAULT_MOTION, type UiPackage } from '../../src/ui-system/schema'
/** Test-only geometry for exercising the native layout API. */
export function fixturePackage(): UiPackage {
  const layout = (id: string, name: string, top = false) => ({ id, name, nodes: {
    workspace: { style: { display:'grid','grid-template-areas':'none','grid-template-columns':top?'minmax(0,1fr)':'56px minmax(0,1fr)','grid-template-rows':top?'52px minmax(0,1fr) 22px':'minmax(0,1fr) 22px' } },
    navigation: { style: { 'grid-column':'1', 'grid-row':'1','flex-direction':top?'row':'column',padding:'3px' } },
    'page-area': { style: { 'grid-column':top?'1':'2','grid-row':top?'2':'1' } },
    statusbar: { style: { 'grid-column':'1 / -1','grid-row':top?'3':'2' } },
    conversations: { style: { order:id==='qa.right'?'2':'0','border-radius':'14px' } },
    'chat-header': {style:{}}, messages:{style:{flex:'1'}},
    'conversation-search-input': { style:{ height:'32px' } },
  }})
  return {format:'yh-ui-component',version:1,id:'test.geometry',name:'Geometry',entry:'index.html',files:{'index.html':'<p>Test</p>'},permissions:[],properties:{},
    design:{name:'Geometry',surfaces:{cards:{'border-radius':'12px'},navigationItems:{width:'36px',height:'36px'}},motion:{...DEFAULT_MOTION,duration:150},
      layouts:[layout('qa.left','左'),layout('qa.right','右'),layout('qa.top','顶部导航 · 宽屏工作区',true)],defaultLayout:'qa.left'}}
}
