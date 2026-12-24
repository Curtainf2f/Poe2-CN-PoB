import {encode,prepareImport,trialLibrary,type Library} from './plans.ts'

export const sites={d:'dpaste.com',g:'paste.gg'}
export type Site=keyof typeof sites
type Share={site:Site,id:string}
const home='https://curtainf2f.github.io/Poe2-CN-PoB/'
const gg='https://api.paste.gg/v1/pastes'
const dp='https://dpaste.com/api/v2/'
const limit=1024*1024

export function parseShare(input:string):Share|undefined{
  const text=input.trim()
  const short=/^#s=([dg])\.([a-zA-Z0-9_-]+)$/.exec(text.startsWith(home)?text.slice(home.length):text)
  const d=short?.[1]==='d'?short[2]:/^https:\/\/dpaste\.com\/([\w-]+)(?:\.txt)?\/?$/.exec(text)?.[1]
  if(d&&/^[\w-]{4,32}$/.test(d))return {site:'d',id:d}
  const g=short?.[1]==='g'?short[2]:
    /^https:\/\/(?:paste\.gg\/[pr]\/(?:[\w-]+\/)?|api\.paste\.gg\/v1\/pastes\/)([a-f0-9]{32})(?:\/files\/[a-f0-9]{32}(?:\/raw)?|\/|\?full=true)?$/i.exec(text)?.[1]
  if(g&&/^[a-f0-9]{32}$/i.test(g))return {site:'g',id:g}
}

function unlinked(state:Library):Library{
  return {...state,marketCache:undefined,preferences:undefined,plans:state.plans.map(({preferences,uid,wegame,previousFor,...plan})=>plan)}
}

export function snapshot(state:Library,all:boolean){
  return encode(unlinked(all?state:trialLibrary(state)))
}

async function request(url:string,options:RequestInit,max:number){
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(20000),credentials:'omit',
    referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'})
  if(response.status===429)throw Error('请求过于频繁，请稍后再试。')
  if(response.status===404||response.status===410)throw Error('分享不存在或已过期。')
  if(!response.ok||!response.body)throw Error('分享站点请求失败（HTTP '+response.status+'）。')
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
  let size=0,text=''
  for(;;){
    const {done,value}=await reader.read()
    if(done)return text+decoder.decode()
    size+=value.byteLength
    if(size>max){
      await reader.cancel()
      throw Error('分享内容过大，请只分享当前方案。')
    }
    text+=decoder.decode(value,{stream:true})
  }
}

export async function publish(site:Site,content:string){
  if(new TextEncoder().encode(content).length>limit)throw Error('存档超过 1 MiB，请缩小分享范围。')
  const result=site==='d'
    ?parseShare(await request(dp,{method:'POST',body:new URLSearchParams({content,expiry_days:'30'})},4096))
    :parseShare('#s=g.'+JSON.parse(await request(gg,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({visibility:'unlisted',files:[{name:'pob.json',content:{format:'text',value:content}}]})},limit*2)).result?.id)
  if(!result||result.site!==site)throw Error('站点未返回有效的分享地址。')
  return home+'#s='+site+'.'+result.id
}

export async function readShare(input:string){
  const share=parseShare(input)
  if(!share)throw Error('无法识别分享链接。')
  const content=share.site==='d'
    ?await request('https://dpaste.com/'+share.id+'.txt',{},limit)
    :JSON.parse(await request(gg+'/'+share.id+'?full=true',{},limit*2+65536)).result?.files?.[0]?.content?.value
  if(typeof content!=='string'||new TextEncoder().encode(content).length>limit)throw Error('分享内容无效或超过 1 MiB。')
  const report=prepareImport(content)
  return {...report,library:unlinked(report.library)}
}
