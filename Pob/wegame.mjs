// node wegame.mjs "<分享链接>" output.json
import {readFileSync,writeFileSync} from 'node:fs'
import {parseItems,parseItem} from './src/parser.ts'
import {decode,encode} from './src/plans.ts'
import {targets} from './src/equipment.ts'
import {emptyRoute,roles,node,prune,readRoute} from './src/passives.ts'
import {emptyLoadout,skills,supports,link as makeLink,conflict} from './src/gems.ts'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

export function convert({role,equipments,tree,groups,spirit},warnings=[],read={}){
  const slots={Weapon:'主手',Offhand:'副手',Helm:'头盔',BodyArmour:'胸甲',Gloves:'手套',
    Boots:'鞋子',Amulet:'项链',Ring:'左戒',Ring2:'右戒',Belt:'腰带'}
  const clean=s=>s.replace(/\[(?:[^\]|]+\|)?([^\]]+)\]/g,'$1')
  const samples=['batch','gloves'].flatMap(file=>parseItems(readFileSync(new URL('./src/'+file+'.txt',import.meta.url),'utf8')))
  const normalize=s=>s.replace(/\([\d.]+-[\d.]+\)/g,'').replace(/\s/g,'')
  const signature=lines=>JSON.stringify(lines.map(normalize).sort())
  const gear={},weapon2={},items=[]
  for(const e of equipments){
    const props=e.properties??[]
    const category=e.inventoryId==='Flask'&&e.baseType.endsWith('咒符')?'咒符':e.inventoryId==='Flask'?e.baseType.match(/(生命|魔力)药剂$/)?.[0]:clean(props.find(p=>p.type===109)?.name??'').replace(/^艾兹麦\s+单手剑$/,'单手剑')
    const second={Weapon2:'主手',Offhand2:'副手'}[e.inventoryId]
    const target=second?weapon2:gear
    const slot=second??(category==='咒符'?['咒符一','咒符二','咒符三'][e.x-2]:e.inventoryId==='Flask'?category:slots[e.inventoryId])
    const rarity=['普通','魔法','稀有','传奇'][e.frameType]
    if(!category||!rarity) throw Error('未知类别或稀有度 '+e.typeLine)
    const lines=['物品类别: '+category,'稀有度: '+rarity,e.name,e.typeLine,'--------']
    for(const p of props.filter(p=>p.type!==109)){
      const key=clean(p.name)
      if(p.displayMode===3) lines.push(key.replace(/\{(\d+)\}/g,(_,i)=>p.values[i][0]))
      else lines.push(key+': '+p.values.map(v=>v[0]).join(', ')+(key==='物理伤害'&&p.values[0]?.[1]===1?' (augmented)':''))
    }
    for(const r of e.requirements??[]) lines.push('需求: '+clean(r.name)+' '+r.values[0][0])
    lines.push('物品等级: '+e.ilvl,'--------')
    if(e.descrText) lines.push(clean(e.descrText))
    const mods=Object.keys(e).filter(k=>k.endsWith('Mods')&&Array.isArray(e[k]))
      .flatMap(k=>e[k].map(m=>({k,line:clean(m.description??m)})))
    // 仅用完全匹配的本地样本区分前后缀，所有数值来自分享页。
    const sample=samples.find(i=>i.category===category && i.itemLevel===e.ilvl &&
      (i.name||i.base)===(e.name||e.typeLine) && (!e.name||i.base===e.typeLine) &&
      signature(i.mods.flatMap(m=>m.stats.map(s=>s.raw)))===signature(mods.map(m=>m.line)))
    for(const {k,line} of mods){
      const type=sample?.mods.find(m=>m.stats.some(s=>normalize(s.raw)===normalize(line)))?.type
      const label=k==='implicitMods'?'基底词缀':k==='explicitMods'?({prefix:'前缀属性',suffix:'后缀属性'}[type]??'显式词缀'):k
      lines.push('{ '+label+' }',line)
    }
    const item=parseItem(lines.filter(Boolean).join('\n'))
    if(slot && targets(item).includes(slot) && target[slot]===undefined) target[slot]=items.length
    else warnings.push('仅入库 '+e.typeLine)
    items.push(item)
  }
  const name=decodeURIComponent(role.name)+' Lv.'+role.level
  const id=typeof role.role_id==='string'||Number.isSafeInteger(role.role_id)?String(role.role_id).trim():''
  const wegame=id?{id,label:name}:undefined
  if(!id) warnings.push('缺少角色 ID，本次仅追加独立方案')
  read.gear=!warnings.some(w=>w.startsWith('仅入库'))
  read.weapon2=Object.keys(weapon2).length>0
  read.spirit=spirit!=null&&spirit!==''
  const sheet={...emptyLoadout(),level:Number(role.level),spirit:Number(spirit??0)}
  if(!read.spirit) warnings.push('精魂总量待填写')
  if(!groups) warnings.push('未读取技能组')
  const beforeSkills=warnings.length
  const value=(gem,key)=>parseInt(gem.properties?.find(p=>p.name===key)?.values?.[0]?.[0],10)
  function match(map,gem){
    const matches=[...map.values()].filter(s=>s.name===clean(gem.baseType||gem.typeLine)||s.en===gem.baseType)
    return matches.length===1?matches[0]:null
  }
  for(const gem of groups??[]){
    const skill=match(skills,gem)
    if(!skill){warnings.push('未匹配技能 '+gem.typeLine);continue}
    const g=makeLink(skill)
    const level=value(gem,'等级'),quality=value(gem,'品质')||0
    if(level>=skill.tier&&level<=20) g.level=level
    else warnings.push(skill.name+' 等级待核对，暂用 '+skill.tier)
    if(quality>=0&&quality<=20) g.quality=quality
    else warnings.push(skill.name+' 品质待核对')
    for(const socket of gem.socketedItems??[]){
      const support=match(supports,socket)
      if(support&&!conflict(g,support)) g.supports.push(support.id)
      else warnings.push(skill.name+' 未连接 '+socket.typeLine)
    }
    sheet.groups.push(g)
  }
  read.groups=Array.isArray(groups)&&warnings.length===beforeSkills
  const prof=roles.find(r=>r.id===role.class_name||r.name===role.class_name||r.asc.some(a=>a.en===role.class_name||a.id===role.class_name))
  let route
  if(prof){
    const r=emptyRoute(prof.id)
    r.asc=prof.asc.find(a=>a.en===role.class_name||a.id===role.class_name)?.id??''
    for(const id of new Set(tree?.hashes??[])){
      const n=node(id)
      if(!n||n.kind==='start') continue
      if(n.branch&&!r.asc) r.asc=prof.asc.find(a=>a.branch===n.branch)?.id??''
      if(n.kind==='attribute'){
        const key=['grantedStrength','grantedDexterity','grantedIntelligence'].findIndex(k=>tree.skill_overrides?.[id]?.[k]>0)
        if(key<0)continue
        r.choices[id]=key
      }
      if(n.options)continue
      const mode=tree.specialisations?.[id]
      if(mode!=null&&mode!==0){
        if(![1,2].includes(mode))continue
        r.weapons[id]=mode
      }
      r.ids.push(id)
    }
    try{route=readRoute(prune(r))}catch{warnings.push('路线校验未通过，仅保留职业');route=emptyRoute(prof.id)}
  }else warnings.push('职业未匹配 '+role.class_name)
  if(!tree) warnings.push('未读取天赋')
  const missing=tree?.hashes?.filter(id=>!route?.ids.includes(id))??[]
  if(missing.length)warnings.push('未计入天赋编号 '+missing.join('、'))
  read.route=!!route&&Array.isArray(tree?.hashes)&&!missing.some(id=>node(id)?.kind!=='start')
  return decode(encode({items,plans:[{name,gear,weapon2,route,skills:sheet,wegame}],active:0}))
}

const sections={GetRoleInfo:'角色信息',GetEquipments:'装备',GetTalentTree:'天赋',GetSkills:'技能',GetPanelAttr:'角色面板'}
export class WeGameError extends Error{
  constructor(method,reason){
    super('WeGame 未能返回'+sections[method]+'（'+reason+'）')
  }
}

export async function fetchPlan(link,request=fetch){
  const warnings=[]
  const share_code=typeof link==='string' && link.match(/^https:\/\/www\.wegame\.com\.cn\/helper\/poe2\/#\/share\/([\w-]+)$/)?.[1]
  if(!share_code) throw new TypeError('请输入正确的 WeGame 分享链接')
  async function query(method,extra={},signal=AbortSignal.timeout(10000),retry=true){
    const response=await request('https://www.wegame.com.cn/api/v1/wegame.pallas.poe2.Profile/'+method,{
      method:'POST',headers:{'Content-Type':'application/json',Referer:'https://www.wegame.com.cn/helper/poe2/'},
      body:JSON.stringify({share_code,area:0,from_src:'poe2_helper',...extra}),
      signal,redirect:'error'
    }).catch(()=>{throw new WeGameError(method,signal.aborted?'请求超时':'网络连接失败')})
    if(!response.ok) throw new WeGameError(method,'HTTP '+response.status)
    const body=await response.json().catch(()=>null)
    const code=body?.result?.error_code
    if(code===8000014&&retry){
      await new Promise(resolve=>setTimeout(resolve,800))
      return query(method,extra,signal,false)
    }
    if(code!==0) throw new WeGameError(method,Number.isSafeInteger(code)?'错误码 '+code:'响应格式异常')
    return body
  }
  const {role}=await query('GetRoleInfo')
  if(!role) throw new WeGameError('GetRoleInfo','缺少角色资料')
  const details=method=>query(method,{role_id:role.role_id,openid:''})
  const optional=method=>details(method).catch(error=>({error}))
  const [{equipments},tree,groups,panel]=await Promise.all([
    details('GetEquipments'),optional('GetTalentTree'),optional('GetSkills'),optional('GetPanelAttr')
  ])
  if(!Array.isArray(equipments)) throw new WeGameError('GetEquipments','缺少装备列表')
  for(const part of [tree,groups,panel]){
    if(part.error instanceof WeGameError) warnings.push(part.error.message)
  }
  const read={}
  const library=convert({role,equipments,tree:tree.talent_tree,groups:groups.skills,spirit:panel.spirit},warnings,read)
  return {json:encode(library),warnings,read}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [, ,link,out]=process.argv
  if(!out)throw Error('请提供分享链接和新 JSON 文件名')
  const {json,warnings}=await fetchPlan(link)
  const p=decode(json).plans[0]
  console.log(p.name,Object.keys(p.gear).length,p.route?.ids.length,p.skills.groups.length,warnings)
  writeFileSync(out,json,{flag:'wx'})
}
