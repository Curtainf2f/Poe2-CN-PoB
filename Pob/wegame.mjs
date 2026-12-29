// node wegame.mjs "<分享链接>" output.json
import {readFileSync,writeFileSync} from 'node:fs'
import {parseItems,parseItem} from './src/parser.ts'
import {decode,encode} from './src/plans.ts'
import {giantsBlood,targets,weaponSets,weaponPair,gearFor} from './src/equipment.ts'
import {grantedSkills,weaponSkills} from './src/weaponSkills.ts'
import {checkTrees} from './src/weaponTrees.ts'
import {emptyRoute,roles,node,prune,readRoute,resolve as resolvePassive} from './src/passives.ts'
import {emptyLoadout,skills,supports,link as makeLink,conflict} from './src/gems.ts'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {rewards} from './src/campaign.ts'

// PassiveSkills.datc64 (CN 1.0), QuestFlagRewardPassive* rows. A parent
// hash alone confirms a choice quest, but does not identify the chosen buff.
const questRows=[
  ['beira',34570],['mist',46213],['candle',17386],['relic',22820,59392,53229],
  ['garukhan',49308],['venom',52660,51539,1322,23584],['blackjaw',49123],['bog',14354],
  ['karui',61963,53541,28333],['eye',9654],['tawhoa',30762,27836,24890],
  ['tasalio',61559,29191,37405],['ngamahu',7855,28411,47471],['justice',64768,37114,57480],
  ['vial',48343],['crypt',55625],['vorana',44745],['uhtred',7753],['medved',57906]
]
function splitQuests(tree,warnings){
  if(!Array.isArray(tree?.hashes))return {tree}
  const remaining=new Set(tree.hashes),campaign={}
  for(const [id,parent,...choices] of questRows){
    const present=remaining.delete(parent)
    const selected=choices.filter(hash=>remaining.delete(hash))
    if(!present&&!selected.length)continue
    if(!choices.length)campaign[id]=1
    else if(selected.length===1)campaign[id]=choices.indexOf(selected[0])+1
    else warnings.push('「'+rewards.find(r=>r.id===id).name+'」未提供唯一选项，请在剧情页核对')
  }
  return {tree:{...tree,hashes:[...remaining]},campaign:Object.keys(campaign).length?campaign:undefined}
}

// The live API lists shared hashes separately from each set's specialisations.
// Combine before checking connectivity. A free mastery belongs to its set.
function readTrees(role,tree,warnings,read){
  const prof=roles.find(r=>r.id===role.class_name||r.name===role.class_name||r.asc.some(a=>a.en===role.class_name||a.id===role.class_name))
  read.route=false
  if(!tree)warnings.push('未读取天赋')
  if(!prof){warnings.push('职业未匹配 '+role.class_name);return {}}
  const shared=Array.isArray(tree?.hashes)?tree.hashes:[]
  const spec=tree?.specialisations??{}
  // Without a third allocation, leave route3 absent so updates cannot replace a local tree.
  const sets=[1,2,3].filter(mode=>Array.isArray(spec['set'+mode])&&(mode!==3||spec.set3.length>0))
  const missing=new Set()
  const base=emptyRoute(prof.id)
  base.asc=prof.asc.find(a=>a.en===role.class_name||a.id===role.class_name)?.id??''
  function build(mode){
    const ids=new Set([...shared,...(sets.includes(mode)?spec['set'+mode]:[])])
    const r={...base,ids:[],choices:{},weapons:{}}
    for(const id of ids){
      if(!node(id)||node(id).kind==='start')continue
      const n=resolvePassive(r,id)
      if(n.branch&&!r.asc)r.asc=prof.asc.find(a=>a.branch===n.branch)?.id??''
      const override=tree.skill_overrides?.[id]
      if(n.kind==='attribute'){
        const key=['grantedStrength','grantedDexterity','grantedIntelligence'].findIndex(k=>override?.[k]>0)
        if(key<0)continue
        r.choices[id]=key
      }else if(n.options){
        // The same grant can have different Chinese names in the two catalogues.
        // Sand of the Dunes still uses the old SandOfTheSlums metadata path.
        const skill=override?.grantedSkill?.split('/').pop()?.replace(/^SkillGemAscendancy/,'')
          .replace(/^SandOfTheSlums$/,'SandOfTheDunes').toLowerCase()
        const choice=n.options.find(o=>o.englishStats.some(s=>
          s.startsWith('Grants Skill: ')&&s.replace('Grants Skill: ','').replaceAll(' ','').toLowerCase()===skill))
        if(!choice)continue
        r.choices[id]=choice.id
      }
      // Older responses used a per-node map on a single route.
      if(!sets.length&&spec[id]){
        if(![1,2].includes(spec[id]))continue
        r.weapons[id]=spec[id]
      }
      r.ids.push(id)
    }
    const route=readRoute(prune(r))
    for(const id of ids)if(node(id)?.kind!=='start'&&!route.ids.includes(id))missing.add(id)
    return route
  }
  try{
    const route=build(1),trees={route}
    if(weaponSets(trees).includes(3))read.sharedIds=shared
    if(sets.length){
      read.treeSets=sets
      for(const mode of weaponSets(trees).slice(1)){
        if(mode===3&&!sets.includes(3))continue
        const other=build(mode)
        trees['route'+mode]=other
      }
      checkTrees(route,trees.route2,trees.route3)
      if(sets.includes(3)&&!trees.route3)warnings.push('未解锁武器组 Ⅲ，未采用该组天赋')
    }
    if(missing.size)warnings.push('未计入天赋编号 '+[...missing].join('、'))
    read.route=Array.isArray(tree?.hashes)&&!missing.size
    if(missing.size&&Array.isArray(tree?.hashes)&&[...missing].every(id=>!node(id)))read.unknownNodes=true
    return trees
  }catch{
    warnings.push('路线校验未通过，仅保留职业')
    return {route:emptyRoute(prof.id)}
  }
}

export function convert({role,equipments,tree,groups,spirit},warnings=[],read={}){
  const slots={Weapon:'主手',Offhand:'副手',Helm:'头盔',BodyArmour:'胸甲',Gloves:'手套',
    Boots:'鞋子',Amulet:'项链',Ring:'左戒',Ring2:'右戒',Belt:'腰带'}
  const clean=s=>s.replace(/\[(?:[^\]|]+\|)?([^\]]+)\]/g,'$1')
  const value=(gem,key)=>parseInt(gem.properties?.find(p=>p.name===key)?.values?.[0]?.[0],10)
  const samples=['batch','gloves'].flatMap(file=>parseItems(readFileSync(new URL('./src/'+file+'.txt',import.meta.url),'utf8')))
  const normalize=s=>s.replace(/\([\d.]+-[\d.]+\)/g,'').replace(/\s/g,'')
  const signature=lines=>JSON.stringify(lines.map(normalize).sort())
  const split=splitQuests(tree,warnings)
  const trees=readTrees(role,split.tree,warnings,read)
  const gear={},weapon2={},weapon3={},items=[]
  for(const e of equipments){
    const props=e.properties??[]
    const category=e.inventoryId==='Flask'&&e.baseType.endsWith('咒符')?'咒符':e.inventoryId==='Flask'?e.baseType.match(/(生命|魔力)药剂$/)?.[0]:clean(props.find(p=>p.type===109)?.name??'').replace(/^艾兹麦\s+/,'')
    const second={Weapon2:'主手',Offhand2:'副手'}[e.inventoryId]
    const third={Weapon3:'主手',Offhand3:'副手'}[e.inventoryId]
    const target=third?weapon3:second?weapon2:gear
    const slot=third??second??(category==='咒符'?['咒符一','咒符二','咒符三'][e.x-2]:e.inventoryId==='Flask'?category:slots[e.inventoryId])
    const rarity=['普通','魔法','稀有','传奇'][e.frameType]
    if(!category||!rarity) throw Error('未知类别或稀有度 '+e.typeLine)
    const lines=['物品类别: '+category,'稀有度: '+rarity,e.name,e.typeLine,'--------']
    for(const p of props.filter(p=>p.type!==109)){
      const key=clean(p.name)
      if(p.displayMode===3) lines.push(key.replace(/\{(\d+)\}/g,(_,i)=>p.values[i][0]))
      else lines.push(key+': '+p.values.map(v=>v[0]).join(', ')+(key==='物理伤害'&&p.values[0]?.[1]===1?' (augmented)':''))
    }
    for(const grant of e.grantedSkills??[])for(const [text] of grant.values??[]){
      const skill=clean(text).replace(/魔侍武士召唤生物$/,'魔侍武士')
      const matching=groups?.filter(g=>g.inventoryId==null&&g.x==null&&g.baseType===skill)
      const level=matching?.length===1&&value(matching[0],'等级')
      lines.push('获得技能: '+(level>0&&level<=40?'等级 '+level+' ':'')+skill)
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
    const giant=slot==='副手'&&giantsBlood(trees,third?3:second?2:1)
    if(slot && targets(item,giant).includes(slot) && target[slot]===undefined) target[slot]=items.length
    else warnings.push('仅入库 '+e.typeLine)
    items.push(item)
  }
  const name=decodeURIComponent(role.name)+' Lv.'+role.level
  const id=typeof role.role_id==='string'||Number.isSafeInteger(role.role_id)?String(role.role_id).trim():''
  const wegame=id?{id,label:name}:undefined
  if(!id) warnings.push('缺少角色 ID，本次仅追加独立方案')
  read.gear=!warnings.some(w=>w.startsWith('仅入库'))
  read.weapon2=Object.keys(weapon2).length>0
  if(Object.keys(weapon3).length)read.weapon3=true
  read.spirit=spirit!=null&&spirit!==''
  const sheet={...emptyLoadout(),level:Number(role.level),spirit:Number(spirit??0)}
  if(!read.spirit) warnings.push('精魂总量待填写')
  if(!groups) warnings.push('未读取技能组')
  function match(map,gem){
    const matches=[...map.values()].filter(s=>s.name===clean(gem.baseType||gem.typeLine)||s.en===gem.baseType)
    return matches.length===1?matches[0]:null
  }
  if(!read.weapon2)Object.assign(weapon2,weaponPair(gear))
  const third=weaponSets(trees).includes(3)
  if(third&&!read.weapon3)Object.assign(weapon3,weaponPair(gear))
  const plan={name,gear,weapon2,...(third||read.weapon3?{weapon3}:{}),...trees,skills:sheet,wegame,campaign:split.campaign}
  const rows=weaponSkills(plan,items,n=>gearFor(plan,n))
  const grants=trees.route?grantedSkills(trees.route,sheet):[]
  const ordinary=[],readLinks=[]
  function record(gem,source){
    const name=clean(gem.baseType||gem.typeLine)
    const sockets=(gem.socketedItems??[]).map(s=>clean(s.typeLine||s.baseType))
    const levels=(gem.socketedItems??[]).map(s=>value(s,'等级')||0)
    const reserve=parseInt(gem.properties?.find(p=>p.name==='保留')?.values?.[0]?.[0],10)
    ;(sheet.references??=[]).push({source,name,level:value(gem,'等级')||0,sockets,levels,
      ...(Number.isInteger(reserve)?{reserve}:{})})
    if(source==='技能槽')warnings.push(name+' 请在技能页核对变体和数量')
    else if(name!=='恶魔术士')warnings.push(name+' 已记录，未参与计算')
  }
  function connect(gem,group,skill,limit){
    const before=warnings.length
    for(const socket of gem.socketedItems??[]){
      const support=match(supports,socket)
      if(support&&!conflict(group,support,skill,limit))group.supports.push(support.id)
      else warnings.push(skill.name+' 未连接 '+(socket.typeLine||socket.baseType))
    }
    return before===warnings.length
  }
  for(const gem of [...groups??[]].sort((a,b)=>(a.x??0)-(b.x??0))){
    const name=clean(gem.baseType||gem.typeLine||'')
    const implicit=gem.inventoryId==null&&gem.x==null&&rows.some(row=>row.skill.name===name)
    if(gem.inventoryId==='DefaultAttackSkills'||implicit){
      const byName=rows.filter(row=>(implicit?(row.mode===1||read['weapon'+row.mode]):row.mode===gem.x+1)&&row.skill.name===name)
      // Both swords can grant Blood Pool. Only use explicit levels to disambiguate,
      // never the order of the skill groups or a level inferred from item level.
      const matches=byName.length>1?byName.filter(row=>row.level===value(gem,'等级')&&
        row.item.skills.some(s=>s.trim()===`等级 ${row.level} ${name}`)):byName
      const row=matches[0]
      if(matches.length!==1||readLinks.includes(row.key)){
        warnings.push('未匹配武器技能 '+name+'（位置 '+gem.x+'）')
        continue
      }
      const {mode,slot,id,skill,limit}=row
      const group={mode,slot,id,supports:[]}
      if(connect(gem,group,skill,limit)){
        // An explicitly empty row clears only this set's sockets on refresh.
        readLinks.push(row.key)
        if(group.supports.length)(sheet.weaponLinks??=[]).push(group)
      }
    }else if(gem.inventoryId==='AscendancySkills'){
      const row=grants.find(w=>w.skill.name===name||w.skill.en===name||
        (name==='竞技场之血'&&w.skill.name==='斗场之血')||(name==='沙丘之沙'&&w.id==='SandDiskPlayer')||
        tree?.skill_overrides?.[w.node]?.stats?.some(s=>s.includes('{'+name+'}')))
      if(row&&name!=='恶魔术士'){
        if(!Array.isArray(gem.socketedItems))continue
        const group={id:row.id,supports:[]}
        if(read.grantLinks?.includes(row.id))warnings.push('重复的升华技能 '+name)
        else if(connect(gem,group,row.skill,row.limit)){
          ;(read.grantLinks??=[]).push(row.id)
          if(group.supports.length)(sheet.grantLinks??=[]).push(group)
        }else if(gem.socketedItems?.length)record(gem,'升华')
        continue
      }
      const granted=trees.route?.ids.some(id=>tree?.skill_overrides?.[id]?.stats?.some(s=>s.includes('{'+name+'}'))||
        resolvePassive(trees.route,id).stats.some(s=>s.replace(/^获得技能[:：]\s*/,'')===name))
      if(!granted)warnings.push('未导入升华技能或辅助 '+name)
      else if(gem.socketedItems?.length)record(gem,'升华')
    }else if(/^灵体[：:].+/.test(name)){
      record(gem,'技能槽')
    }else ordinary.push(gem)
  }
  if(readLinks.length)read.weaponLinks=readLinks
  const beforeSkills=warnings.length
  for(const gem of ordinary){
    const skill=match(skills,gem)
    if(!skill){warnings.push('未匹配技能 '+gem.typeLine);continue}
    const g=makeLink(skill)
    const level=value(gem,'等级'),quality=value(gem,'品质')||0
    if(level>=skill.tier&&level<=20) g.level=level
    else warnings.push(skill.name+' 等级待核对，暂用 '+skill.tier)
    if(quality>=0&&quality<=20) g.quality=quality
    else warnings.push(skill.name+' 品质待核对')
    connect(gem,g,skill)
    sheet.groups.push(g)
  }
  read.groups=Array.isArray(groups)&&warnings.length===beforeSkills
  return decode(encode({items,plans:[plan],active:0}))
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
