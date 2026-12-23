import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {decode,storageKey} from '../src/plans.ts'
import {parseItems} from '../src/parser.ts'
import {parseShare,publish,readShare,snapshot} from '../src/share.ts'

const home='https://curtainf2f.github.io/Poe2-CN-PoB/'
const id='ab12'.repeat(8)
const data={plans:[{name:'备份',gear:{},previousFor:'secret'},{name:'测试',gear:{胸甲:4},wegame:{id:'secret',label:'角色'}}],
  active:1,items:parseItems(readFileSync('src/batch.txt','utf8'))}
const content=snapshot(data,false)

test('分享当前方案仅保留穿戴装备，分享全部保留装备库，移除关联',()=>{
  const current=decode(content)
  assert.equal(current.items.length,1)
  assert.equal(current.items[0].raw,data.items[4].raw)
  assert.equal(current.plans[0].gear.胸甲,0)
  const all=snapshot(data,true)
  assert.equal(decode(all).items.length,data.items.length)
  assert.equal(decode(all).active,1)
  assert.ok(!all.includes('secret')&&!content.includes('secret'))
  assert.equal(data.plans[1].wegame.id,'secret')
})

test('仅识别可信来源的 PoB 链接和两家站点的分享地址',()=>{
  for(const path of [home+'#s=g.'+id,'https://paste.gg/p/'+id,'https://paste.gg/p/anonymous/'+id,'https://api.paste.gg/v1/pastes/'+id+'/files/'+id+'/raw'])
    assert.deepEqual(parseShare(path),{site:'g',id})
  for(const path of [home+'#s=d.Ab123',' https://dpaste.com/Ab123.txt ','https://dpaste.com/Ab123'])
    assert.deepEqual(parseShare(path),{site:'d',id:'Ab123'})
  for(const path of ['https://dpaste.com.evil.test/Ab123','https://bad.test/#s=d.Ab123','#s=d.abc/../other','#s=g.abc','https://dpaste.com/Ab123?url=foo'])
    assert.equal(parseShare(path),undefined)
})

test('两家上传与读取，拒绝错误响应和过大内容',async t=>{
  const requests=[]
  const replies=['https://dpaste.com/Ab123\n',content,JSON.stringify({result:{id}}),
    JSON.stringify({result:{files:[{content:{value:content}}]}})]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    requests.push({url,...init})
    return new Response(replies.shift())
  })
  for(const site of ['d','g']){
    const url=await publish(site,content)
    assert.ok(url.startsWith(home+'#s='+site+'.'))
    assert.equal((await readShare(url)).library.plans[0].name,'测试')
  }
  assert.equal(requests[0].body.get('content'),content)
  assert.equal(requests[1].url,'https://dpaste.com/Ab123.txt')
  assert.equal(JSON.parse(requests[2].body).files[0].content.value,content)
  assert.equal(requests[3].url,'https://api.paste.gg/v1/pastes/'+id+'?full=true')
  replies.push('not json','x'.repeat(1024*1024+1))
  await assert.rejects(readShare('#s=d.Ab123'),SyntaxError)
  await assert.rejects(readShare('#s=d.Ab123'),/过大/)
})

test('打开链接只预览，确认后追加，改粘另一站链接自动识别',async t=>{
  const dom=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:home+'#s=d.Ab123',runScripts:'outside-only'})
  const w=dom.window,d=w.document
  t.after(()=>w.close())
  const wait=()=>new Promise(r=>setTimeout(r,60))
  Object.assign(w,{TextEncoder,TextDecoder,AbortSignal,fetch:async()=>new Response(content)})
  w.localStorage.setItem(storageKey,content)
  w.eval(d.querySelector('script').textContent)
  const button=label=>[...d.querySelectorAll('button')].find(b=>b.textContent===label)
  for(let i=0;i<35&&!button('追加到当前存档');i++)await wait()
  const count=()=>decode(w.localStorage.getItem(storageKey)).plans.length
  assert.equal(count(),1)
  assert.ok(button('追加到当前存档'),d.querySelector('.sharePanel')?.textContent)
  button('追加到当前存档').click()
  await wait()
  assert.equal(count(),2)
  const input=d.querySelector('#shareInput')
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(input,'https://paste.gg/p/'+id)
  input.dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait()
  assert.equal(d.querySelector('.sharePanel span').textContent,'paste.gg')
  assert.equal(button('读取预览').disabled,false)
})
