import {weaponTypes} from './equipment.ts'
import type {Library} from './plans.ts'
import {marketStats,tradeTarget} from './tradeGains.ts'
import {tradeQuery,validLeague,type Query} from './tradeSearch.ts'
import {readCandidate,unidentified} from './rating.ts'
import {effectOf} from './tradeScoring.ts'
import {readPage,tradeRequest,type Page} from './tradeAuto.ts'
import type {Listing} from './tradeListings.ts'
import {dimensions,exalted,outfitNeeds,type OutfitOptions} from './outfit.ts'
import {summarize} from './totals.ts'

export type OutfitRound={name:string,part:string,query:Query,sort:'sum'|'dps'|'pdps'|'price',limit:10|30}
export type OutfitSearch={league:string,options:OutfitOptions,deep:boolean,status:'any'|'securable'}
export type OutfitProgress={name:string,read:number,total?:number,queryId?:string,phase?:string}
export function outfitRounds(library:Library,{league,options:o,deep,status}:OutfitSearch){
  if(!validLeague(league))throw Error('请核对国服交易区。')
  const plan=library.plans[library.active]
  const {need,room,spare,base}=outfitNeeds(library.items,plan,o)
  if(o.keepWeapons&&o.slots.length>2){
    const shared=o.slots.filter(s=>s!=='主手'&&s!=='副手')
    const locked=outfitNeeds(library.items,plan,{...o,keepWeapons:false,slots:shared})
    for(let i=0;i<3;i++)need[i]=Math.max(need[i],locked.need[i])
  }
  const parts=new Map<string,string>()
  for(const slot of o.slots){
    const {category,part}=tradeTarget(library,slot,{weaponType:o.weaponType})
    if(!category)throw Error('请先配置'+slot+'类型。')
    parts.set(part,category)
  }
  const rounds:OutfitRound[]=[]
  const limit=deep?30:10
  const cap=Math.min(o.budget,o.perItem??Infinity),share=Math.ceil(o.budget/o.slots.length)
  const scarce=need[6]>0
  const unit=o.equivalent?'equivalent':'exalted'
  // Chaos rolls are smaller and rarer. The second pass can spend more
  // on a single slot. Only the final sum is allowed to consume the budget.
  for(const supplement of deep?[false,true]:[false])for(const [part,category] of parts){
    const attack=Object.hasOwn(weaponTypes,part)
    if(attack){
      if(supplement)continue
      const max=Math.min(o.weaponBudget??cap,cap)
      const tiers=deep?[Math.ceil(max/5),Math.ceil(max/2),max]:[max]
      for(const price of new Set(tiers.map(n=>Math.min(n,max)))){
        const query=tradeQuery({category,status,level:plan.skills!.level,currency:unit,price},null)
        rounds.push({name:part+' · '+price+'E 物理 DPS',part,query,sort:'pdps',limit})
      }
      if(deep){
        const filters={category,status,level:plan.skills!.level,currency:unit,price:max}
        const hit=marketStats(part).flatMap(s=>{
          const weight=({'物理伤害提高 #%':1,'附加 # - # 物理伤害':3,'所有近战技能等级 +#':20,'所有攻击技能等级 +#':20} as Record<string,number>)[s.text]
          return weight?[{id:s.id,weight}]:[]
        })
        if(hit.length)rounds.push({part,name:part+' · 物理单击与技能等级',query:tradeQuery(filters,hit),sort:'sum',limit})
        rounds.push({part,name:part+' · 总 DPS',query:tradeQuery(filters,null),sort:'dps',limit})
        const melee=marketStats(part).find(s=>s.id.startsWith('explicit.')&&s.text==='所有近战技能等级 +#')
        const attackLevel=marketStats(part).find(s=>s.id.startsWith('explicit.')&&s.text==='所有攻击技能等级 +#')
        if(attackLevel)rounds.push({part,name:part+' · 攻击等级与总 DPS',
          query:tradeQuery({...filters,required:{[attackLevel.id]:2}},null),sort:'dps',limit})
        const elemental=marketStats(part).find(s=>s.id.startsWith('explicit.')&&s.text==='攻击技能的元素伤害提高 #%')
        if(melee&&elemental&&plan.skills!.groups.some(g=>g.enabled&&g.supports.some(id=>id.startsWith('SupportElementalArmament')))){
          rounds.push({part,name:part+' · 元素军械与近战等级',
            query:tradeQuery({...filters,required:{[melee.id]:2,[elemental.id]:40}},null),sort:'dps',limit})
          // Panel DPS omits global levels and elemental attack damage.
          if(part==='双手剑'){
            const pair=o.slots.includes('主手')&&o.slots.includes('副手')
            rounds.push({part,name:part+' · 高元素伤与近战等级',
              query:tradeQuery({...filters,price:pair?Math.min(max,Math.ceil(max/2)):max,required:{[melee.id]:4,[elemental.id]:80}},null),sort:'dps',limit})
            rounds.push({part,name:part+' · 近战等级 +5',
              query:tradeQuery({...filters,required:{[melee.id]:5}},null),sort:'dps',limit})
            // Neither high panel DPS nor a half-budget cap covers a costly
            // elemental sword paired with a much cheaper second weapon.
            rounds.push({part,name:part+' · 近战等级 +5 与高元素伤',
              query:tradeQuery({...filters,required:{[melee.id]:5,[elemental.id]:80}},null),sort:'dps',limit})
            const rune=marketStats(part).find(s=>s.id.startsWith('rune.')&&s.text===elemental.text)
            if(rune)rounds.push({part,name:part+' · 近战等级 +5 与元素伤符文',
              query:tradeQuery({...filters,required:{[melee.id]:5,[rune.id]:40}},null),sort:'dps',limit})
            // Gain-as-extra prefixes affect both hands but do not raise the
            // listed weapon DPS. A positive sum accepts any of the elements.
            const extra=marketStats(part).filter(s=>s.id.startsWith('explicit.')&&
              /^获得等同于#%伤害的额外(火焰|冰霜|闪电)伤害$/.test(s.text)).map(s=>({id:s.id,weight:1}))
            if(extra.length)rounds.push({part,name:part+' · 近战等级 +5 与额外元素伤害',
              query:tradeQuery({...filters,required:{[melee.id]:5,[elemental.id]:80}},extra),sort:'dps',limit})
            if(extra.length&&attackLevel)rounds.push({part,name:part+' · 攻击等级 +3 与额外元素伤害',
              query:tradeQuery({...filters,required:{[attackLevel.id]:3}},extra),sort:'dps',limit})
            const sky=marketStats(part).find(s=>s.id.startsWith('rune.')&&s.text==='获得等同于#%伤害的额外所有元素伤害')
            if(sky)rounds.push({part,name:part+' · 近战等级与苍空符文',
              query:tradeQuery({...filters,required:{[melee.id]:4,[elemental.id]:80,[sky.id]:5}},null),sort:'dps',limit})
          }
        }
        if(melee)for(const price of new Set([Math.min(max,Math.ceil(max/2)),max])){
          rounds.push({part,name:part+' · 近战等级与总 DPS · '+price+'E',
            query:tradeQuery({...filters,price,required:{[melee.id]:3}},null),sort:'dps',limit})
        }
      }
      continue
    }
    const price=Math.min(cap,supplement?share*2:share)
    const currency=!o.equivalent&&supplement&&cap>=o.rate?'exalted_divine':unit
    const required:Record<string,number>={}
    if(part==='鞋子'&&o.speed)required['explicit.stat_2250533757']=o.speed
    if(part==='手套'&&o.dualLeech){
      required['explicit.stat_2557965901']=1
      required['explicit.stat_707457662']=1
    }
    const filters={category,status,level:plan.skills!.level,currency,price,required}
    const a=need.map((v,i)=>v<=0?0:i<3?Math.min(1.65,0.75+v/90):i===6?(supplement?2.7:1.68):i===7?2:1)
    const w:Record<string,number>={maximum_life:supplement?0.23:0.165,movement_speed_increased:1,
      strength:a[0],dexterity:a[1],intelligence:a[2],all_attributes:a[0]+a[1]+a[2],
      fire_resistance:a[3],cold_resistance:a[4],lightning_resistance:a[5],chaos_resistance:a[6],
      all_elemental_resistances:a[3]+a[4]+a[5],spirit:a[7]}
    const main=o.weaponType??library.items[base.gear.主手!]?.category
    if(main&&Object.hasOwn(weaponTypes,main)){
      w.attack_physical_damage=supplement?1.5:0.88
      w['level:近战']=/剑|锤|斧|匕首|爪|节杖|战矛|连枷|魔符/.test(main)?(supplement?14:5):0
    }
    const stats=marketStats(part)
    if(o.lifeArmour){
      // Keep resistances and attributes in both samples. Global armour on
      // jewellery and local rolls on armour have different market IDs.
      w.maximum_life=supplement?0.48:0.32
      w.armour=category.startsWith('armour.')?0.12:0.25
      w['mod:护甲提高#%']=category.startsWith('armour.')?0.45:1.25
      if(main&&Object.hasOwn(weaponTypes,main)){
        w.attack_speed_increased=3
        for(const type of ['fire','cold','lightning'])w['attack_'+type+'_damage']=1.35
      }
    }
    const weights=stats.flatMap(s=>{
      const pair=s.text.match(/(力量|敏捷|智慧|火焰|冰霜|闪电|混沌)[和与](力量|敏捷|智慧|火焰|冰霜|闪电|混沌)/)
      const weight=pair?a[dimensions.indexOf(pair[1])]+a[dimensions.indexOf(pair[2])]:w[effectOf(s.text)]
      return weight>0?[{id:s.id,weight:Number(weight.toFixed(3))}]:[]
    }).sort((x,y)=>y.weight-x.weight)
    // Favor wearable bases during the first pass only, never as a final gate.
    const floors=!supplement&&!spare.some(Boolean)&&category.startsWith('armour.')&&room[0]+need[0]>2*(room[2]+need[2])?{ar:1}:undefined
    const query=tradeQuery({...filters,floors},weights.length?weights:null)
    if(!rounds.some(r=>JSON.stringify(r.query)===JSON.stringify(query))){
      rounds.push({part,name:part+' · '+(supplement?scarce?'补混抗与生命':'加价补搜':'属性与抗性'),query,
        sort:weights.length?'sum':'price',limit})
    }
    if(o.lifeArmour&&supplement){
      const hp=stats.find(s=>s.id.startsWith('explicit.')&&effectOf(s.text)==='maximum_life')
      const chaos=stats.find(s=>s.id.startsWith('explicit.')&&effectOf(s.text)==='chaos_resistance')
      const scale=Math.min(1,plan.skills!.level/80)
      const ar=({护甲:1450,头盔:480,鞋子:180,手套:100} as Record<string,number>)[part]
      const life=({护甲:150,头盔:120,腰带:125,戒指:80,鞋子:85,手套:75} as Record<string,number>)[part]
      const meleeLevel=plan.skills!.level>=70?2:1
      // Sample build-defining stats without asking the same piece to solve
      // all resists. The full outfit still has to fit the original budget.
      if(o.slots.length>1&&w['level:近战']>0&&plan.skills!.level>=70&&
        (part==='项链'||part==='手套')&&stats.some(s=>s.id==='explicit.stat_9187492')){
        const must={...required,'explicit.stat_9187492':part==='项链'?3:2}
        const attack=stats.flatMap(s=>{
          if(Object.hasOwn(must,s.id))return []
          const key=effectOf(s.text)
          const weight=key==='maximum_life'?0.5:key==='all_attributes'?3:
            key==='attack_speed_increased'?5:/^attack_(fire|cold|lightning|physical)_damage$/.test(key)?3:0
          return weight?[{id:s.id,weight}]:[]
        })
        if(attack.length)rounds.push({part,name:part+' · 近战核心与生命',limit,sort:'sum',
          query:tradeQuery({...filters,price:Math.min(cap,Math.max(price,Math.ceil(o.budget/2))),required:must},attack)})
      }
      // A one-chaos sample is independent of the market's E conversion.
      // Keep the wider rounds and don't impose this tier on the whole slot.
      if(o.slots.length>1&&o.equivalent&&o.chaosRate&&o.chaosRate<=price&&hp&&life&&
        (part==='腰带'||part==='戒指')&&need.slice(3,7).some(v=>v>0)){
        const must={...required,[hp.id]:Math.ceil(life*scale)}
        const rest=weights.filter(s=>!Object.hasOwn(must,s.id))
        rounds.push({part,name:part+' · 1C 生命补抗',limit:10,sort:rest.length?'sum':'price',
          query:tradeQuery({...filters,currency:'chaos',price:1,required:must},rest.length?rest:null)})
      }
      // A high weighted sum can hide inexpensive melee amulets. Keep a
      // price-ordered sample independent of the resistance-heavy search.
      if(part==='项链'&&w['level:近战']>0&&hp&&stats.some(s=>s.id==='explicit.stat_9187492')){
        const level={'explicit.stat_9187492':meleeLevel}
        rounds.push({part,name:'项链 · 低价近战等级与生命',limit:10,sort:'price',
          query:tradeQuery({...filters,required:{...required,...level,[hp.id]:Math.ceil(90*scale)}},null)})
        if(scarce&&chaos)rounds.push({part,name:'项链 · 低价近战等级与混抗',limit:10,sort:'price',
          query:tradeQuery({...filters,required:{...required,...level,[chaos.id]:Math.min(need[6],Math.ceil(15*scale))}},null)})
      }
      // Extra round only. A wand, shield or mixed base can still win via
      // the ordinary rounds. Never apply a body armour floor to jewellery.
      if(hp&&life){
        const must={...required,[hp.id]:Math.ceil(life*scale)}
        if(!ar&&scarce&&chaos)must[chaos.id]=Math.ceil(15*scale)
        const rest=weights.filter(s=>!Object.hasOwn(must,s.id))
        rounds.push({part,name:part+' · 高生命与'+(ar?'成品护甲':scarce&&chaos?'混沌抗性':'抗性'),limit,
          query:tradeQuery({...filters,required:must,floors:ar?{ar:Math.ceil(ar*scale*scale)}:undefined},rest.length?rest:null),
          sort:rest.length?'sum':'price'})
      }
      // A replan may have to distribute both weapon requirements and chaos
      // resistance across the remaining slots. Sample complementary rolls
      // without imposing the whole remaining deficit on any one accessory.
      if(o.slots.length>1&&(part==='戒指'||part==='项链')){
        const sample=(label:string,id:string,min:number)=>{
          if(!stats.some(s=>s.id===id))return
          const rest=weights.filter(s=>s.id!==id)
          rounds.push({part,name:part+' · '+label,limit,sort:rest.length?'sum':'price',
            query:tradeQuery({...filters,required:{...required,[id]:min}},rest.length?rest:null)})
        }
        if(part==='项链'&&w['level:近战']>0)sample('近战等级与属性','explicit.stat_9187492',meleeLevel)
        if(part==='戒指'&&scarce)sample('固有混抗与攻击词缀','implicit.stat_2923486259',1)
        const attr=need.slice(0,3)
        const index=attr.indexOf(Math.max(...attr))
        if(attr[index]>0)sample('分担'+dimensions[index]+'需求',
          ['explicit.stat_4080418644','explicit.stat_3261801346','explicit.stat_328541901'][index],
          Math.min(Math.ceil(20*scale),Math.ceil(attr[index])))
      }
    }
    // Empty weapon slots hide Giant's Blood requirements until the swords are paired.
    // Sample attribute jewellery without treating an estimated deficit as mandatory.
    if(supplement&&base.giant&&main==='双手剑'&&o.slots.some(s=>s==='主手'||s==='副手')&&
       (part==='戒指'||part==='项链')){
      const boosted=stats.flatMap(s=>{
        const key=effectOf(s.text)
        const target=key==='all_attributes'?4:key==='strength'||key==='dexterity'?2:0
        const weight=Math.max(target,weights.find(x=>x.id===s.id)?.weight??0)
        return weight?[{id:s.id,weight}]:[]
      }).sort((a,b)=>b.weight-a.weight)
      if(boosted.length)rounds.push({part,name:part+' · 巨人之血力量与敏捷',limit,sort:'sum',
        query:tradeQuery(filters,boosted)})
    }
    // Implicit spirit on a single base can dominate the weighted results
    // without ever covering the reservation. Keep partial rolls in the other rounds.
    const spirits=stats.filter(s=>effectOf(s.text)==='spirit')
    const spirit=spirits.find(s=>s.id.startsWith('explicit.'))
    if(supplement&&need[7]>0&&spirit){
      const rest=weights.filter(s=>!spirits.some(r=>r.id===s.id))
      rounds.push({part,name:part+' · 补足精魂 '+need[7],limit,sort:rest.length?'sum':'price',
        query:tradeQuery({...filters,required:{...filters.required,[spirit.id]:need[7]}},rest.length?rest:null)})
    }
    const meleeAttack=plan.skills!.groups.some(g=>g.enabled&&g.id==='EvisceratePlayer')
    if(supplement&&part==='手套'&&meleeAttack&&!o.dualLeech){
      const leech=stats.filter(s=>s.id.startsWith('explicit.')&&/^物理攻击伤害的 #% 转化为(生命|魔力)偷取$/.test(s.text))
      if(leech.length===2)rounds.push({part,name:'手套 · 生命和魔力偷取',limit,sort:'sum',
        query:tradeQuery({...filters,required:Object.fromEntries(leech.map(s=>[s.id,1]))},weights)})
    }
    if(supplement&&part==='戒指'&&meleeAttack){
      // A mana pool and regeneration can sustain long rotations even when
      // low physical damage limits leech. Keep the normal resistance samples.
      const supply=stats.flatMap(s=>{
        const key=effectOf(s.text)
        const weight=key==='maximum_mana'?0.24:key==='mana_regeneration_increased'?0.5:0
        return weight?[{id:s.id,weight}]:[]
      })
      if(supply.length)rounds.push({part,name:'戒指 · 魔力与再生',limit,sort:'sum',
        query:tradeQuery(filters,[...supply,...weights])})
      // Keep the unrestricted pool. A separate probe prevents high resist
      // rolls from crowding out rings that also sustain attack rotations.
      const leech=stats.find(s=>s.id.startsWith('explicit.')&&s.text==='物理攻击伤害的 #% 转化为魔力偷取')
      if(leech){
        const must={...required,[leech.id]:1}
        rounds.push({part,name:'戒指 · 魔力偷取与抗性',limit,sort:'sum',
          query:tradeQuery({...filters,required:must},[...supply,...weights])})
        // An implicit all-resistance roll leaves room for chaos resistance
        // and leech. Sample it separately when several elements are short.
        const all=stats.find(s=>s.id.startsWith('implicit.')&&effectOf(s.text)==='all_elemental_resistances')
        const chaos=stats.find(s=>s.id.startsWith('explicit.')&&effectOf(s.text)==='chaos_resistance')
        const gaps=need.slice(3,6).filter(n=>n>0)
        if(all&&chaos&&scarce&&gaps.length>=2){
          const mustCover={...must,[all.id]:Math.min(8,...gaps),[chaos.id]:Math.min(14,need[6])}
          const rest=weights.filter(s=>!Object.hasOwn(mustCover,s.id))
          rounds.push({part,name:'戒指 · 固有全抗、混抗与魔力偷取',limit,sort:'sum',
            query:tradeQuery({...filters,required:mustCover},[...supply,...rest])})
        }
      }
    }
  }
  return rounds
}

type Request=(body:object,signal:AbortSignal)=>Promise<Page>
export async function collectOutfit(search:OutfitSearch,rounds:OutfitRound[],signal:AbortSignal,
  progress:(p:OutfitProgress)=>void,request:Request=tradeRequest<Page>){
  const {options:o,league}=search
  const history:OutfitProgress[]=[],items:Listing[]=[]
  const at=new Date().toISOString()
  let partial=''
  try{
    for(const {name,part,limit,query,sort} of rounds){
      const step:OutfitProgress={name,read:0}
      history.push(step)
      progress({...step})
      let cursor:string|undefined
      for(let page=0;page<limit/10;page++){
        signal.throwIfAborted()
        const response:Page=await readPage(request,cursor?{action:'next',cursor}:{action:'search',league,query,sort,limit},signal,
          phase=>progress({...step,phase}))
        signal.throwIfAborted()
        if(response.requested>10||response.items.length>response.requested)throw Error('市集返回数量异常。')
        step.read+=response.requested
        step.total=response.total
        step.queryId=response.queryId
        for(const record of response.items){
          const item=readCandidate(record.raw)
          if(!item||item.category!==part||unidentified(item)||!['普通','魔法','稀有'].includes(item.rarity))continue
          if(Object.hasOwn(weaponTypes,part)&&(!item.attacksPerSecond||item.criticalChance==null||!Object.keys(item.damage).length))continue
          const cost=exalted(record.price,o.rate,o.chaosRate)
          const price=query.filters.trade_filters?.filters.price
          const cap=price?.option==='chaos'?price.max*(o.chaosRate??0):price?.max??Infinity
          if(!Number.isFinite(cost)||cost>Math.min(o.perItem??Infinity,o.budget,cap))continue
          if(part==='鞋子'&&o.speed&&summarize([item],{鞋子:0}).totals.movement_speed_increased<o.speed)continue
          items.push({item,price:record.price,queryId:response.queryId,source:name,travelId:record.travelId,travelSupported:response.travelSupported})
        }
        progress({...step})
        cursor=response.cursor
        if(!cursor)break
      }
    }
  }catch(e){
    signal.throwIfAborted()
    if(!items.length)throw e
    partial=e instanceof Error?e.message:'部分市集查询失败'
  }
  return {at,history,items,partial}
}
