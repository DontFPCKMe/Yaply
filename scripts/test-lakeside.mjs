import { test } from "node:test";
import assert from "node:assert/strict";
import { createLakeside, cardBody, LakeError } from "../src/core/lakeside.mjs";

function fixture(...responses) {
  const requests = [];
  const api = createLakeside({ token: "test-only", fetchImpl: async (url, init) => {
    assert.equal(init.headers.token, "test-only");
    assert.equal(init.headers["Content-Type"], "application/json");
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.equal(new URL(url).origin, "https://chat-go.jwzhd.com");
    requests.push([new URL(url).pathname.slice(4), JSON.parse(init.body)]);
    assert.ok(responses.length);
    const data = responses.shift();
    if (data instanceof Response) return data;
    return Response.json({ code: 1, data });
  }});
  return {api,requests};
}
const value = { type: 1, sourceId: "g42", content: { caption: "作品交流", coverMode: 2 } };
test("分页游标、搜索键和重复游标终止", async () => {
  const {api,requests} = fixture({list:[1],nextCursor:"a+b="},{list:[2],nextCursor:"a+b="},{list:[]});
  let count = 0;
  for await (const page of api.feed()) count += page.list.length;
  assert.equal(count,2);
  assert.deepEqual(requests[0],["lakeside/list",{tab:0,cursor:"",size:20,excludeCommunity:false}]);
  assert.equal(requests[1][1].cursor,"a+b=");
  await api.list({ tab:3, keyword:"像素", excludeCommunity:true });
  assert.deepEqual(requests[2][1],{tab:3,cursor:"",size:20,excludeCommunity:true,keyword:"像素"});
});
test("我的、详情和群选择器", async () => {
  const {api,requests} = fixture({list:[],hasMore:false},{id:"9"},{list:[]});
  await api.mine({tab:2}); await api.detail("9"); await api.ownedGroups();
  assert.deepEqual(requests,[["lakeside/mine",{tab:2,page:1,size:50}],["lakeside/detail",{id:"9"}],["lakeside/owned-groups",{page:1,size:20}]]);
});
test("板块和文章来源", async () => {
  const {api,requests} = fixture({ba:[]},{posts:[]});
  await api.myBoards(); await api.myPosts(2);
  assert.deepEqual(requests,[["community/ba/following-ba-list",{typ:3,size:12,page:1}],["community/posts/my-post-list",{size:12,page:2}]]);
});
test("保存、使用保存结果发布、撤下、删除各自使用正确 ID", async () => {
  const {api,requests} = fixture({id:7},{id:9},{},{});
  const draft = await api.saveDraft(value);
  const published = await api.publish({...value,id:draft.id});
  await api.withdraw(published.id); await api.deleteDraft("11");
  assert.deepEqual(requests,[["lakeside/save-draft",value],["lakeside/publish",{...value,id:"7"}],["lakeside/withdraw",{id:"9"}],["lakeside/delete-draft",{id:"11"}]]);
});
test("四类卡片和字段白名单", () => {
  for(const type of [1,2,3]) assert.deepEqual(cardBody({...value,type,sourceId:91,mine:true,lakeId:0}),{...value,type,sourceId:"91"});
  const c={name:"名",description:"详情",introduction:"短句",intent:2,url:"",banner:"",icon:"",screenshots:[],groupId:"g1",baId:53};
  assert.deepEqual(cardBody({type:4,content:{...c,about:1}}),{type:4,content:c});
  assert.throws(()=>cardBody({type:4,sourceId:"5",content:c}));
  assert.throws(()=>cardBody({type:4,content:{...c,url:"javascript:void(0)"}}));
  assert.throws(()=>cardBody({...value,sourceId:undefined}));
  assert.throws(()=>cardBody({...value,id:9007199254740992}));
});
test("业务未登录、HTTP 失败、非 JSON 和缺字段",async () => {
  const {api} = fixture(Response.json({code:-101,msg:"未登录"}), new Response("Bad Gateway",{status:502}),new Response("html"),{}, {});
  await assert.rejects(api.list(),e=>e instanceof LakeError && e.code===-101 && e.status===200);
  await assert.rejects(api.list(),e=>e.status===502);
  await assert.rejects(api.list(),{code:"FORMAT"});
  await assert.rejects(api.list(),{code:"FORMAT"});
  await assert.rejects(api.saveDraft(value),{code:"FORMAT"});
});
test("大型整数 ID 无损读取",async () => {
  const {api}=fixture(new Response('{"code":1,"data":{"id":9999999999999999999}}'));
  assert.equal((await api.detail("9999999999999999999")).id,"9999999999999999999");
});
test("超时取消，不重发写请求",async () => {
  let count=0;
  const api=createLakeside({token:"test",timeoutMs:10,fetchImpl:(_,init)=>new Promise((_,reject)=>{
    count++;init.signal.addEventListener("abort",()=>reject(init.signal.reason));
  })});
  await assert.rejects(api.publish(value),{name:"TimeoutError"}); assert.equal(count,1);
});
