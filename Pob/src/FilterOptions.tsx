import {useState} from 'react'
import {labelBackground,ruleLabel,type Rule} from './filterRules'
import {marketItems,stackValue,materialBook} from './filterPrices'
import {profiles} from './filterLoot'
import {byEnglish,filterBases,upgrades,type FilterBuild} from './filterBuild'
import {craftTier} from './baseTiers'
import {uniqueBases} from './uniqueFilter'
import {weaponLabel} from './equipment'
import {baseDrop,inspectDrop,type Drop,type Filter,type FilterSettings} from './itemFilter'
import type {useUniqueMarket} from './UniquePanel'

type Options={filter:Filter,prefs:FilterSettings,change:(p:Partial<FilterSettings>)=>void}
export function FilterOptions({filter,prefs,change}:Options){
  const {plan:p}=filter
  const field=(label:string,key:'minWaystone'|'minGold',value:number,max:number,min=1)=>
    <label>{label}<input aria-label={label} type="number" min={min} max={max} step={1}
      placeholder={String(value)} key={prefs[key]??'auto'} defaultValue={prefs[key]??''}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
      onBlur={e=>{
        const field=e.currentTarget,n=field.valueAsNumber
        if(!field.value)change({[key]:undefined})
        else if(n>=min&&n<=max&&Number.isInteger(n))change({[key]:n})
        else field.value=String(prefs[key]??'')
      }}/></label>
  const map=p.adaptiveMaps&&p.waystone===1?'随区域':p.waystone===1?'全留':'T'+p.waystone+' 起'
  const overrides=[prefs.minGearTier,prefs.minGold,prefs.minWaystone,prefs.salvage].filter(v=>v!=null).length
  return <>
    <div className="lootDensity" role="group" aria-label="整体严格度">
      <button aria-pressed={prefs.profile==null} onClick={()=>change({profile:undefined})}>自动 · {profiles[p.profile]}</button>
      {profiles.map((label,i)=><button key={i} aria-pressed={prefs.profile===i} onClick={()=>change({profile:i})}>{label}</button>)}
    </div>
    <details className="lootLimits">
      <summary>拾取门槛　引路石{map}　金币 ≥ {p.gold} 枚　{p.minGearTier?'装备 ≥ '+p.minGearTier+' 阶':'装备等阶筛选关闭'}
        {overrides>0?'　· 手动 '+overrides+' 项':'　· 自动'}</summary>
      <div className="limitGrid">
        {field('引路石阶级','minWaystone',p.waystone,16)}
        {field('金币堆叠','minGold',p.gold,5000,0)}
        <label>装备最低等阶<select aria-label="装备最低等阶" value={prefs.minGearTier??''}
          onChange={e=>change({minGearTier:Number(e.target.value)||undefined})}>
          <option value="">关闭</option>
          {[1,2,3,4,5].map(n=><option key={n} value={n}>{n} 阶及以上</option>)}
        </select></label>
        <label>回收装备<select aria-label="回收装备" value={prefs.salvage==null?'':String(prefs.salvage)}
          onChange={e=>change({salvage:e.target.value?e.target.value==='true':undefined})}>
          <option value="">自动 · {p.salvage?'保留':'跳过'}</option><option value="true">保留</option><option value="false">跳过</option>
        </select></label>
      </div>
      <small>装备等阶只筛未鉴定的蓝、黄武器、副手、防具和首饰。达标保留，无阶或低阶隐藏，优先于关注、换装和回收。双重腐化、超品质、额外插槽和特殊基底仍保留。</small>
      <small>留空恢复自动。宝石门槛在上方「宝石掉落」设置。</small>
      <small>{p.adaptiveMaps&&p.waystone===1?'区域 70 / 75 / 79 起，分别留 T3 / T6 / T'+(p.profile===4?12:9)+' 及以上。':''}引路石填 1 可全留。附魔、腐化和传奇优先。回收保留有孔或至少 10% 品质的装备。</small>
      <button onClick={()=>change({minGearTier:undefined,minGold:undefined,minWaystone:undefined,salvage:undefined})}>门槛恢复自动</button>
    </details>
  </>
}
export function ValueTargets({filter,simulate}:{filter:Filter,simulate:(d:Drop)=>void}){
  const [group,pick]=useState('传奇')
  const [term,search]=useState('')
  const needle=term.trim().toLowerCase()
  const seen=new Set<string>()
  const rows=filter.rules.flatMap(rule=>{
    const unique=rule.rarity==='传奇'
    const chance=rule.name.includes('机会石')
    if(rule.hide||unique!==(group==='传奇')||chance!==(group==='机会石白装')||
      !unique&&!chance&&(!rule.name.startsWith('白装基底 ')&&!['热门做装白底','特殊基底'].includes(rule.name)||rule.rarity!=='普通'))return []
    return (rule.bases??[]).flatMap(en=>{
      const b=byEnglish.get(en)
      const id=rule.minLevel?en+'@'+rule.minLevel:en
      if(!b||seen.has(id))return []
      const drop=baseDrop(b,unique?'传奇':'普通',rule.minLevel??b.level)
      if(inspectDrop(filter,drop).rule!==rule)return []
      seen.add(id)
      seen.add(en)
      return [{drop,rule}]
    })
  })
  const matches=(en:string,name:string)=>[en,name,byEnglish.get(en)?.category].join(' ').toLowerCase().includes(needle)
  const listed=rows.filter(r=>matches(r.drop.en!,r.drop.name))
  const extra=!needle?[]:(group==='白装基底'?filterBases.filter(craftTier):
    group==='机会石白装'?filter.chance.rows.map(r=>r.base):uniqueBases.map(r=>r.base))
    .filter(b=>!seen.has(b.en)&&matches(b.en,b.name))
  const excluded=new Map((group==='传奇'?filter.grades?.rows.filter(r=>r.hide)??[]:
    (group==='机会石白装'?filter.chanceQuotes:filter.whites).filter(r=>r.excluded))
    .map(r=>[r.base.en,r.reason]))
  return <>
    <nav><h2>价值候选 · {rows.length}</h2><div className="filterSwitch">
      {['机会石白装','传奇','白装基底'].map(name=><button key={name} aria-pressed={group===name} onClick={()=>pick(name)}>{name}</button>)}
    </div></nav>
    <input type="search" aria-label="搜索价值候选" value={term} placeholder={'搜索'+group+'基底'} onChange={e=>search(e.target.value)}/>
    <small>默认列出命中提示的候选。搜索可查目录里的其他基底，点选模拟掉落。</small>
    <div className="filterList">
      {listed.map(({drop,rule})=><div className="filterLine" key={drop.en+'@'+rule.minLevel}>
        <button className="filterName" onClick={()=>simulate(drop)}>{drop.name}<small className={rule.style?.unpriced?'pendingPrice':undefined}>{ruleLabel(rule)}</small></button>
        {rule.minLevel&&<small>物等 ≥ {rule.minLevel}</small>}
      </div>)}
      {extra.map(b=><div className="filterLine" key={b.en}>
        <button className="filterName" onClick={()=>simulate(baseDrop(b,group==='传奇'?'传奇':'普通',group==='白装基底'?filter.craftLevel(b):b.level))}>
          {b.name}<small>{excluded.get(b.en)??(group==='机会石白装'&&filter.chance.rows.find(r=>r.base===b)?.skip?'不足一颗机会石成本':'目录匹配')} · 模拟掉落</small></button>
        {group==='白装基底'&&<small>物等 ≥ {filter.craftLevel(b)}</small>}
      </div>)}
      {!listed.length&&!extra.length&&<small>此分类暂无匹配基底。</small>}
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

export function DropLabel({rule:{style,hide},drop}:{rule:Rule,drop:Drop}){
  const color={普通:'#d6d6d6',魔法:'#9898ff',稀有:'#ffff77',传奇:'#e68d55'}[drop.rarity]
  return <span className="dropLabel" style={style?{
    color:'rgb('+style.text+')',background:labelBackground(style),borderColor:'rgb('+style.border+')',fontSize:style.size*.4
  }:{color}}>{hide?'隐藏 · ':style?.band?style.band+' · ':style?.unpriced?'◆ ':''}{drop.name}
    {style?.step!=null&&<i className="dropMeter" style={{width:(style.step+1)*25+'%'}}/>}
  </span>
}

const beijing=(at:number)=>new Date(at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
export function PriceOptions({filter,prefs,change,market,simulate}:Options&{market:ReturnType<typeof useUniqueMarket>,simulate:(d:Drop)=>void}){
  const [term,search]=useState('')
  const [full,previewFull]=useState(false)
  const rows=[...marketItems].map(([en,item])=>({en,...item,q:filter.prices.get(en)}))
  const shown=rows.filter(({en,name,category})=>(en+' '+category+' '+name).toLowerCase().includes(term.trim().toLowerCase()))
    .sort((a,b)=>(b.q?.buy??0)*(full?b.cap:1)-(a.q?.buy??0)*(full?a.cap:1))
  const latest=Math.max(0,...rows.map(r=>r.en==='Exalted Orb'?0:r.q?.at??0))
  const price=(n:number,unit='E')=>(Number(n.toFixed(3))||n)+' '+unit
  return <section className="filterToolbar lootPrices">
    <div>
      <label><input type="checkbox" checked={prefs.prices} onChange={e=>change({prices:e.target.checked})}/>poecurrency.top 全分类</label>
      <small>{market.region.league} · {market.priceStatus||(latest?filter.prices.size+' 项参考价 · 最近 '+beijing(latest)+' 北京时间':'暂无有效行情')}
        {filter.plan.minStack>0?' · 满堆低于 '+filter.plan.minStack+' E 隐藏':' · 已关闭低价隐藏'}</small>
    </div>
    <small>橙框表示报价已过期，背景和地图图标按最后买入价分档，过期价不触发低价隐藏。点击一行可模拟掉落数量。导出文件不会自行刷新。</small>
    <div>
      <input type="search" placeholder="搜索物品或分类，如血脉辅助宝石" aria-label="搜索材料行情" value={term} onChange={e=>search(e.target.value)}/>
      <div className="filterSwitch" role="group" aria-label="行情掉落样式">
        <button aria-pressed={!full} onClick={()=>previewFull(false)}>单件预览</button>
        <button aria-pressed={full} onClick={()=>previewFull(true)}>满堆预览</button>
      </div>
      <small>{shown.length} 项</small>
    </div>
    <div className="uniqueRows">
      {shown.map(({en,name,category,cap,q})=>{
        const old=filter.expired.get(en),book=old??q
        const amount=old?.raw??q?.buy,unit=old?.unit.toUpperCase()??'E'
        const d:Drop={en,name,rarity:'普通',stack:cap>1?(full?cap:1):undefined}
        const {rule}=inspectDrop(filter,d)
        return <button key={en} onClick={()=>simulate(d)}>
          <DropLabel rule={rule} drop={d}/><span>{old&&<span className="expiredQuote">过期</span>}{category} · {amount?price(amount,unit)+(cap>1?' × '+cap+' = '+price(stackValue(amount,cap),unit):' / 件'):'暂无估价'}</span>
          <small>{book?materialBook(book)+' · '+beijing(book.at):''}{rule.style?.sound&&filter.sound?' · 音效 '+rule.style.sound:''}{!old&&q&&!rule.hide&&(q.active===false||stackValue(q.buy,cap)<filter.plan.minStack)?' · 报价待核实':''}</small>
        </button>
      })}
      {!shown.length&&<small>没有匹配的物品</small>}
    </div>
  </section>
}
