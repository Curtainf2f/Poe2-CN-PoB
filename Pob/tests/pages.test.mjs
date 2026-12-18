import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {JSDOM} from 'jsdom'
import {preparePages} from '../scripts/prepare-pages.mjs'
import pkg from '../package.json' with {type:'json'}

test('Pages 子路径加载已发布版本的静态装备和市集，资源均来自离线构建',async t=>{
  const tmp=join(import.meta.dirname,'../../.tmp')
  mkdirSync(tmp,{recursive:true})
  const dir=mkdtempSync(join(tmp,'pages-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const {page,script,css}=preparePages(dir)
  assert.equal(readFileSync(join(dir,'index.html'),'utf8'),page)
  const url='https://curtainf2f.github.io/Poe2-CN-PoB/'
  const dom=new JSDOM(page,{url,runScripts:'outside-only'})
  t.after(()=>dom.window.close())
  const w=dom.window,d=w.document
  const offline=readFileSync('装备解析器.html','utf8')
  for(const [rel,path] of [['stylesheet',css],['modulepreload',script]]){
    assert.ok(path.startsWith('./pob-'))
    assert.equal(d.querySelector('link[rel="'+rel+'"]').href,url+path.slice(2))
    const content=readFileSync(join(dir,path),'utf8')
    assert.ok(content&&offline.includes(content))
  }
  assert.ok(d.querySelector('script').textContent.includes('import("'+script+'")'))
  assert.ok(d.getElementById('progress'))
  // jsdom lacks native modulepreload. Vite's polyfill may fetch the script.
  w.fetch=async href=>{
    assert.equal(href,url+script.slice(2))
    return new Response(readFileSync(join(dir,script)))
  }
  w.eval(readFileSync(join(dir,script),'utf8'))
  const waitFor=async title=>{
    for(let i=0;i<100&&d.querySelector('h1')?.textContent!==title;i++)await new Promise(resolve=>setTimeout(resolve,30))
    assert.equal(d.querySelector('h1')?.textContent,title)
  }
  await waitFor('装备模拟器')
  assert.ok(d.querySelector('header').textContent.includes('v'+pkg.version))
  assert.equal(d.getElementById('progress'),null)
  Array.from(d.querySelectorAll('.pageTabs button')).find(b=>b.textContent==='市集').click()
  await waitFor('国服市集')
  for(let i=0;i<100&&!d.querySelector('.offlineTrade');i++)await new Promise(resolve=>setTimeout(resolve,30))
  assert.ok(d.querySelector('.offlineTrade').open)
  assert.ok(d.querySelector('.offlineTrade summary').textContent.includes('离线导入与搜索链接'))
})
