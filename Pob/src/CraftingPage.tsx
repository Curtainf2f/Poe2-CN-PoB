import {useMemo,useState} from 'react'
import {parseItems} from './parser'
import type {Item} from './equipment'
import {craftKeyword,planCraft,type CraftOptions,type CraftRoute} from './crafting'
import {craftPrices,sourceOf,startingBases,whiteCraftRaw,type CraftMod,type CraftPrices} from './craftingData'
import {filterPricePath,type FilterPrices} from './filterPrices'
import {rateLeague} from './tradeRates'
import {localService} from './runtime'
import examples from './craftExamples.txt?raw'
import './crafting.css'

type Props={items:Item[],raw:string,change:(v:string)=>void,evaluate:(item:Item)=>void}
const costLabel=(n?:number)=>n==null?'待查价':Number(n.toFixed(4))+' E'
const nameOf=(item:Item)=>item.base||item.name||'未识别'
const modes=['出售','自用'] as const
const tabs=['打造路线','常规词缀','插槽与增幅器','排除原因'] as const
const numeric=(v:string)=>v.trim()&&Number.isFinite(+v)&&+v>=0?+v:undefined

export function CraftingPage({items,raw,change,evaluate}:Props){
  const [index,select]=useState(0)
  const [feed,setFeed]=useState<FilterPrices>()
  const [state,status]=useState('')
  const [manual,edit]=useState<CraftPrices>({})
  const [base,baseName]=useState('')
  const [level,setLevel]=useState('')
  const selected=useMemo(()=>parseItems(raw.replace(/\\(?=\r?$)/gm,'').replace(/^\\(?=-{4,})/gm,'').trim()),[raw])
  const item=selected[index]
  function load(v:string){change(v);select(0)}
  async function refresh(){
    status('正在读取…')
    try{
      const r=await fetch(filterPricePath,{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error'})
      if(!r.ok)throw Error()
      const f:FilterPrices=await r.json()
      if(f.league!==rateLeague)throw Error()
      const count=Object.keys(craftPrices(f).prices).length
      setFeed(f);status('有效材料 '+count+' 种 · '+(f.warning??'仅用 3 小时内的 E 报价'))
    }catch{status('当前无法读取，保留手填价。');setFeed(undefined)}
  }
  return <div className="craftGrid">
    <section className="craftInput">
      <div className="line"><h2>选择底材</h2><button onClick={()=>load(examples)}>载入五件示例</button></div>
      <select aria-label="从装备库选择" value="" onChange={e=>{if(e.target.value)load(items[+e.target.value-1].raw)}}>
        <option value="">从装备库选择…</option>
        {items.map((x,i)=><option key={i} value={i+1}>#{i+1}　{x.name} {x.base}</option>)}
      </select>
      <details><summary>从空白基底开始</summary>
        <label>基底名称<input list="craftBaseNames" value={base} onChange={e=>baseName(e.target.value)} placeholder="例如 沙誓鞋履"/></label>
        <datalist id="craftBaseNames">{startingBases.map(b=><option key={b.en} value={b.name}>{b.category} · 等级 {b.level}</option>)}</datalist>
        <label>物品等级<input type="number" min="1" max="100" value={level} onChange={e=>setLevel(e.target.value)}/></label>
        <button disabled={!startingBases.some(b=>b.name===base)||!Number.isInteger(+level)||+level<1||+level>100}
          onClick={()=>load(whiteCraftRaw(base,+level))}>推演白底</button>
        <small>仅用于推演词缀。穿戴和估价请粘贴实物。</small>
      </details>
      <textarea aria-label="打造装备高级描述" value={raw} onChange={e=>load(e.target.value)} maxLength={100000}
        placeholder="粘贴游戏高级描述，可一次粘贴多件。保留物品等级与前后缀标题。"/>
      <div className="line"><small>已读取 {selected.length} 件</small><button disabled={!raw} onClick={()=>load('')}>清空</button></div>
      <div className="craftItems">{selected.slice(0,20).map((x,i)=><button key={i} aria-pressed={index===i} onClick={()=>select(i)}>
        <span>{nameOf(x)}</span><small>{x.rarity} · {x.itemLevel??'?'}</small></button>)}</div>
      {selected.length>20&&<em>只展示前 20 件，请分批粘贴。</em>}
      <h3>材料成本</h3>
      <small>单位为崇高石 E。展开路线可逐项填价，手填优先。未报价不会按免费计算。</small>
      {localService?<><button disabled={state==='正在读取…'} onClick={refresh}>读取国服普通赛季材料价</button>
        <small role="status">{rateLeague} · {state||'poecurrency.top 买入参考'}</small></>:<small>离线与静态版支持手填材料价。</small>}
    </section>
    {item?<Planner key={index+'-'+item.raw} item={item} evaluate={evaluate} prices={manual} feed={feed} setPrices={edit}/>:
      <section className="craftIntro"><small>国服 PoB　/　装备打造</small><h2>从一个空位开始</h2>
        <div>先确认底材与词缀，再对比材料、可达阶级和失去好词的风险。</div>
        <ol><li>粘贴装备，或从装备评估页转入。</li><li>填写目标与预算，查看不同路线的下一条。</li><li>选择假设结果，逐步比较成品与停手成本。</li></ol>
        <button className="primary" onClick={()=>load(examples)}>用马刀、冠冕、箭袋、袖带和鞋履练习</button>
        <small>只读推演，不会消耗游戏材料或修改角色。</small></section>}
  </div>
}

function Planner({item,evaluate,prices,setPrices,feed}:{item:Item,evaluate:Props['evaluate'],prices:CraftPrices,setPrices:(p:CraftPrices)=>void,feed?:FilterPrices}){
  const [mode,setMode]=useState<typeof modes[number]>('出售')
  const [goal,setGoal]=useState('')
  const [keep,setKeep]=useState('')
  const [amounts,set]=useState({budget:'',sale:'',alternative:''})
  const [tab,choose]=useState<typeof tabs[number]>('打造路线')
  const [query,filter]=useState('')
  const [type,restrict]=useState('')
  const [path,trial]=useState<NonNullable<CraftOptions['path']>>([])
  const market=feed?craftPrices(feed):{prices:{} as CraftPrices,times:{} as Record<string,number>}
  const p=planCraft(item,{mode,goal,keep,prices:{...market.prices,...prices},path,
    budget:numeric(amounts.budget),sale:numeric(amounts.sale),alternative:numeric(amounts.alternative)})
  const b=p.baseInfo,valid=!p.errors.length
  function updatePath(next:typeof path){trial(next);filter('');restrict('');choose('打造路线')}
  const q=query.trim()
  const match=(r:CraftMod)=>[r.name,r.text,r.side,...r.tags,...r.groups].some(t=>t.includes(q)||t.includes(craftKeyword(q)))
  const routes=p.routes.filter(r=>(!type||type===r.category)&&([r.category,r.effect,...r.tools].some(t=>t.includes(q))||r.targets.some(match)))
  function price(t:string){
    const at=market.times[t]
    return <label key={t}><a href={sourceOf(t)} target="_blank" rel="noreferrer">{t} ↗</a>
      <input type="number" min="0" step="any" aria-label={t+'单价'} value={prices[t]??''}
        placeholder={costLabel(market.prices[t]??(t==='崇高石'?1:undefined))}
        onChange={e=>{const next={...prices};if(+e.target.value>0)next[t]=+e.target.value;else delete next[t];setPrices(next)}}/>
      <small>{prices[t]?'手填 E':at?'北京时间 '+new Date(at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):t==='崇高石'?'本位':'缺价'}</small></label>
  }
  function modRow(r:CraftMod,reason?:string,route?:CraftRoute){
    return <div className="craftMod" key={r.kind+r.id}>
      <small>{r.side} {r.tier?'T'+r.tier:''}</small><div>{r.text}<small>{r.side==='插槽'?<a href={sourceOf(r.name)} target="_blank" rel="noreferrer">{r.name} ↗</a>:r.name}
        {' · '}{r.kind==='normal'?'物等':'来源等级'} {r.level}{r.tags.length?' · '+r.tags.join(' / '):''}</small></div>
      {reason?<em>{reason}</em>:route?.preview&&path.length<6?<button onClick={()=>updatePath([...path,{material:route.tools[0],id:r.id}])}>假设命中</button>:null}</div>
  }
  return <div className="craftBody">
    <section>
      <div className="line"><h2>{p.base||'等待识别'}　<small>{p.rarity} · {p.category} · 物等 {p.level||'未知'} · 品质 {p.quality}%</small></h2>
        {(item.rarity!=='普通'||item.requiredLevel!=null)&&<button onClick={()=>evaluate(item)}>原件估价与试穿 →</button>}</div>
      <div className="craftMeta">{b?.kind&&<span>{b.kind}</span>}{b&&<span>基底等级 {b.level} · 力 {b.str} / 敏 {b.dex} / 智 {b.int}</span>}
        {b?.panel&&<span>基础 {Object.entries(b.panel).map(([k,v])=>({ar:'护甲',es:'护盾',ev:'闪避'}[k]??k)+' '+v).join(' / ')}</span>}
        {b?.weapon&&<span>基础攻速 {b.weapon.attacksPerSecond} · 暴击 {b.weapon.criticalChance}%</span>}{p.implicit.join(' · ')}
        <a href={p.source.url} target="_blank" rel="noreferrer">词缀来源 ↗</a></div>
      {!!p.baseImplicit.length&&<small>基底固有参考 · {p.baseImplicit.join(' / ')}</small>}
      {p.errors.map(e=><div className="craftWarn" key={e}>{e}</div>)}
      <div className="craftSides">{(['前缀','后缀'] as const).map(side=><div key={side}>
        <div className="line"><strong>{side}</strong>{valid&&<small>当前空 {p.free[side]}{p.rarity!=='稀有'?'　稀有容量余 '+p.slots[side]:''}</small>}</div>
        {p.current.filter(m=>m.side===side).map((m,i)=><div className="craftStat" key={i}><small>{m.locked?'分裂 · ':m.abyss?'渎灵 · ':''}{m.name} {m.tier?'T'+m.tier:''}</small>{m.text}</div>)}
        {valid&&p.free[side]>0&&<div className="craftSlot">＋ 可增加{side}</div>}
      </div>)}</div>
      {path.length>0&&<div className="craftTrail">假设路径 · 累计 {costLabel(p.stepCost.cost)}
        {p.stages.map((s,i)=><div key={i}>{i+1}. {s}</div>)}
        <button onClick={()=>updatePath(path.slice(0,-1))}>退一步</button> <button onClick={()=>updatePath([])}>回到原件</button></div>}
    </section>
    {valid&&<>
    <section>
      <div className="line"><h2>目标与停手线</h2>{modes.map(v=><button key={v} aria-pressed={mode===v} onClick={()=>setMode(v)}>{v}</button>)}</div>
      <div className="craftFields"><label>目标词缀 · 按优先级<input value={goal} maxLength={256} onChange={e=>setGoal(e.target.value)} placeholder={p.goals.slice(0,3).map(g=>g.label).join('，')}/></label>
        {(['budget','sale','alternative'] as const).map((k,i)=><label key={k}>{['材料预算','裸卖价','成品替代价'][i]} E
          <input type="number" min="0" step="any" placeholder="未填" value={amounts[k]} onChange={e=>set({...amounts,[k]:e.target.value})}/></label>)}</div>
      <label>指定保留词缀 · 用逗号分隔<input value={keep} maxLength={256} onChange={e=>setKeep(e.target.value)} placeholder="例如 暴击，冰抗。会标记可能删掉这些词的路线"/></label>
      <div className="craftDecision"><strong>{p.verdict}</strong>
        {p.next&&<div>候选 · {p.next.tools.join(' + ')}　{costLabel(p.next.cost)}　{p.next.target}<small>{p.next.follow}</small></div>}
        {!!p.protect.length&&<small>优先核对保留　{p.protect.join('、')}</small>}</div>
      {p.notes.map(n=><div className="craftNote" key={n}>{n}</div>)}
      <details open><summary>按稀有容量看常规上限 · 不含特殊词缀</summary>
        {p.goals.map((g,i)=><div key={i} className="craftGoal"><strong>{g.label}</strong><span>{g.best?g.side+' · '+g.best:g.reason}</span>
          {g.next&&<small>物等 {g.next.level} 解锁 {g.next.text}</small>}</div>)}</details>
    </section>
    <section>
      <div className="line">{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{choose(t);filter('');restrict('')}}>{t}</button>)}</div>
      <div className="craftFilters"><input aria-label="搜索打造" placeholder="搜词缀、材料、前后缀" value={query} onChange={e=>filter(e.target.value)}/>
        {tab==='打造路线'&&<select aria-label="路线类别" value={type} onChange={e=>restrict(e.target.value)}><option value="">全部路线</option>
          {[...new Set(p.routes.map(r=>r.category))].map(c=><option key={c}>{c}</option>)}</select>}</div>
      {tab==='打造路线'?<>
        <small>共 {routes.length} 条 · 展开查看材料、风险和候选。假设命中仅演算空位与互斥，不预测结果。</small>
        {routes.map(route=><details className="craftRoute" key={route.tools.join('/')}>
          <summary><span>{route.tools.join(' + ')}</span> <small>{route.category}</small> <strong>{costLabel(route.cost)}</strong> {route.blocked&&route.blocked!=='待核材料价'&&<em>{route.blocked}</em>}</summary>
          <div>{route.effect}</div><div className="craftWarn">{route.risk}</div>
          <div className="craftPrices">{route.tools.map(price)}</div>
          {!!route.count&&<div className="craftRows">{route.targets.map(r=>modRow(r,'',route))}</div>}
        </details>)}</>:tab==='排除原因'?p.excluded.filter(r=>(r.tool+r.reason).includes(q)).map((r,i)=><div className="craftNote" key={i}>{r.tool}　{r.reason}</div>):
        tab==='常规词缀'?p.normalRows.filter(match).map(r=>modRow(r,r.reason)):p.sockets.length?p.sockets.filter(match).map(r=>modRow(r)):<small>无该部位插槽资料。</small>}
    </section></>}
    <small>PoE2DB 简中快照 {p.source.date} · 国服开放情况、特殊条件以客户端为准。外部词缀等级与装备需求等级分开计算。</small>
  </div>
}
