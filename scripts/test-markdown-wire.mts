import test from 'node:test'
import assert from 'node:assert/strict'
import {wireMarkdown} from '../src/core/editor/images.ts'
import {markdownAction} from '../src/core/editor/core.ts'

test('Yunhu images use portable URLs, including old proxy URLs and multiple images',()=>{
  const input='![a](http://127.0.0.1:8902/res/chat-img.jwznb.com/a(1).jpg)![b](/res/chat-img2.jwznb.com/b.png)'
  const output='![](https://chat-img.jwznb.com/a%281%29.jpg)![](https://chat-img2.jwznb.com/b.png)'
  assert.equal(wireMarkdown(input),output)
  assert.equal(wireMarkdown(output),output)
  assert.equal(wireMarkdown('![alt](https://example.com/x y.png)'), '![alt](https://example.com/x%20y.png)')
})
test('no local previews on the wire, leave code alone',()=>{
  const local='![a](blob:http://localhost/1)'
  assert.throws(()=>wireMarkdown(local))
  assert.throws(()=>wireMarkdown('![a](http://localhost:8902/private.png)'))
  const code='`'+local+'`\n~~~md\n'+local+'\n~~~'
  assert.equal(wireMarkdown(code),code)
})
test('repeated bold action restores text and selection',()=>{
  const marked=markdownAction('例子',{start:0,end:2},'bold')
  assert.deepEqual(markdownAction(marked.text,marked,'bold'),{text:'例子',start:0,end:2})
})
