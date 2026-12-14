// Run from Pob with Node 24. Only the snapshot refresh needs the network.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import special from '../data/special.json' with {type:'json'}

const cache='../.tmp/library/',output='data/equipmentLibrary.json'
const hashes={}
function page(key){
  const file=cache+key
  if(!existsSync(file)&&process.argv.includes('--fetch')){
    mkdirSync(cache,{recursive:true})
    const html=execFileSync('curl',['-fsSL','--compressed','--max-time','30','https://poe2db.tw/cn/'+key],{maxBuffer:8*1024*1024})
    writeFileSync(file,html)
  }
  const data=readFileSync(file)
  hashes[key]=createHash('sha256').update(data).digest('hex')
  return new JSDOM(data.toString()).window.document
}
const all=(root,selector)=>[...root.querySelectorAll(selector)]
const text=e=>e.textContent.replace(/[ \t]+/g,' ').trim()
const cards=(doc,id)=>all(doc.getElementById(id),'.flex-grow-1.ms-2')
function path(card){
  const slug=card.querySelector('a').getAttribute('href').replace(/^\/cn\//,'')
  assert.match(slug,/^[\w%-]+$/)
  return slug
}
function requirements(card){
  const line=card.querySelector('.requirements')
  const value=line?text(line).replace(/^需求：\s*/,''):''
  if(value)assert.match(value,/^等级 \d+/)
  return {level:value?Number(value.match(/\d+/)[0]):null,requirements:value||undefined}
}

// The pool snapshot carries exact item classes, whereas cards carry level, limit
// and human-readable scopes. Require agreement before sharing the stat text.
const rows=special.mods.filter(([,kind])=>kind==='增幅器'||kind==='绑定词缀')
const compact=s=>s.replace(/[\s,，\[\]]/g,'')
const used=new Set()
function rune(card){
  const id=path(card),name=text(card.querySelector('a'))
  const limit=all(card,'.property').map(text).find(v=>v.startsWith('仅限'))
  const effects=new Map()
  for(const line of all(card,'.implicitMod,.bondedMod')){
    const kind=line.classList.contains('bondedMod')?'绑定词缀':'增幅器'
    if(text(line)==='羁绊：')continue
    const [,label,value]=text(line).match(/^([^:：]+)[:：]\s*(.+)$/s)
    const matches=rows.filter(([,k,n,t])=>k===kind&&n===name&&compact(t)===compact(value))
    assert.equal(matches.length,1,name+' '+kind+' '+value)
    const key=matches[0][0]
    const target=line.querySelector('a[href="Body_Armours"]')?'胸甲':label
    if(!effects.has(key))effects.set(key,[])
    effects.get(key).push(target)
    used.add(key)
  }
  assert(effects.size>0)
  return {id,name,level:requirements(card).level,limit,bound:!!card.querySelector('.enchantMod')||undefined,
    effects:[...effects].map(([key,targets])=>({key,targets}))}
}

function unique(card){
  const slug=path(card),name=text(card.querySelector('.uniqueName')),base=text(card.querySelector('.uniqueTypeLine'))
  const part=text(card.children[1])
  const implicit=[],explicit=[],hidden=[]
  for(const line of all(card,'.implicitMod,.explicitMod')){
    for(const br of all(line,'br'))br.replaceWith('\n')
    for(const secondary of all(line,'.secondary')){
      hidden.push(text(secondary))
      secondary.remove()
    }
    const value=text(line)
    if(!value)continue
    if(value.includes('(Hidden)'))hidden.push(value)
    else if(line.classList.contains('implicitMod'))implicit.push(value)
    else explicit.push(value)
  }
  assert(name&&base&&part&&(explicit.length||hidden.length),slug)
  // Distinct jewels share a detail URL. Keep their keys stable across page reordering.
  let id=slug
  if(slug==='Grand_Spectrum')id+='-'+({红玉:'Ruby',翡翠:'Emerald',蓝玉:'Sapphire'})[base]
  if(slug==='Voices')id+='-'+explicit[0].match(/配置 (\d+) 个/)[1]
  assert(!id.endsWith('-undefined'))
  return {id,slug:id===slug?undefined:slug,name,base,category:part==='护甲'?'胸甲':part,...requirements(card),
    corrupted:!!card.querySelector('.corrupted')||undefined,implicit,explicit,hidden:hidden.length?hidden:undefined}
}

const runes=cards(page('Augment'),'增幅器物品').map(rune)
assert.equal(used.size,rows.length,'Unmatched augment or bonded affixes')
const doc=page('Unique_item')
const uniques=['武器传奇','护甲传奇','其他传奇'].flatMap(id=>cards(doc,id))
  .filter(c=>!['石板','遗物','珠宝'].includes(text(c.children[1]))).map(unique)
uniques.push(...cards(page('Jewels'),'珠宝传奇').map(unique))
for(const card of cards(doc,'CultivatedUniques')){
  const item=uniques.find(u=>u.id===path(card))
  assert(item&&item.name===text(card.querySelector('a'))&&!item.cultivated)
  item.cultivated=all(card,'.mutatedMod').map(text)
  assert(item.cultivated.length)
}
for(const list of [runes,uniques])assert.equal(new Set(list.map(i=>i.id)).size,list.length)
const data={version:'2026-12-14',hashes,runes,uniques}
// One record per line keeps diffs small when the source changes.
const body=JSON.stringify(data).replaceAll('},{"id":','},\n{"id":')+'\n'
if(process.argv.includes('--check'))assert(readFileSync(output,'utf8').replaceAll('\r\n','\n')===body,'Snapshot changed')
else writeFileSync(output,body)
console.log(runes.length,'augments,',used.size,'effects,',uniques.length,'unique items,',uniques.filter(u=>u.cultivated).length,'cultivated')
