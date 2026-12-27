import {parseItems} from './parser.ts'
import type {Item} from './equipment.ts'
import {craftDate,craftPool,craftSource,implicitOf,materials,resolveBase,shape,type CraftMod,type CraftPrices,type Side} from './craftingData.ts'

export type CraftOptions={
  goal?:string,keep?:string,mode?:'出售'|'自用',budget?:number,prices?:CraftPrices,sale?:number,alternative?:number,
  // A what-if path is a series of single additions, never an assertion of a roll.
  path?:{material:string,id:number}[]
}
export type CraftRoute={
  category:string,tools:string[],effect:string,risk:string,cost?:number,missing:string[],blocked?:string,
  targets:CraftMod[],count:number,rank:number,preview:boolean
}
type Existing={name:string,text:string,side:Side,tier?:number,groups:string[],locked:boolean,abyss:boolean}
const sideOf=(type:string):Side=>type==='prefix'?'前缀':'后缀'
const sides:Side[]=['前缀','后缀']
const matches=(s:string,terms:string[])=>terms.some(t=>s.includes(t))
const words:Record<string,string>={移速:'移动速度提高',攻速:'攻击速度提高',物伤:'物理伤害',物理点伤:'物理伤害',暴击:'暴击率',暴伤:'暴击伤害加成',火抗:'火焰抗性',冰抗:'冰霜抗性',电抗:'闪电抗性',混抗:'混沌抗性',稀有度:'物品稀有度',生命:'生命上限',护盾:'能量护盾'}
export function craftKeyword(s:string){
  const term=s.trim().replace(/^(?:\d+%?\s*)(?=移速|移动速度)/,'').replace(/(移速|移动速度(?:提高)?)\s*\d+%?$/,'$1')
  return Object.hasOwn(words,term)?words[term]:term
}
function speedGoal(s:string){
  if(!/移速|移动速度/.test(s))return 0
  return Number(s.match(/\d+/)?.[0]??0)
}
const defaults:Record<string,string[]>={
  鞋子:['移速','生命','护盾','混抗','抗性','稀有度'],
  手套:['生命','攻速','技能等级','攻击附加','暴击','抗性'],
  头盔:['生命','护盾','抗性','稀有度','技能等级'],
  箭袋:['投射物技能','攻速','暴击','暴伤','攻击附加','弓类技能伤害'],
  单手剑:['物理伤害提高','附加','攻速','暴击','技能等级'],
  珠宝:['暴击','暴伤','攻速','伤害','抗性']
}
function goals(o:CraftOptions,category:string,weapon:boolean){
  const terms=o.goal?.trim().split(/[，,、；;\n]+/).map(t=>t.trim()).filter(Boolean)
  const custom=!!terms?.length
  const labels=custom?terms:defaults[category]??(weapon?['技能等级','物伤','攻速','暴击','法术伤害']:['生命','混抗','抗性','技能等级','护盾','稀有度'])
  return {custom,labels,terms:labels.map(craftKeyword)}
}
const compact=(s:string)=>s.replace(/\s+/g,'')
function identify(item:Item,pool:CraftMod[],errors:string[]){
  const current:Existing[]=[]
  for(const m of item.mods){
    if(['implicit','enchant','rune'].includes(m.type))continue
    if(!['prefix','suffix'].includes(m.type)){errors.push('无法辨认前后缀，请复制高级描述。');continue}
    const side=sideOf(m.type),text=m.stats.map(s=>s.raw).join(' · '),abyss=/渎灵|亵渎/.test(m.header)
    const hits=pool.filter(r=>r.side===side&&shape(r.text)===shape(text)&&
      (abyss?r.kind==='desecrated':r.kind==='normal'&&(!m.name||r.name===m.name)))
    const groups=hits[0]?.groups??[]
    if(!groups.length||hits.some(r=>r.groups.join()!==groups.join()))errors.push('待核实互斥组 · '+(m.name??text))
    if(groups.some(g=>current.some(c=>c.groups.includes(g))))errors.push('存在重复互斥组 · '+text)
    current.push({name:m.name??side,text,side,tier:m.tier??undefined,groups,locked:!!m.fractured,abyss})
  }
  return current
}
function guard(item:Item,b:ReturnType<typeof resolveBase>){
  const errors:string[]=[]
  if(!b.known)errors.push('没有精确的基底与词缀池，不能套用相似底材。')
  if(b.gem==='宝钻')errors.push('宝钻的特殊规则未核实，仅查询资料。')
  if(!['普通','魔法','稀有'].includes(item.rarity))errors.push('仅规划普通、魔法、稀有装备。')
  if(!item.itemLevel||item.itemLevel>100)errors.push('需要有效物品等级，需求等级不能替代。')
  if(/^\s*(?:未鉴定|已腐化|被腐化|已腐败|已镜像|镜像|已复制|已圣化|圣化|Corrupted|Mirrored|Sanctified|Unidentified)\s*$/im.test(item.raw))
    errors.push('未鉴定、腐化、镜像或圣化状态，暂停普通打造。')
  if(item.unmatched.some(x=>!/^引路石掉落$|^只能在使用弓时装备。$/.test(x.trim())))errors.push('未识别行 · '+item.unmatched.slice(0,3).join(' / '))
  if(/熔炉印记|鲜血印记|未揭示|veiledMods|无法修改|不能被修改/.test(item.raw))errors.push('含待揭示或特殊锁定状态，请先核对。')
  return errors
}
function materialCost(tools:string[],o:CraftOptions){
  let cost=0
  const missing:string[]=[]
  for(const t of tools){
    const n=o.prices?.[t]??(t==='崇高石'?1:undefined)
    if(n==null||!Number.isFinite(n)||n<=0)missing.push(t)
    else cost+=n
  }
  const known=Number(cost.toFixed(6))
  return {cost:missing.length?undefined:known,known,missing}
}
const money=(n:number)=>Number(n.toFixed(4))+'E'
const groupsOf=(mods:Existing[])=>new Set(mods.flatMap(m=>m.groups))
const hitsGroup=(r:CraftMod,taken:Set<string>)=>r.groups.some(g=>taken.has(g))
const single=['蜕变石','增幅石','富豪石','崇高石']
function permittedLevel(tool:string,level:number){
  const m=materials.get(tool)
  if(m?.min&&m.min>level)return '物等至少 '+m.min
  if(m?.max&&m.max<level)return '物等至多 '+m.max
}
function choices(rows:CraftMod[],floor:number){
  if(!floor)return rows
  // The minimum-level keyword permits a lower tier if that modifier type
  // would disappear entirely. Do not silently discard such families.
  const high=groupsOfRows(rows.filter(r=>r.level>=floor))
  return rows.filter(r=>r.level>=floor||!hitsGroup(r,high))
}
const groupsOfRows=(rows:CraftMod[])=>new Set(rows.flatMap(r=>r.groups))
function score(r:CraftMod,terms:string[]){
  const i=terms.findIndex(t=>compact(r.text).includes(compact(t))||r.groups.includes(t))
  return i<0?0:1000-10*i-(r.tier??1)-(r.text.includes(' · ')?2:0)
}
function byGoal(terms:string[]){
  return (a:CraftMod,b:CraftMod)=>score(b,terms)-score(a,terms)||b.level-a.level||a.id-b.id
}
function nextRarity(rarity:string,tool:string){
  if(tool.endsWith('蜕变石'))return '魔法'
  if(tool.endsWith('富豪石')||materials.get(tool)?.kind==='essence')return '稀有'
  return rarity
}
function lessons(item:Item,category:string,current:Existing[],cap:number,level:number){
  const notes:string[]=[]
  const has=(t:string)=>current.some(x=>x.text.includes(t))
  if(category==='鞋子'&&!has('移动速度提高'))notes.push('先看移速。单条高稀有度不代表成品值钱，比较同底带移速与抗性的最低可买价。')
  if(category==='手套'&&has('攻击附加'))notes.push('同时比点伤两端、暴击和元素护甲；同均值也可能差很多。纯生命和复合生命可以分属两组。')
  if(category==='头盔')notes.push('核对固定护盾、百分比护盾、纯生命与复合生命。蓝底要和更高物等的蓝底、同底便宜黄装分别比价。')
  if(category==='箭袋')notes.push('基底点伤不占前缀。比较多点伤、攻速、技能等级与暴击组合，别只看一条 T1。')
  if(item.physicalDamage&&item.attacksPerSecond){
    const d=item.physicalDamage,p=(d.min+d.max)*item.attacksPerSecond/2
    notes.push('当前物理秒伤 '+p.toFixed(1)+'。对照同底高物伤武器，额外球和暴击不能独立证明价值。')
    if(current.filter(x=>x.side==='后缀').length===cap&&!has('攻击速度提高'))notes.push('后缀已满，直加不能补攻速。物理点伤与百分比物伤分别检查。')
  }
  if(current.some(m=>m.tier===1))notes.push('保留优先项要看实值与配套词缀。已满阶不等于满值。')
  return notes
}
export function planCraft(item:Item,o:CraftOptions={}){
  const b=resolveBase(item),pool=craftPool(b.key),level=item.itemLevel??0,cap=b.gem?2:3
  const errors=guard(item,b),current=identify(item,pool,errors)
  let rarity=item.rarity
  const open=(side:Side,limit=cap)=>limit-current.filter(m=>m.side===side).length
  if(sides.some(s=>open(s,rarity==='普通'?0:rarity==='魔法'?1:cap)<0))errors.push('词缀数量超过当前稀有度上限。')
  if(rarity!=='普通'&&!current.length)errors.push('缺少明确的前后缀。')
  if(/分裂之物/.test(item.raw)&&!current.some(m=>m.locked))errors.push('无法定位已分裂的词缀。')
  const normal=pool.filter(r=>r.kind==='normal'),stages:string[]=[],spent:string[]=[]
  const available=(r:CraftMod)=>open(r.side)>0&&!r.groups.some(g=>current.some(m=>m.groups.includes(g)))
  const allowedTool=(t:string)=>rarity==='普通'?t==='蜕变石':rarity==='魔法'?t==='富豪石'||t==='增幅石'&&current.length<2:t==='崇高石'
  const possible=(t:string)=>{
    const tool=single.find(n=>t.endsWith(n))
    if(!tool||!allowedTool(tool)||permittedLevel(t,level)||!materials.has(t))return []
    const magic=['蜕变石','增幅石'].includes(tool)
    return choices(normal.filter(r=>r.level<=level&&available(r)&&(!magic||open(r.side,1)>0)),materials.get(t)?.min??0)
  }
  for(const step of o.path??[]){
    if(errors.length)break
    const direct=pool.filter(r=>r.kind==='essence'&&r.name===step.material&&available(r))
    const forced=rarity==='魔法'&&direct.length===1?direct:undefined
    const r=(forced??possible(step.material)).find(x=>x.id===step.id)
    if(!r){errors.push('假设步骤与当前物等、空位或材料不符。');break}
    current.push({side:r.side,text:r.text,name:r.name,groups:r.groups,tier:r.tier,locked:false,abyss:false})
    rarity=nextRarity(rarity,step.material)
    stages.push(step.material+' → '+r.text)
    spent.push(step.material)
  }
  const category=b.category,weapon=!!b.base&&/弓类|战弩|陷阱|剑|锤|匕首|战矛|法杖|长杖|权杖|节杖|魔符/.test(category)
  const {custom,terms,labels}=goals(o,category,weapon)
  const order=byGoal(terms),taken=groupsOf(current)
  const notes=lessons(item,category,current,cap,level)
  if(b.base&&!Object.keys(item.requirements).length&&(b.base.str||b.base.dex||b.base.int))
    notes.push('原文缺少属性需求。试穿时请补齐客户端需求，基底需求只作参考。')
  const keep=o.keep?.split(/[,，、;；]/).map(craftKeyword).filter(Boolean)??[]
  const preserved=current.filter(m=>keep.some(t=>m.name.includes(t)||m.text.includes(t)))
  if(keep.some(t=>!preserved.some(m=>m.name.includes(t)||m.text.includes(t))))notes.push('部分保留词没有命中已有词缀，请核对关键词。')
  const threshold=Math.max(0,...labels.map(speedGoal))
  const speed=(s:string)=>Number(s.match(/^移动速度提高 (\d+)%/)?.[1]??0)
  const highest=Math.max(0,...normal.filter(r=>r.level<=level).map(r=>speed(r.text)))
  const impossibleSpeed=category==='鞋子'&&threshold>highest
  if(category==='鞋子'){
    const rune=pool.find(r=>r.side==='插槽'&&r.name==='法瑞尔的追逐符文')
    if(rune&&speed(rune.text))notes.push('常规移速单条上限 '+highest+'%。有可用孔且满足限制时，'+rune.name+'可另加 '+speed(rune.text)+'%，与单条移速分开估价。')
  }
  const slots={前缀:open('前缀'),后缀:open('后缀')}
  const nowCap=rarity==='魔法'?1:rarity==='普通'?0:cap
  const free={前缀:open('前缀',nowCap),后缀:open('后缀',nowCap)}
  const routes:CraftRoute[]=[],excluded:{tool:string,reason:string}[]=[]
  const stop=(tool:string,reason:string)=>{excluded.push({tool,reason})}
  const normalRows=normal.map(r=>({...r,reason:hitsGroup(r,taken)?'同组已占':!open(r.side)?r.side+'已满':r.level>level?'物等不足':''})).sort(order)
  const unlocked=normalRows.filter(r=>!r.reason)
  const stepCost=materialCost(spent,o)
  const headroom=o.sale!=null&&o.alternative!=null?Number((o.alternative-o.sale).toFixed(6)):undefined
  function add(category:string,tools:string[],effect:string,risk='',rows:CraftMod[]=[],rank=0,preview=false,lossSide?:Side){
    const missingTool=tools.find(t=>!materials.has(t))
    if(missingTool)return stop(missingTool,'没有材料快照')
    for(const tool of tools){
      const reason=permittedLevel(tool,level)
      if(reason)return stop(tool,reason)
    }
    const cost=materialCost(tools,o)
    const total=materialCost([...spent,...tools],o)
    const changesAll=['合金置换','精华置换','数值','随机置换','移除'].includes(category)||category==='渎灵'&&full||category==='渎灵复选'&&full
    const conflict=preserved.some(m=>category==='终局风险'||!m.locked&&(
      changesAll||m.side===lossSide||category==='渎灵清理'&&m.abyss))
    const blocked=conflict?'可能破坏指定保留词':o.budget===0?'预算为零':headroom!=null&&headroom<=0?'成品替代价不高于裸卖价':
      o.budget!=null&&(total.known>o.budget||total.known===o.budget&&total.missing.length)?'超预算':
      headroom!=null&&total.known>=headroom?'成本已吃掉价差':total.cost==null?'待核材料价':undefined
    const targets=rows.slice().sort(order)
    routes.push({category,tools,effect,risk,targets,count:targets.length,rank,preview,...cost,blocked})
  }
  const prefixOnly=slots.前缀>0&&!slots.后缀,suffixOnly=slots.后缀>0&&!slots.前缀
  const oneSide=prefixOnly?'前缀':suffixOnly?'后缀':''
  const full=!slots.前缀&&!slots.后缀
  const removable=current.filter(m=>!m.locked)
  const split=current.some(x=>x.locked),abyss=current.some(x=>x.abyss)
  const riskNames=(side?:Side)=>removable.filter(m=>!side||m.side===side).map(m=>m.name).join('、')
  if(!errors.length){
    for(const t of single){
      if(!allowedTool(t))continue
      for(const quality of ['','高级','完美']){
        const tool=quality+t,rows=possible(tool),floor=materials.get(tool)?.min
        if(!rows.length){stop(tool,permittedLevel(tool,level)??'没有可新增的词缀');continue}
        const side=[...new Set(rows.map(r=>r.side))].join('或')
        add('随机新增',[tool],(t==='富豪石'?'升稀有，':t==='蜕变石'?'升魔法，':'')+'随机增加 1 条'+side+(floor?' · 最低词缀等级 '+floor+'，整类无高阶时有例外':''),
          '可能占掉想保留的空位',rows,t==='增幅石'?8:5,true)
      }
    }
    if(!b.gem&&rarity!=='稀有')add('快速成型',['点金石'],'升级为四词缀稀有装备','一次填入多条随机词缀，难以控制空位',unlocked)
    if(rarity==='魔法'||rarity==='稀有'){
      const kind=rarity==='魔法'?'essence':'perfect_essence'
      const groups=new Map<string,CraftMod[]>()
      for(const r of pool.filter(r=>r.kind===kind)){
        const list=groups.get(r.name)??[]
        list.push(r);groups.set(r.name,list)
      }
      for(const [name,rows] of groups){
        const valid=rows.filter(r=>!hitsGroup(r,taken))
        if(!valid.length){stop(name,'与已有词缀互斥，不能按空位直接添加');continue}
        if(kind==='essence'){
          add('精华升级',[name],'升稀有，定向增加'+(valid.length>1?'其中一条':' 1 条'+valid[0].side),
            '消耗蓝装阶段，不能再增幅',valid,name.startsWith('强效')?12:6,valid.length===1)
        }else if(removable.length){
          const category=name.endsWith('合金')?'合金置换':'精华置换'
          const canRemove=(s:Side)=>removable.some(m=>m.side===s)&&valid.every(r=>open(r.side)>0||r.side===s)
          const validSides=sides.filter(canRemove)
          if(!validSides.length){stop(name,'没有可安全核对的替换侧');continue}
          add(category,[name],'随机移除一条，再加入指定效果'+(valid.length>1?'之一':''),
            '可能损失 '+riskNames()+'。目标侧满时先确认可移除位置',valid)
          if(/^完美|合金$|^(浮夸|谵妄|错乱|极恐)精华/.test(name))for(const side of validSides){
            if(!removable.some(m=>m.side!==side))continue
            add('结晶预兆',[side==='前缀'?'左旋结晶预兆':'右旋结晶预兆',name],'只移除'+side+'，再加入指定效果','可能损失 '+riskNames(side),valid,0,false,side)
          }
        }
      }
    }
    if(rarity==='稀有'){
      if(!full){
        if(!oneSide)for(const s of sides)add('预兆定向',[s==='前缀'?'左旋崇高预兆':'右旋崇高预兆','崇高石'],'只增加 1 条'+s,'侧别确定，效果随机',unlocked.filter(r=>r.side===s),7)
        else notes.push('仅空'+oneSide+'，普通崇高已定侧，省下定向预兆。')
        if(slots.前缀+slots.后缀>=2)add('预兆定向',['强效崇高预兆','崇高石'],'随机添加两条','同时消耗两个空位',unlocked)
      }
      if(!split&&removable.filter(m=>!m.abyss).length>=4)add('锁定',['破溃宝珠'],'随机锁定一条可分裂词缀','不可指定，可能锁住低阶词缀。渎灵不可分裂')
      if(removable.length){
        for(const tool of ['混沌石','高级混沌石','完美混沌石'])add('随机置换',[tool],'随机移除一条并随机补一条'+(materials.get(tool)?.min?' · 新增最低等级 '+materials.get(tool)?.min:''),'可能损失 '+riskNames())
        add('随机置换',['消减预兆','混沌石'],'移除最低词缀等级的一条再随机增加','词缀等级与 T 阶不同，不能按最低 T 阶判断')
        if(sides.every(s=>riskNames(s)))for(const s of sides){
          const dir=s==='前缀'?'左旋':'右旋'
          add('预兆移除',[dir+'消抹预兆','混沌石'],'只移除'+s+'，新增仍随机','可能损失 '+riskNames(s),[],0,false,s)
          add('预兆移除',[dir+'剥离预兆','剥离石'],'只移除一条'+s,'可能损失 '+riskNames(s),[],0,false,s)
        }
      }
    }
    if(rarity!=='普通'&&removable.length){
      add('移除',['剥离石'],'随机移除一条，不补回','可能损失 '+riskNames())
      add('数值',['神圣石'],'在词缀区间内重掷数值','可能降低高值，不提升阶级')
    }

    const weaponGroup=weapon||category==='箭袋'
    const jewellery=category==='戒指'||category==='项链'
    const accessory=jewellery||category==='腰带'
    const armour=!weaponGroup&&!accessory&&!b.gem
    if(rarity==='稀有'){
      const bone=b.gem?'头骨':weaponGroup?'颚骨':accessory?'锁骨':'肋骨'
      const bones=b.gem?['遗存头骨']:['啃噬','遗存','远古'].map(t=>t+bone)
      if(accessory)bones.push('变形锁骨')
      const special=pool.filter(r=>r.kind==='desecrated'&&r.groups.length&&r.level<=level&&!hitsGroup(r,taken)&&(full||!!open(r.side)))
      const unveil='先加未揭示词缀，再显现。列表只列专属候选，可能出现普通属性'
      if(abyss){
        stop('渎灵','已有渎灵词缀，不能再次渎灵')
        add('渎灵清理',['光明预兆','剥离石'],'仅移除渎灵词缀','会失去现有渎灵效果')
      }else if(!full||removable.length){
        const risk=full?'已满，会随机移除一条，可能损失 '+riskNames():'占用一个空位，不保证目标'
        for(const tool of bones)add('渎灵',[tool],unveil+(tool==='变形锁骨'?'，可能出异界属性':''),risk,special)
        if(!full&&!oneSide&&!b.gem)for(const s of sides)
          add('渎灵定向',[s==='前缀'?'左旋死灵预兆':'右旋死灵预兆','遗存'+bone],'只加'+s+'，显现时选择',risk,special.filter(r=>r.side===s))
        add('渎灵复选',['遗存'+bone,'深渊回响预兆'],'渎灵后，在显现前激活预兆，多一次重掷',risk,special)
        add('终局风险',['腐烂预兆','遗存'+bone],'替换所有词缀并腐化，最多六条渎灵','会破坏原有组合，不用于保留底材')
      }
      const marks=b.gem?['原生血石']:weaponGroup?['赤红之铁','血色之铁','君王之铁']:jewellery?['赤红之金','纯黄之金','永恒之金']:['猩红之皮','无愈之皮','不朽之皮']
      if(!split&&removable.some(x=>!x.abyss&&!preserved.includes(x))){
        for(const [i,name] of marks.entries()){
          const min=[0,35,50][i]
          if(min>level){stop(name,'揭示等级需复核');continue}
          add('熔炉印记',[name],'选一条可替换词缀，重铸台揭示为随机分裂词缀'+(min?' · 最低等级 '+min:''),
            '原词缀丢失，新词缀锁定；先核对赛季和印记条件')
        }
        if(!b.gem&&removable.some(m=>!preserved.includes(m)&&!m.abyss&&m.tier&&m.tier>1))
          add('升阶印记',[weaponGroup?'血兽树脂':jewellery?'血兽油脂':'血兽丝线'],'在重铸台尝试提升选定词缀阶级','核对可选阶级、物等和分裂结果，不保证满值')
      }
      if(removable.some(m=>m.side==='后缀'&&!m.abyss&&!preserved.includes(m))){
        const blood=pool.filter(r=>r.kind==='bloodmark')
        const vials=weapon?['科马基血瓶']:armour?['艾德拉血瓶']:category==='腰带'?['塞维拉血瓶']:category==='戒指'?['里斯瓦血瓶']:category==='项链'?['里斯瓦血瓶','塞维拉血瓶']:[]
        if(blood.length)for(const v of vials)add('鲜血印记',[v],'替换选定的一个后缀，列出部位池供核对','原后缀丢失，具体血瓶子池需复核',blood)
      }
    }
    if(jewellery||b.gem){
      for(const [name,tag] of Object.entries({血肉:'生命',神经:'魔力',甲壳:'防御',乌尔尼多:'物理',索伏:'火焰',托沃:'冰霜',艾许:'闪电',夏乌拉:'混沌',袭击:'攻击',嘶语:'施法',飞掠:'速度',应变:'属性',腐化:'召唤生物'})){
        const tool=(b.gem?'精炼':'')+name+'催化剂'
        add('品质',[tool],'强化'+tag+'类词缀，按单颗计价','替换已有品质类型')
        if(!b.gem&&!full&&rarity==='稀有'&&unlocked.some(r=>r.tags.includes(tag)))
          add('催化定向',[tool,'催化崇高预兆','崇高石'],'先加'+tag+'品质，再激活预兆并崇高；提高同类几率','消耗全部催化品质，成本按一颗催化剂起算，非必出',unlocked.filter(r=>r.tags.includes(tag)))
      }
    }
    const caster=['法杖','长杖','权杖'].includes(category)
    const quality=armour?'护甲片':caster?'奥术师的铭刻':weapon?'磨刀石':''
    if(quality&&(item.quality??0)<20)add('品质',[quality],'提升装备品质，按单颗计价','核对当前品质与提升量')
    if(quality||jewellery)add('终局风险',['瓦尔'+(jewellery?'催化':armour?'护甲师':caster?'秘术师':'铁匠')+'注能装置'],'品质可能超出上限，最多 10%','有腐化风险，常规打造结束后再考虑')
    const sockets=pool.filter(r=>r.side==='插槽')
    if(sockets.length){
      if(!['权杖'].includes(category))add('插槽',['巧匠石'],'核对基底插槽上限后打孔','已有孔位不代表还能新增')
      const count=(item.panel.插槽??item.panel.符文插槽??'').match(/S/gi)?.length??0
      notes.push('面板可见 '+count+' 孔。插槽库按部位列出，核对空孔、需求等级和唯一限制；替换前确认旧增幅器损失。')
    }
    if(rarity==='普通')add('终局风险',['机会石'],'仅在可点出目标传奇的白底考虑','失败可能摧毁底材，先查传奇池和白底市价')
    add('终局风险',['瓦尔宝珠'],'随机改变并腐化','可能损坏装备，完成品质与插槽后再决定')
    if(rarity==='稀有')add('终局风险',['神圣预兆','神圣石'],'圣化装备','不可当作普通洗数值使用')
  }
  const routeScore=(r:CraftRoute)=>{
    const top=r.targets[0],hit=top?score(top,terms):0
    return (r.blocked&&r.blocked!=='待核材料价'?-5000:0)+(r.rank?2000:0)+hit+r.rank-(r.blocked?4:0)
  }
  routes.sort((a,b)=>routeScore(b)-routeScore(a)||(a.cost??Infinity)-(b.cost??Infinity))
  const best=routes.find(r=>r.rank&&(!custom||r.targets.some(t=>score(t,terms)>0))&&(!r.blocked||r.blocked==='待核材料价'))
  const mode=o.mode??'出售'
  const currentNames=current.filter(m=>m.locked||preserved.includes(m)||m.tier&&m.tier<=2||matches(m.text,terms)).map(m=>m.name)
  if(headroom!=null)notes.push('成品替代价减裸卖价为 '+money(headroom)+'，这是成本上限参考，未计成功率和失败残值。')
  const weakSword=category==='单手剑'&&current.filter(m=>m.side==='前缀'&&/附加.*伤害/.test(m.text)&&(m.tier??0)>=5).length>=2&&slots.后缀===0
  const verdict=errors.length?'暂停 · 先核对物品':headroom!=null&&headroom<=0?'停手 · 比较直接买成品':
    impossibleSpeed?'停手 · 该物等常规单条移速达不到 '+threshold+'%':
    weakSword&&!custom?'停手 · 低阶点伤且后缀已满':full?'停手 · 没有空位，置换有损失':
    !best?'停手 · 没有符合目标和预算的直接新增路线':
    mode==='出售'&&headroom==null?'先比裸卖和成品低价，暂不追投':
    best.blocked?'先核对材料价，再决定是否投入':'可试 '+best.tools.join(' + ')+'，命中后复评'
  const targets=unlocked.filter(r=>score(r,terms)>0)
  const goalRows=labels.map((label,i)=>{
    const test=(r:CraftMod)=>score(r,[terms[i]])>0
    const possible=unlocked.filter(test)
    const next=normalRows.filter(r=>test(r)&&r.level>level&&!hitsGroup(r,taken)).sort((a,b)=>a.level-b.level)[0]
    return {label,best:possible[0]?.text,side:possible[0]?.side,level:possible[0]?.level,
      reason:possible.length?undefined:normalRows.find(test)?.reason||'常规池无匹配',next:next&&{level:next.level,text:next.text}}
  })
  const focus=best?.targets.find(r=>score(r,terms))??targets[0]
  const follow=rarity==='普通'?'蜕变后核对第一条，再选增幅或精华升级。':best?.tools[0].endsWith('增幅石')?'增幅命中再比较精华保底与富豪随机升级，差词占位先停。':
    rarity==='魔法'?'升稀有后重算空位，再比较直加、渎灵和出售。':'新增命中后重新查成品价。错失目标且该侧已满就停，勿默认追洗。'
  const implicit=item.mods.filter(m=>m.type==='implicit').flatMap(m=>m.stats.map(s=>s.raw))
  return {base:b.name,category,level,rarity,baseInfo:b.base,quality:item.quality??0,implicit,baseImplicit:implicit.length?[]:implicitOf(b.name),
    source:{date:craftDate,url:b.known?craftSource+b.key:craftSource+'Modifiers',pool:b.key},errors:[...new Set(errors)],current,free,slots,
    mode,goals:goalRows,stages,stepCost,headroom,verdict,protect:currentNames,notes,
    next:errors.length||!best||impossibleSpeed||weakSword&&!custom?undefined:{tools:best.tools,cost:best.cost,blocked:best.blocked,target:focus?.text,follow},
    routes,excluded,normalRows,sockets:pool.filter(r=>r.side==='插槽').sort(order)}
}
export type CraftPlan=ReturnType<typeof planCraft>
export function craftBatch(raw:string,o:CraftOptions={}){
  const items=parseItems(raw.replace(/\\(?=\r?$)/gm,'').replace(/^\\(?=-{4,})/gm,'').trim())
  if(!items.length||items.length>20)throw Error('请粘贴 1 至 20 件装备的高级描述。')
  if(items.length>1&&(o.path?.length||o.sale!=null||o.alternative!=null))throw Error('试做和裸卖、成品价格请逐件填写。')
  return items.map(item=>planCraft(item,o))
}
