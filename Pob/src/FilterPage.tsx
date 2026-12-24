import {usePreferences} from './usePreferences'
import {useContext,useEffect,useMemo,useState} from 'react'
import {Scenario} from './BattlePanel'
import {baseSummary,byEnglish,filterBases,filterBuild,requirement,type FilterBase} from './filterBuild'
import {baseDrop,effectivePreset,generateFilter,inspectDrop,rarities,replayItem,samples,settings,strategies,
  type Drop,type Filter,type FilterSettings,type Rarity} from './itemFilter'
import type {Library} from './plans'
import {useGearCalculation} from './useGearCalculation'
import './filter.css'
import {UniquePanel,useUniqueMarket} from './UniquePanel'
import {WhitePanel,useWhiteExport} from './WhitePanel'
import {FilterOptions,PriceOptions,SetOptions,ValueTargets} from './FilterOptions'

const tabs=['模拟掉落','装备库回放','规则文件'] as const
type Tab=typeof tabs[number]
const gradeNames:Record<string,string>={'基底优先':'宽松','保留黄装':'标准','只留好底':'严格'}
function gradeName(strategy:string){
  return gradeNames[strategy]??strategy
}
function download(filter:Filter){
  const href=URL.createObjectURL(new Blob([filter.text],{type:'text/plain;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=href
  a.download='PoB-CN-'+filter.preset+'-'+gradeName(filter.strategy)+'-'+(filter.plan.replace?'换装':'价值')+'-'+new Date().toISOString().replace(/\D/g,'')+'.filter'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(href),30000)
}

function Level({label,value,placeholder,onChange,max=100,min=1}:{label:string,value?:number,placeholder?:string,onChange:(v?:number)=>void,max?:number,min?:number}){
  return <label>{label}<input type="number" min={min} max={max} value={value??''} placeholder={placeholder}
    onChange={e=>{
      const n=e.currentTarget.valueAsNumber
      onChange(Number.isFinite(n)?Math.max(min,Math.min(max,Math.round(n))):undefined)
    }}/></label>
}
function description(d:Drop){
  return [d.rarity,d.level!=null&&'物等 '+d.level,d.gemLevel&&d.gemLevel+' 级',d.waystone&&'T'+d.waystone,
    d.stack&&'× '+d.stack,d.quality&&'品质 '+d.quality+'%',d.sockets&&d.sockets+' 孔',d.tier&&d.tier+' 阶'].filter(Boolean).join(' · ')
}

function DropLabel({filter,drop}:{filter:Filter,drop:Drop}){
  const {rule:{style,hide}}=inspectDrop(filter,drop)
  const color={普通:'#d6d6d6',魔法:'#9898ff',稀有:'#ffff77',传奇:'#e68d55'}[drop.rarity]
  return <span className="dropLabel" style={style?{
    color:'rgb('+style.text+')',background:'rgb('+style.bg+')',borderColor:'rgb('+style.border+')',fontSize:style.size*.4
  }:{color}}>{hide?'隐藏 · ':''}{drop.name}</span>
}

function Preview({filter,library,selected,select,level,watch,replay}:{
  filter:Filter,library:Library,selected?:Drop,select:(d:Drop)=>void,level:number,watch:(b:FilterBase)=>void,replay:boolean
}){
  const simulated=useMemo(()=>samples(filter,level),[filter,level])
  const inventory=useMemo(()=>replay?library.items.map(replayItem):[],[replay,library.items])
  const unknown=inventory.flatMap((d,i)=>d?[]:['#'+(i+1)+' '+(library.items[i].base||library.items[i].name)])
  const drops=replay?inventory:simulated
  const [onlyHidden,showHidden]=useState(false)
  const known=drops.filter((d):d is Drop=>!!d)
  const rules=known.map(d=>inspectDrop(filter,d).rule)
  const count=rules.filter(r=>r.style).length,hidden=rules.filter(r=>r.hide).length
  const focus=selected??known.find(d=>d.rarity==='稀有')??known[0]
  const base=focus?.en?byEnglish.get(focus.en):undefined
  const hit=focus&&inspectDrop(filter,focus)
  return <>
    <div className="dropStats">
      <span><strong>{count}</strong> 高亮</span><span>{known.length-count-hidden} 原样</span>
      <label><input type="checkbox" checked={onlyHidden} onChange={e=>{showHidden(e.target.checked)
        const first=known.find((_,i)=>rules[i].hide);if(first&&e.target.checked)select(first)}}/>{hidden} 隐藏 · 只看隐藏</label>
      <small>{replay?'按库内原物等回放':'点选标签查看命中原因'}</small>
    </div>
    <div className="dropField">
      {drops.map((d,i)=>d&&(!onlyHidden||inspectDrop(filter,d).rule.hide)&&<button key={i} onClick={()=>select(d)} title={inspectDrop(filter,d).rule.name}
        aria-pressed={d.en===focus?.en&&d.name===focus?.name&&description(d)===description(focus)}>
        <DropLabel drop={d} filter={filter}/>
        <small>{replay?'#'+(i+1)+' · ':''}{description(d)}</small>
      </button>)}
      {!known.length&&<small>暂无可回放的装备，请切回模拟掉落。</small>}
      {onlyHidden&&!!known.length&&!hidden&&<small>本组样本均显示</small>}
    </div>
    {replay&&!!unknown.length&&<details><summary>{unknown.length} 件未能唯一识别，未计入统计</summary>{unknown.join('、')}</details>}
    {hit&&<div className="dropInspect">
      <div className="filterLine">
        <DropLabel drop={focus} filter={filter}/>
        {base&&<>
          <select aria-label="模拟稀有度" value={focus.rarity} onChange={e=>select({...focus,rarity:e.target.value as Rarity})}>
            {rarities.map(r=><option key={r}>{r}</option>)}
          </select>
          <Level label="模拟物等" value={focus.level} onChange={n=>select({...focus,level:n})}/>
          <button onClick={()=>watch(base)}>{filter.watched.includes(base)?'取消关注':'＋ 关注'}</button>
        </>}
        {focus.en?.match(/^Uncut (Skill|Spirit) Gem/)&&<Level label="宝石等级" value={focus.gemLevel} max={20} onChange={gemLevel=>select({...focus,gemLevel})}/>}
        {focus.cls==='Waystones'&&<>
          <Level label="引路石阶级" value={focus.waystone} max={16} onChange={waystone=>select({...focus,waystone})}/>
          <Level label="区域等级" value={focus.area} onChange={area=>select({...focus,area})}/>
          <label><input type="checkbox" checked={!!focus.enchanted} onChange={e=>select({...focus,enchanted:e.target.checked})}/>附魔</label>
        </>}
        {(focus.stack!=null||focus.cls==='Stackable Currency'||focus.en&&filter.prices.has(focus.en))&&
          <Level label="堆叠数量" value={focus.stack??1} max={50000} onChange={stack=>select({...focus,stack:stack??1})}/>}
      </div>
      {base&&<div className="dropProperties">
        <Level label="品质 %" min={0} max={50} value={focus.quality} onChange={quality=>select({...focus,quality})}/>
        <Level label="插槽" min={0} max={6} value={focus.sockets} onChange={sockets=>select({...focus,sockets})}/>
        <Level label="未鉴定阶级" max={5} value={focus.tier} onChange={tier=>select({...focus,tier})}/>
        <label><input type="checkbox" checked={!!focus.twice} onChange={e=>select({...focus,twice:e.target.checked})}/>双重腐化</label>
      </div>}
      <div className="dropResult" aria-live="polite">
        <strong>#{hit.index+1} {hit.rule.name}</strong>　{hit.reason}
        {hit.rule.style?.sound&&filter.sound&&<small> · 提示音 {hit.rule.style.sound}</small>}
      </div>
      {base&&<small>{base.en} · {base.category} · 需求 {requirement(base)}</small>}
      {base&&baseSummary(base)&&<small>{baseSummary(base)}</small>}
      {hit.threshold?.tier&&<small>基底要求物等 ≥ {hit.threshold.minLevel} · {hit.threshold.tier.source}
        {hit.threshold.tier.affixes.length>0&&<> · 物等 {hit.threshold.tier.level} 解锁最高阶 · {hit.threshold.tier.affixes.join('、')}</>}
      </small>}
      {hit.misses.map(s=><em key={s}>{s}</em>)}
      {!!hit.also.length&&<small>首条命中生效，后续跳过 {hit.also.map(i=>'#'+(i+1)+' '+filter.rules[i].name).join('、')}</small>}
      <details><summary>查看命中规则</summary><pre>{filter.blocks[hit.index]}</pre></details>
    </div>}
  </>
}

export function FilterPage({library}:{library:Library}){
  const {planKey,group,combo,choice}=useContext(Scenario)
  const key='pob.cn.filter.1.'+planKey
  const {plan:saved,changePlan,home}=usePreferences()
  const [prefs,set]=useState(()=>saved.filter??settings())
  const market=useUniqueMarket(prefs.unique,prefs.prices,prefs.white.enabled)
  const white=useWhiteExport(market,prefs.white)
  const [initialWatch]=useState(prefs.watch)
  const [failed,fail]=useState(false)
  const [query,search]=useState('')
  const [selected,select]=useState<Drop>()
  const [tab,open]=useState<Tab>('模拟掉落')
  const build=useMemo(()=>filterBuild(library,group,combo,choice,prefs.upgrade),[library,group,combo,choice,prefs.upgrade])
  const endgame=effectivePreset(build,prefs.preset)==='成型'
  const replace=endgame?prefs.replaceMaps:prefs.replaceCampaign
  // Precompute the initial batch off the UI thread. A newly pinned base only
  // needs its own cached trial, without rerunning the whole list.
  const inputs=useMemo(()=>({library,...build.tierSetup,bases:[...new Set([
    ...(replace?build.suggestions.map(s=>s.base):[]),...initialWatch.map(en=>byEnglish.get(en)!)
  ])]}),[build,library,initialWatch,replace])
  const needsTiers=endgame&&inputs.bases.length>0
  const prepared=useGearCalculation('filterTiers',inputs,needsTiers)
  const makeFilter=(now:number,data=white.snapshot)=>{
    if(needsTiers&&!prepared)return
    const levels=prepared?.value
    return generateFilter(levels?{...build,tierFor:b=>levels.has(b.en)?levels.get(b.en):build.tierFor(b)}:build,
      {...prefs,unique:{...prefs.unique,enabled:market.enabled}},{...data,now})
  }
  const filter=useMemo(()=>makeFilter(Date.now()),[endgame,prepared,build,prefs,white.snapshot,market.enabled])
  const plan=filter&&market.valid?JSON.stringify({
    league:market.region.league,unique:(prefs.unique.automatic||market.enabled)&&!market.paused,
    uniqueStopBelow:prefs.unique.stopBelow,stopBelow:prefs.white.stopBelow,hours:prefs.white.cacheHours,targets:filter.candidates.map(t=>[t.base.name,t.minLevel,t.watched])
  }):''
  useEffect(()=>market.configure(plan),[plan,market.configure])
  if(!filter)return <div className="loot"><section className="filterToolbar" role="status">正在试算各基底的最高阶有效词缀…</section></div>
  const {preset,minLevel,watched}=filter
  const level=build.level??1
  function change(patch:Partial<FilterSettings>){
    white.cancel()
    const next=settings({...prefs,...patch})
    if(!patch.upgrade)next.upgrade=prefs.upgrade
    set(next)
    changePlan({filter:next})
    if(home)try{localStorage.setItem(key,JSON.stringify(next));fail(false)}catch{fail(true)}
  }
  function toggle(list:'skip'|'watch',base:FilterBase){
    const before=prefs[list]
    change({[list]:before.includes(base.en)?before.filter(s=>s!==base.en):[...before,base.en]})
  }
  function test(base:FilterBase){
    select(baseDrop(base,'稀有',Math.max(level,base.level,filter?.thresholds.get(base.en)?.minLevel??1)))
    open('模拟掉落')
  }
  const terms=query.trim().toLowerCase().split(/\s+/)
  const matches=query.trim()?filterBases.filter(b=>terms.every(t=>
    [b.name,b.en,b.category,b.category==='护甲'?'胸甲':'',b.kind].join(' ').toLowerCase().includes(t))):[]
  const suggestions=filter.suggestions
  return <div className="loot">
    <section className="filterToolbar">
      <div className="filterLine">
        <div className="filterSwitch">
          {(['自动','开荒','成型'] as const).map(p=><button key={p} aria-pressed={prefs.preset===p}
            onClick={()=>change({preset:p})}>{p==='自动'?'自动 · '+(build.endgame?'成型':'开荒'):p}</button>)}
        </div>
        <Level label={replace?'BD 最低物等':'关注物等'} value={prefs.minLevel} placeholder={preset==='开荒'?String(minLevel):'按基底'} onChange={minLevel=>change({minLevel})}/>
        <label><input type="checkbox" checked={prefs.sound} onChange={e=>change({sound:e.target.checked})}/>重点提示音</label>
        <button className="filterReset" onClick={()=>{change(settings());search('');select(undefined)}}>恢复默认</button>
        <label className="lootMaster"><input type="checkbox" aria-label="自动换装" checked={replace}
          onChange={e=>{change(endgame?{replaceMaps:e.target.checked}:{replaceCampaign:e.target.checked});select(undefined)}}/>
          换装推荐 <span>{replace?'开启':'只看价值'}</span></label>
        <button className="primary" disabled={market.exporting}
          onClick={()=>download(makeFilter(Date.now())!)}>
          {market.exporting?'白底查价中…':'导出'+gradeName(filter.strategy)+' .filter'}</button>
      </div>
      <FilterOptions filter={filter} prefs={prefs} change={change} build={build}/>
      <div className="filterStrategy">
        <label>装备过滤档位<select value={prefs.strategy} onChange={e=>change({strategy:e.target.value as FilterSettings['strategy']})}>
          {strategies.map(s=><option key={s} value={s}>{s==='自动'?'自动 · '+gradeName(filter.strategy):s==='基底优先'?'宽松 · 装备全显':gradeNames[s]?gradeName(s)+' · '+s:s}</option>)}
        </select></label>
        <small>{build.level?build.level+' 级 · ':''}{build.stage} · {prefs.strategy==='自动'&&!endgame&&
          (build.pastStart?'按稀有或传奇穿戴情况筛选，双持和双戒需两件都达标。':'起步阶段保留白蓝装备。')}
          {filter.strategy==='只留好底'?(replace?'白、蓝、黄装保留达标的推荐、关注与热门做装底材。':'只看价值，保留热门做装白底和手动关注。'):filter.hiddenGroups.length===0?'武器、防具和首饰全部可见。':filter.keepGroups.length?
            '隐藏白蓝装备的部位有 '+filter.hiddenGroups.join('、')+'。':'隐藏武器、副手、防具、首饰和腰带的白装与蓝装。'}
          {!!filter.hiddenGroups.length&&'超品质、额外插槽、高阶未鉴定和特殊底子优先保留。'}</small>
      </div>
      <details><summary>过滤范围与例外</summary>
      <small>{preset==='开荒'?filter.strategy==='只留好底'?'开荒手动关注忽略物等。':'开荒额外标记稀有装备，手动关注忽略物等。':'成型只标记能出最高阶有效词缀的换装基底。手动关注同样受限，手填物等只能提高门槛。'}
        {endgame&&filter.strategy==='基底优先'&&<em> 宽松档会显示所有白、蓝、黄装。只想看达标基底时请选择严格档。</em>}
        {replace&&filter.preferBases&&'达标的推荐基底优先显示，包含白装和蓝装。'}
        {!!filter.hiddenCurrency.length&&'隐藏'+filter.hiddenCurrency.map(c=>c.name).join('、')+'。'}
        {filter.supplyNote}换药后请重新导出。传奇和通货不受物等限制。
        {preset==='开荒'&&build.level&&minLevel>build.level&&<em> 最低物等高于角色等级，可能错过当前区域的推荐提示。</em>}
      </small>
      {preset==='成型'&&<small>
        按 PoE2DB 常规前后缀，取当前方案有正收益或能补穿戴属性缺口的词缀中，最高阶所需物等的最大值。
        已规划具体词缀的模拟装备按目标词缀计算。无法判断收益时按同类最高物等估计。药剂、咒符另行处理。
        点选推荐基底可查对应的词缀。达到物等只表示有机会产出。
      </small>}
      </details>
      {failed&&<em>当前设置未能保存到浏览器。</em>}
    </section>
    <WhitePanel market={market} filter={filter} prefs={prefs.white} change={patch=>change({white:{...prefs.white,...patch}})}
      job={white} supplement={()=>white.run(filter.candidates,data=>download(makeFilter(Date.now(),data)!))} skip={()=>{white.cancel();download(makeFilter(Date.now())!)}} simulate={drop=>{select(drop);open('模拟掉落')}}/>
    <PriceOptions filter={filter} prefs={prefs} change={change} market={market} simulate={drop=>{select(drop);open('模拟掉落')}}/>
    <UniquePanel prefs={{...prefs.unique,enabled:market.enabled}} change={patch=>change({unique:{...prefs.unique,...patch}})}
      market={market} grades={filter.grades} simulate={base=>{select(baseDrop(base,'传奇',level));open('模拟掉落')}}/>
    <div className="filterGrid">
      <section className="filterTargets">
        <nav><h2>{replace?'当前 BD':'只看价值'}</h2><small>{build.level?build.level+' 级':'等级未设'} · {build.stage==='未设置'?'剧情未设':build.stage} · {replace?'武器组 '+build.mode:'自动换装已关'}</small></nav>
        <div className="filterProfile">
          {replace?<><SetOptions build={build} prefs={prefs} change={change}/>
          <small>力量 {build.attrs.str}　敏捷 {build.attrs.dex}　智慧 {build.attrs.int}</small>
          <div className="filterResists">{build.resistances.map(r=><span key={r.element} title={'差 '+r.gap+'%'}>{r.element} {r.value}%</span>)}</div>
          {build.notes.map(s=><small key={s}>{s}</small>)}</>:<>
            <strong>不按当前装备寻找替换</strong>
            <small>所有武器组、防具、属性与抗性缺口、模拟目标均暂停推荐。开启换装推荐可恢复原设置。开荒、成型分别记忆。</small>
          </>}
        </div>
        <div className="filterSearch">
          <div className="filterLine"><h2>手动关注 · {watched.length}</h2><small>{preset==='开荒'?'忽略物等门槛':'装备基底按最高阶词缀筛选'}</small></div>
          <input type="search" placeholder="搜索基底，如黄玉戒指、单手剑、Wand" aria-label="搜索关注基底"
            value={query} onChange={e=>search(e.target.value)}/>
          {query.trim()&&<div className="filterMatches">
            {!matches.length&&<small>目录中没有匹配的基底，请换用类别或英文名。</small>}
            {matches.map(b=><div className="filterLine" key={b.en}>
              <button className="filterName" onClick={()=>test(b)}>{b.name}<small>{b.en} · {requirement(b)}</small>
                {baseSummary(b)&&<small>{baseSummary(b)}</small>}</button>
              <button aria-pressed={watched.includes(b)} onClick={()=>toggle('watch',b)}>{watched.includes(b)?'取消关注':'＋ 关注'}</button>
            </div>)}
          </div>}
          {!!watched.length&&<div className="filterPins">{watched.map(b=><button title={b.en} key={b.en} onClick={()=>toggle('watch',b)}>
            {b.name}{filter.thresholds.get(b.en)?.tier&&' · 物等 ≥ '+filter.thresholds.get(b.en)!.minLevel} ×</button>)}</div>}
        </div>
        {replace?<><nav><h2>自动推荐 · {filter.targets.length}</h2><small>点名称模拟，取消勾选可移除推荐</small></nav>
        <small>同类攻击武器优先基础总秒伤，同型防具按各项基础防御占同类最高值的比例之和排序。白装面板未计品质、词缀、暴击收益和装填耗时。</small>
        <div className="filterList">
          {suggestions.map(({base:b,reason})=><div className="filterLine" key={b.en}>
            <input type="checkbox" aria-label={'推荐'+b.name} disabled={watched.includes(b)}
              checked={watched.includes(b)||!prefs.skip.includes(b.en)} onChange={()=>toggle('skip',b)}/>
            <button className="filterName" title={b.en+' · '+requirement(b)} onClick={()=>test(b)}>
              {b.name} <small>{reason}</small>
            </button>
            <small>{watched.includes(b)?'已关注':filter.thresholds.get(b.en)?.tier?'物等 ≥ '+filter.thresholds.get(b.en)!.minLevel:'需求 '+b.level+' 级'}</small>
          </div>)}
          {!suggestions.length&&<div className="filterEmpty">暂无自动推荐。请切换到已配置的方案，或搜索上方基底手动关注。</div>}
        </div></>:<ValueTargets filter={filter} simulate={drop=>{select(drop);open('模拟掉落')}}/>}
      </section>
      <section className="filterPreview">
        <nav><h2>掉落预览</h2>
          <div className="filterSwitch">{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{open(t);select(undefined)}}>{t}</button>)}</div>
        </nav>
        {tab==='规则文件'?<pre className="filterCode">{filter.text}</pre>:
          <Preview filter={filter} library={library} level={level} replay={tab==='装备库回放'} selected={selected} select={select} watch={b=>toggle('watch',b)}/>}
        <footer>
          <div>只按掉落时可见的信息判断。移除推荐后，稀有装备仍可能命中通用规则。鉴定后请到「装备评估」核对收益。</div>
          <details><summary>如何加载过滤器</summary>
            导出后，从游戏设置中的物品过滤器入口打开目录，将新文件放入目录，刷新并选中它。请保留旧文件，若加载报错可切回。
            <div>基底采用英文内部名，国服加载效果待实测。过滤设置随各自方案保存。</div>
          </details>
        </footer>
      </section>
    </div>
  </div>
}
