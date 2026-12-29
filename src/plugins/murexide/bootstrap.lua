local host, compile = _yhHost, load
_yhHost = nil
dofile, loadfile, load, require, package, io, os, debug, print, warn = nil, nil, nil, nil, nil, nil, nil, nil, nil, nil
string.dump = nil
local root, floating, callbacks = nil, {}, {}
local bindings = setmetatable({}, { __mode = 'k' })
local rendering = false
local function resolved(value)
  local parts = bindings[value]
  if not parts then return value end
  if #parts == 3 and parts[1] == '' and parts[3] == '' then return parts[2]() end
  local result = {}
  for i, part in ipairs(parts) do result[i] = type(part) == 'function' and tostring(part()) or part end
  return table.concat(result)
end
function __template(...)
  local key = {}
  bindings[key] = {...}
  return key
end
local function scalar(value)
  value = resolved(value)
  if type(value) == 'string' then return value:sub(1, 64000) end
  if type(value) == 'number' or type(value) == 'boolean' then return value end
end
local function serialize(value, depth)
  value = resolved(value)
  if type(value) ~= 'table' then return scalar(value) end
  assert(depth < 16, '数据嵌套过深')
  local result, count = {}, 0
  for key, item in pairs(value) do
    if type(key) == 'string' or (math.type(key) == 'integer' and key > 0 and key <= 2048) then
      result[key] = serialize(item, depth + 1)
      count = count + 1
      assert(count <= 2048, '数据项过多')
    end
  end
  return result
end
local signatures = {
  Toast={'content','type'}, Copy={'content'}, Paste={}, ReadClipboard={}, Share={'content'}, OpenUrl={'url'},
  Notify={'title','content'}, Vibrate={'duration'}, Log={'content','level'},
  RestartApp={}, StartActivity={'activity','extras'}, OpenChat={'chatId','chatType','name','avatar'},
  Http={'url','method','body','headers','saveTo'}, sendMessage={'chatId','chatType','content','quoteMsgId'},
  recallMessage={'chatId','chatType','msgId'}, readData={'name','default'}, writeData={'name','value'},
  getValue={'name','default'}, setValue={'name','value'}, Alert={'title','message','confirmText','cancelText'}
}
local function arguments(signature, first, ...)
  if type(first) == 'table' and not bindings[first] then return first end
  local result, values = {}, table.pack(first, ...)
  for i, key in ipairs(signature) do result[key] = values[i] end
  return result
end
for name, signature in pairs(signatures) do
  _G[name] = function(...)
    assert(not rendering or name == 'getValue' or name == 'readData', '模板表达式只能读取数据')
    local options, payload = arguments(signature, ...), {}
    for key, value in pairs(options) do if type(value) ~= 'function' then payload[key] = value end end
    local result = host(name, serialize(payload, 0)):await()
    if name == 'Alert' and result and type(options.onConfirm) == 'function' then options.onConfirm() end
    return result
  end
end

local types = {'Column','Row','Text','Button','TextField','Dropdown','Slider','Spacer','Image','Icon','IconButton','Card','SettingsCard','Scroll','Divider','Switch','Checkbox'}
for _, name in ipairs(types) do
  _G[name] = function(first)
    local options = type(first) == 'table' and not bindings[first] and first or {content=first}
    options.type = name:lower()
    return options
  end
end
function enabled(options)
  if type(options) == 'table' and not bindings[options] then return options.value end
  return options
end
MaterialTheme = { colorScheme = setmetatable({}, { __index = function(_, key) return 'MaterialTheme.colorScheme.' .. key end }) }
function setContent(options)
  assert(pageId and not rendering, 'setContent 仅适用于插件页面')
  root = type(options.content) == 'table' and not options.type and options.content or options
end
function addFloatingView(first, ...)
  assert(page and event ~= 'onInstalled' and not rendering, '当前页面无法添加浮窗')
  local options = arguments({'id','content','gravity','x','y'}, first, ...)
  local id = scalar(options.id)
  assert(type(id) == 'string' and id ~= '', '浮窗 ID 不能为空')
  floating[id] = options
end
function removeFloatingView(first)
  assert(not rendering, '模板表达式只能读取数据')
  floating[scalar(arguments({'id'}, first).id)] = nil
end

function __yhCompile(source, name) return assert(compile(source, '@' .. name, 't', _G)) end
function __yhCallback(index) if callbacks[index] then callbacks[index]() end end
local fields = {'type','content','title','subtitle','placeholder','model','icon','min','max','step','width','height','size','color','background','padding','paddingH','paddingV','align','scrollable'}
local function widget(node, depth, counter)
  counter.total = counter.total + 1
  assert(type(node) == 'table' and depth < 32 and counter.total <= 512, '无效或过大的插件界面')
  if not node.type and node[1] then node = Column({children=node}) end
  local output = {}
  for _, key in ipairs(fields) do output[key] = scalar(node[key]) end
  output.type = output.type or 'text'
  output.content = output.content or scalar(node.text) or scalar(node.src)
  local active = scalar(node.enabled)
  output.enabled = active ~= false and active ~= 'false' and active ~= '0' and active ~= 0
  output.children, output.options = {}, {}
  for i, child in ipairs(node.children or {}) do output.children[i] = widget(child, depth + 1, counter) end
  for i, option in ipairs(node.options or {}) do
    assert(i <= 120, '选项过多')
    output.options[i] = tostring(scalar(option) or '')
  end
  if type(node.onClick) == 'function' then
    callbacks[#callbacks + 1] = node.onClick
    output.callback = #callbacks
  end
  if output.model then output.value = scalar(getValue(output.model)) end
  return output
end
function __yhRender()
  callbacks = {}
  local output, counter = {floating={}}, {total=0}
  rendering = true
  if root then output.page = widget(root, 0, counter) end
  for id, view in pairs(floating) do
    assert(#output.floating < 16, '浮窗数量过多')
    local content = type(view.content) == 'function' and view.content() or view.content
    output.floating[#output.floating + 1] = {
      id=id, gravity=scalar(view.gravity or view.position) or 'top|end',
      x=tonumber(scalar(view.x)), y=tonumber(scalar(view.y)), widget=widget(content, 0, counter)
    }
  end
  rendering = false
  return output
end
