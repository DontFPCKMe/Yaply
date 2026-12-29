// 云湖 Android 1.6.41 Beta 兼容层。Node.js 22+ 或现代浏览器。无安装依赖。
export const FEED = Object.freeze({ ALL: 0, GROUPS: 1, COMMUNITY: 2, PRODUCTS: 3 });
export const TYPE = Object.freeze({ GROUP: 1, BOARD: 2, POST: 3, PRODUCT: 4 });
export const MINE = Object.freeze({ PUBLISHED: 1, DRAFTS: 2 });
export const COVER = Object.freeze({ NONE: 0, LARGE: 1, SMALL: 2 });
export const INTENT = Object.freeze({ SHARE: 1, BETA: 2, TEAM: 3, FEEDBACK: 4 });

export class LakeError extends Error {
  constructor(message, code, status) {
    super(message);
    this.name = "LakeError";
    this.code = code;
    this.status = status;
  }
}
const check = (ok, msg) => { if (!ok) throw new TypeError(msg); };
const object = x => x !== null && typeof x === "object" && !Array.isArray(x);
const range = (n, a, b, key) => check(Number.isSafeInteger(n) && n >= a && n <= b, key + " 取值不正确");
const idOf = (v, key = "id") => {
  check((typeof v === "string" && v.trim()) || Number.isSafeInteger(v), key + " 需要非空字符串或安全整数");
  return String(v);
};
const str = (s, key) => { check(typeof s === "string", key + " 需要字符串"); return s; };
const web = (s, key) => {
  if (s === "") return s;
  const u = new URL(str(s, key));
  check(["https:", "http:"].includes(u.protocol) && !u.username && !u.password, key + " 需要 HTTP(S) 地址");
  return s;
};
const formatError = msg => new LakeError(msg, "FORMAT");
function parseJson(text) {
  try {
    return JSON.parse(text, (key, value, context) => {
      if (typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value)) {
        if (context?.source && /^-?\d+$/.test(context.source)) return context.source;
        throw formatError("返回了超出安全范围的整数，需要无损 JSON 解析");
      }
      return value;
    });
  } catch (e) {
    if (e instanceof LakeError) throw e;
    throw formatError("响应不是有效 JSON");
  }
}

// 只选取可提交的键，避免把本地 lakeId、source、publisher 等回传到服务端。
export function cardBody(input) {
  check(object(input) && object(input.content), "需要卡片对象及 content");
  const { id, type, sourceId, content: c } = input;
  range(type, 1, 4, "type");
  const body = { type };
  if (id != null) body.id = idOf(id);
  if (type !== TYPE.PRODUCT) {
    body.sourceId = idOf(sourceId, "sourceId");
    if (type !== TYPE.GROUP) check(/^[1-9]\d*$/.test(body.sourceId), "板块、文章需要正整数形式的来源 ID");
    range(c.coverMode, 0, 2, "coverMode");
    body.content = { caption: str(c.caption, "caption"), coverMode: c.coverMode };
  } else {
    check(sourceId == null, "产品没有顶层 sourceId");
    range(c.intent, 1, 4, "intent");
    check(Array.isArray(c.screenshots), "screenshots 需要数组");
    const out = {
      name: str(c.name, "name"), introduction: str(c.introduction, "introduction"),
      description: str(c.description, "description"), url: web(c.url, "url"),
      intent: c.intent, icon: web(c.icon, "icon"), banner: web(c.banner, "banner"),
      screenshots: c.screenshots.map(s => web(s, "screenshots"))
    };
    if (c.groupId != null) out.groupId = idOf(c.groupId, "groupId");
    if (c.baId != null) { range(c.baId, 1, Number.MAX_SAFE_INTEGER, "baId"); out.baId = c.baId; }
    body.content = out;
  }
  return body;
}

export function createLakeside({ token, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  check(typeof token === "string" && token.trim() && !/[\r\n]/.test(token), "缺少有效的云湖用户 token");
  check(typeof fetchImpl === "function", "需要 Fetch API");
  range(timeoutMs, 1, 2147483647, "timeoutMs");
  async function post(path, body, signal) {
    const timer = new AbortController();
    const task = setTimeout(() => timer.abort(new DOMException("请求超时", "TimeoutError")), timeoutMs);
    const cancel = () => timer.abort(signal.reason);
    if (signal?.aborted) cancel();
    else signal?.addEventListener("abort", cancel, { once: true });
    try {
      const res = await fetchImpl("https://chat-go.jwzhd.com/v1/" + path, {
        method: "POST", redirect: "error", cache: "no-store", credentials: "omit",
        headers: { token: token.trim(), "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body), signal: timer.signal
      });
      const raw = await res.text();
      if (!res.ok) throw new LakeError("HTTP " + res.status, "HTTP", res.status);
      const packet = parseJson(raw);
      if (!object(packet) || typeof packet.code !== "number") throw formatError("响应缺少数字 code");
      if (packet.code !== 1) throw new LakeError(String(packet.msg || "请求失败"), packet.code, res.status);
      return packet.data;
    } finally {
      clearTimeout(task);
      signal?.removeEventListener("abort", cancel);
    }
  }
  const lake = (op, body, signal) => post("lakeside/" + op, body, signal);
  const listData = data => {
    if (!Array.isArray(data?.list)) throw formatError("缺少 data.list 数组");
    return data;
  };
  const write = async (op, input, signal) => {
    const data = await lake(op, cardBody(input), signal);
    if (!object(data) || !(typeof data.id === "string" && data.id.trim() || Number.isSafeInteger(data.id))) {
      throw formatError("写入结果缺少有效 data.id，请刷新我的发布与草稿后再决定是否重试");
    }
    return { ...data, id: String(data.id) };
  };
  async function list({ tab = 0, cursor = "", keyword = "", size = 20, excludeCommunity = false } = {}, signal) {
    range(tab, 0, 3, "tab"); range(size, 1, Number.MAX_SAFE_INTEGER, "size");
    check(typeof excludeCommunity === "boolean", "excludeCommunity 需要布尔值");
    const body = { tab, cursor: str(cursor, "cursor"), size, excludeCommunity };
    if (str(keyword, "keyword").length) body.keyword = keyword;
    return listData(await lake("list", body, signal));
  }
  async function* feed(query = {}, signal) {
    let cursor = query.cursor ?? "";
    const seen = new Set();
    while (!seen.has(cursor)) {
      seen.add(cursor);
      const data = await list({ ...query, cursor }, signal);
      yield data;
      if (!data.list.length || data.nextCursor == null || data.nextCursor === "") return;
      cursor = str(data.nextCursor, "nextCursor");
    }
  }
  return Object.freeze({
    list, feed,
    async detail(id, signal) {
      const data = await lake("detail", { id: idOf(id) }, signal);
      if (!object(data) || data.id == null) throw formatError("详情没有有效的 data.id");
      return data;
    },
    async mine({ tab, page = 1, size = 50 } = {}, signal) {
      range(tab, 1, 2, "mine.tab"); range(page, 1, Number.MAX_SAFE_INTEGER, "page"); range(size, 1, Number.MAX_SAFE_INTEGER, "size");
      return listData(await lake("mine", { tab, page, size }, signal));
    },
    async ownedGroups({ page = 1, size = 20 } = {}, signal) {
      range(page, 1, Number.MAX_SAFE_INTEGER, "page"); range(size, 1, Number.MAX_SAFE_INTEGER, "size");
      return listData(await lake("owned-groups", { page, size }, signal));
    },
    async myBoards(page = 1, signal) {
      range(page, 1, Number.MAX_SAFE_INTEGER, "page");
      const data = await post("community/ba/following-ba-list", { typ: 3, size: 12, page }, signal);
      if (!Array.isArray(data?.ba)) throw formatError("缺少 data.ba");
      return data;
    },
    async myPosts(page = 1, signal) {
      range(page, 1, Number.MAX_SAFE_INTEGER, "page");
      const data = await post("community/posts/my-post-list", { size: 12, page }, signal);
      if (!Array.isArray(data?.posts)) throw formatError("缺少 data.posts");
      return data;
    },
    saveDraft: (input, signal) => write("save-draft", input, signal),
    publish: (input, signal) => write("publish", input, signal),
    async withdraw(id, signal) { return lake("withdraw", { id: idOf(id) }, signal); },
    async deleteDraft(id, signal) { return lake("delete-draft", { id: idOf(id) }, signal); }
  });
}
