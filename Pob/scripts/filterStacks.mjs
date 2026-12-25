// Rebuild from public PoE2 item names and inventory stack limits, never stash limits.
// Run from Pob with node scripts/filterStacks.mjs [directory with downloaded snapshots].
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const dir=process.argv[2]
function read(file,url){
  return dir?readFileSync(dir+'/'+file,'utf8'):execFileSync('curl',['-fsSL','--max-time','30',url],{encoding:'utf8',maxBuffer:16e6})
}
const caps=new Map()
for(const page of ['Stackable_Currency','Omen','Augment','Map_Fragments','Pinnacle_Keys','Incubators','Expedition_Logbook']){
  const html=read(page+'.html','https://poe2db.tw/us/'+page)
  for(const m of html.matchAll(/>([^<>]+)<\/a><div><div class="property">Stack Size: <span class='colourDefault'>1 \/ ([0-9,]+)<\/span>/g)){
    const name=m[1].replaceAll('&#039;',"'"),size=Number(m[2].replace(',',''))
    if(caps.has(name)&&caps.get(name)!==size)throw Error(name)
    caps.set(name,size)
  }
}
const {items,total}=JSON.parse(read('cards.json','https://poecurrency.top/api/db/items?version=2&page=1&limit=1000'))
if(total!==items.length||total<500||caps.size<500)throw Error('Incomplete item or stack tables')
const catalogue={}
for(const {eng_name:en,name,category_label:category} of items.sort((a,b)=>a.eng_name.localeCompare(b.eng_name,'en'))){
  if(!name||!category||!en||/["\r\n]/.test(en)||en in catalogue)throw Error(en)
  // Items without a Stack Size property (e.g. bloodline supports) count as one.
  catalogue[en]={name,category,cap:caps.get(en)??1}
}
if(Object.values(catalogue).filter(item=>item.cap>1).length<440)throw Error('Unexpected stack coverage')
writeFileSync('data/filterStacks.json','{\n'+Object.entries(catalogue).map(([key,item])=>'  '+JSON.stringify(key)+': '+JSON.stringify(item)).join(',\n')+'\n}\n')
