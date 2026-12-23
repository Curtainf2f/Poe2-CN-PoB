import {useState} from 'react'
import {profiles} from './filterLoot'
import {byEnglish,upgrades,type FilterBuild} from './filterBuild'
import {weaponLabel} from './equipment'
import {baseDrop,inspectDrop,type Drop,type Filter,type FilterSettings} from './itemFilter'
import type {useUniqueMarket} from './UniquePanel'

type Options={filter:Filter,prefs:FilterSettings,change:(p:Partial<FilterSettings>)=>void}
export function FilterOptions({filter,prefs,change,build}:Options&{build:FilterBuild}){
  const {plan:p}=filter
  const field=(label:string,key:'minSkill'|'minSpirit'|'minWaystone'|'minGold'|'minValue',value:number,max:number,min=1)=>
    <label>{label}<input aria-label={label} type="number" min={min} max={max} step={key==='minValue'?0.01:1}
      placeholder={String(value)} key={prefs[key]??'auto'} defaultValue={prefs[key]??''}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
      onBlur={e=>{
        const field=e.currentTarget,n=field.valueAsNumber
        if(!field.value)change({[key]:undefined})
        else if(n>=min&&n<=max&&(key==='minValue'||Number.isInteger(n)))change({[key]:n})
        else field.value=String(prefs[key]??'')
      }}/></label>
  const map=p.adaptiveMaps&&p.waystone===1?'随区域':p.waystone===1?'全留':'T'+p.waystone+' 起'
  const overrides=[prefs.minSkill,prefs.minSpirit,prefs.minGold,prefs.minValue,prefs.minWaystone,prefs.salvage].filter(v=>v!=null).length
  return <>
    <div className="lootDensity" role="group" aria-label="整体严格度">
      <button aria-pressed={prefs.profile==null} onClick={()=>change({profile:undefined})}>自动 · {profiles[p.profile]}</button>
      {profiles.map((label,i)=><button key={i} aria-pressed={prefs.profile===i} onClick={()=>change({profile:i})}>{label}</button>)}
    </div>
    <details className="lootLimits">
      <summary>拾取门槛　技能 ≥ {p.skill}　精魂 ≥ {p.spirit}　引路石{map}　金币 ≥ {p.gold}
        {overrides>0?'　· 手动 '+overrides+' 项':'　· 自动'}</summary>
      <div className="limitGrid">
        {field('未切割技能','minSkill',p.skill,20)}
        {field('未切割精魂','minSpirit',p.spirit,20)}
        {field('引路石阶级','minWaystone',p.waystone,16)}
        {field('金币堆叠','minGold',p.gold,5000,0)}
        {field('低价材料整堆 E','minValue',p.value,100,0)}
        <label>回收装备<select aria-label="回收装备" value={prefs.salvage==null?'':String(prefs.salvage)}
          onChange={e=>change({salvage:e.target.value?e.target.value==='true':undefined})}>
          <option value="">自动 · {p.salvage?'保留':'跳过'}</option><option value="true">保留</option><option value="false">跳过</option>
        </select></label>
      </div>
      <small>留空恢复自动。开荒、起步和宽松档默认全留。成型其余档位{p.replace?
        <>按各组启用宝石最低基础等级加一，最多提到 19。当前技能最低 {build.gemLevels.skill.length?Math.min(...build.gemLevels.skill):'未设'}，精魂最低 {build.gemLevels.spirit.length?Math.min(...build.gemLevels.spirit):'未设'}，缺项全留。</>:
        '只看价值时默认保留 19 级及以上。'}辅助、血脉宝石独立保留。</small>
      <small>{p.adaptiveMaps&&p.waystone===1?'区域 70 / 75 / 79 起，分别留 T3 / T6 / T'+(p.profile===4?12:9)+' 及以上。':''}引路石填 1 可全留。附魔、腐化和传奇优先。回收保留有孔或至少 10% 品质的装备。</small>
      <button onClick={()=>change({minSkill:undefined,minSpirit:undefined,minGold:undefined,minWaystone:undefined,minValue:undefined,salvage:undefined})}>门槛恢复自动</button>
    </details>
  </>
}
export function ValueTargets({filter,simulate}:{filter:Filter,simulate:(d:Drop)=>void}){
  const [group,pick]=useState('传奇')
  const seen=new Set<string>()
  const rows=filter.rules.flatMap(rule=>{
    const unique=rule.rarity==='传奇'
    if(rule.hide||unique!==(group==='传奇')||!unique&&!['国服重点白底','国服高价白底','高价传奇同底白装','机会石候选','热门做装白底','特殊基底'].includes(rule.name))return []
    return (rule.bases??[]).flatMap(en=>{
      const b=byEnglish.get(en)
      if(!b||seen.has(en))return []
      const drop=baseDrop(b,unique?'传奇':'普通',Math.max(rule.minLevel??1,b.level))
      if(inspectDrop(filter,drop).rule!==rule)return []
      seen.add(en)
      return [{drop,rule}]
    })
  })
  return <>
    <nav><h2>价值候选 · {rows.length}</h2><div className="filterSwitch">
      {['传奇','底材'].map(name=><button key={name} aria-pressed={group===name} onClick={()=>pick(name)}>{name}</button>)}
    </div></nav>
    <small>点选已识别的基底模拟掉落。候选按提示顺序列出，实际售价需看物品和词缀。</small>
    <div className="filterList">
      {rows.map(({drop,rule})=><div className="filterLine" key={drop.en}>
        <button className="filterName" onClick={()=>simulate(drop)}>{drop.name}<small>{rule.name}</small></button>
        {rule.minLevel&&<small>物等 ≥ {rule.minLevel}</small>}
      </div>)}
    </div>
  </>
}
export function SetOptions({build,prefs,change}:Omit<Options,'filter'>&{build:FilterBuild}){
  return <div className="lootWeapons">
    {build.sets.map(s=><div key={s.mode}>
      <div><b>{weaponLabel(s.mode)}　{s.source}</b>　{s.types.join(' / ')}
        <small>{s.fixed.length?(s.policy==='自动'?'传奇免换 · ':'不换 · ')+s.fixed.join('、'):s.needed.length?'寻找 '+s.needed.join('、')+' 升级':'无明确换装目标'}</small>
      </div>
      <select aria-label={'武器组 '+s.mode+' 换装'} value={s.policy} onChange={e=>change({upgrade:{...prefs.upgrade,[s.mode]:e.target.value}})}>
        {upgrades.map(v=><option key={v}>{v}</option>)}
      </select>
    </div>)}
    <small>自动跳过实装传奇槽。双持逐手判断，其他组仍有需求的同类武器继续推荐。高价值掉落和手动关注独立保留。</small>
  </div>
}

const beijing=(at:number)=>new Date(at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
export function PriceOptions({filter,prefs,change,market,simulate}:Options&{market:ReturnType<typeof useUniqueMarket>,simulate:(d:Drop)=>void}){
  const [term,search]=useState('')
  const rows=[...filter.prices].sort((a,b)=>b[1].buy-a[1].buy)
  const shown=rows.filter(([en,q])=>(en+' '+q.category+' '+q.name).toLowerCase().includes(term.trim().toLowerCase()))
  const latest=Math.max(0,...rows.map(([,q])=>q.at))
  return <section className="filterToolbar lootPrices">
    <div>
      <label><input type="checkbox" checked={prefs.prices} onChange={e=>change({prices:e.target.checked})}/>国服通货与材料</label>
      <small>{market.region.league} · {market.priceStatus||rows.length+' 项有效 · 最近 '+beijing(latest)+' 北京时间'}
        {!rows.length?' · 按参考分组保留':filter.plan.value>0?' · 低价材料整堆低于 '+filter.plan.value+' E 才考虑隐藏':' · 仅提升高价提示'}</small>
    </div>
    {!!rows.length&&<details><summary>核对行情与命中规则</summary>
      <small>poecurrency.top 的 OCR 买入参考，按 E 计。D 用同赛季相近时点的买入价换算。报价超过 3 小时、错区或异常时退出定价。只对低档材料核对近期多笔报价后过滤。导出文件不会自行刷新。</small>
      <input type="search" placeholder="搜索名称或分类" aria-label="搜索材料行情" value={term} onChange={e=>search(e.target.value)}/>
      <div className="uniqueRows">
        {shown.map(([en,q])=>{
          const d:Drop={en,name:q.name,rarity:'普通',stack:1}
          const hit=inspectDrop(filter,d)
          return <button key={en} onClick={()=>simulate(d)}>
            <b>{q.name}</b><span>{q.category} · {Number(q.buy.toFixed(3))} E</span>
            <small>{q.raw} {q.unit.toUpperCase()} · {beijing(q.at)} · {hit.rule.name}</small>
          </button>
        })}
        {!shown.length&&<small>没有匹配的有效报价</small>}
      </div>
    </details>}
  </section>
}
