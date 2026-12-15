import {useState} from 'react'
import {Card} from './Card'
import {Icon} from './Icon'
import {Comparison} from './SwapPanel'
import {describe,type Component} from './catalogRules'
import {gearFor,targets,type Item} from './equipment'
import type {Plan} from './plans'
import {bases,candidateIssues,changeTier,context,counts,findBase,limits,maximize,mods,pool,preview,
  rollFor,saveDraft,sourceVersion,switchBase,tierOf,types,validate,valueError,
  type Affix,type Base,type Draft,type Roll,type Value} from './craft'
import './workshop.css'

const categories=[...new Set(bases.map(b=>b.category))]
const sides=['prefix','suffix'] as const
const statusText={checked:'已通过已知规则',pending:'数据不足 · 待确认',conflict:'存在冲突'}
function BaseInfo({base}:{base:Base}){
  const req=base.requirements
  const requirements=[req.level&&'等级 '+req.level,req.str&&'力量 '+req.str,req.dex&&'敏捷 '+req.dex,req.int&&'智慧 '+req.int]
  const panel=Object.entries(base.defences).map(([k,n])=>k+' '+n)
  if(base.weapon) panel.push('物理伤害 '+base.weapon.min+'–'+base.weapon.max,base.weapon.skill)
  if(base.implicit) panel.push(describe(base.implicit))
  return <div className="baseInfo">
    <div>{panel.join('　')}</div>
    <small>{requirements.filter(Boolean).join('　')||'无基础等级需求'}</small>
    <small className="coverage">部分常规词缀 · 物等和等阶参考社区数据</small>
  </div>
}
function NumberField({label,range,value,unit,update}:{
  label:string,range:Component['values'][number],value:Value,unit:string,update:(n:Value)=>void
}){
  const {min,max,step}=range
  const suffix=unit==='percent'?'%':''
  const error=valueError(value,range)
  return <div className="numberField">
    <div className="fieldLabel">{label}<small>{min===max?'固定值':min+' – '+max}{suffix}</small></div>
    {min===max?<strong>{min}{suffix}</strong>:<>
      <input aria-label={label+'滑块'} type="range" min={min} max={max} step={step}
        value={Number.isFinite(value)?value!:min} onChange={e=>update(e.target.valueAsNumber)}/>
      <input aria-label={label} type="number" min={min} max={max} step={step} aria-invalid={!!error}
        value={Number.isFinite(value)?value!:''} onChange={e=>update(e.target.value===''?null:e.target.valueAsNumber)}/>
    </>}
    {error&&<span className="loss">{error}</span>}
  </div>
}
function Candidates({draft,replace,choose,stop}:{
  draft:Draft,replace:number|null,choose:(m:Affix)=>void,stop:()=>void
}){
  const {base}=context(draft)
  const [query,search]=useState('')
  const [side,filter]=useState('')
  const keyword=query.trim().toLowerCase()
  const options=pool(base).filter(m=>(!side||m.type===side) &&
    [m.name,m.group,...m.tags,...m.components.flatMap(c=>[c.label,c.template,c.statId])].join(' ').toLowerCase().includes(keyword))
    .sort((a,b)=>a.type.localeCompare(b.type)||b.minLevel-a.minLevel)
  const available=options.filter(m=>!candidateIssues(draft,m).length)
  const groups=[...new Set(available.map(m=>m.group))]
  const blocked=options.filter(m=>!available.includes(m))
  const [selection,pick]=useState<Record<string,string>>({})
  return <>
    <div className="browse">
      <div className="line"><h2>候选词缀</h2><small>{groups.length} 组 · {available.length} 阶</small></div>
      {replace!==null && <div className="replaceHint">替换「{mods.get(draft.rolls[replace].id)!.name}」
        <button onClick={stop}>退出替换</button></div>}
      <input type="search" aria-label="搜索词缀" value={query} placeholder="搜索名称、属性或标签" onChange={e=>search(e.target.value)}/>
      <div className="segments">{['',...sides].map(s=><button key={s} aria-pressed={s===side}
        onClick={()=>filter(s)}>{s==='prefix'?'前缀':s==='suffix'?'后缀':'全部'}</button>)}</div>
    </div>
    <div className="candidates">
      {groups.map(group=>{
        const family=available.filter(m=>m.group===group)
        const mod=family.find(m=>m.id===selection[group])??family[0]
        const used=draft.rolls.some((r,i)=>r.group===group&&i!==replace)
        return <div className="candidate" key={group}>
          <div className="line"><b className={mod.type}>{types[mod.type]}</b>
            <select aria-label={mod.components[0].label+'候选等阶'} value={mod.id}
              onChange={e=>pick({...selection,[group]:e.target.value})}>
              {family.map(t=><option key={t.id} value={t.id}>T{tierOf(base,t.id)} {t.name} · 物等 {t.minLevel}</option>)}
            </select>
            <button data-add={mod.id} aria-label={(replace===null?'添加':'替换为')+mod.name}
              onClick={()=>choose(mod)}>{replace===null?'添加':'替换'}</button>
          </div>
          {mod.components.map(c=><div key={c.statId}>{describe(c)}</div>)}
          <small>{mod.tags.join(' · ')}{used&&<em>　已选同组</em>}</small>
        </div>
      })}
      {!groups.length&&<div className="quiet">未找到可选词缀，试试调整物等或筛选条件。</div>}
      {!!blocked.length&&<details><summary>查看不可选等阶 · {blocked.length}</summary>
        {blocked.map(m=><div className="blocked" key={m.id}>
          {types[m.type]} T{tierOf(base,m.id)} {m.name} · {m.components.map(describe).join('，')}
          <small>{candidateIssues(draft,m).join('、')}</small></div>)}
      </details>}
    </div>
  </>
}

export function Workshop({initial,items,plan,original,cancel,save}:{
  initial:Draft,items:Item[],plan:Plan,original?:Item,cancel:()=>void,save:(it:Item)=>void
}){
  const gear=gearFor(plan)
  const [draft,set]=useState(initial)
  const [replace,mark]=useState<number|null>(null)
  const [againstOriginal,compare]=useState(!!original&&!targets(original).some(s=>gear[s]!==undefined&&items[gear[s]!]===original))
  const {base,locked,canSwitch}=context(draft)
  const check=validate(draft)
  const used=counts(draft)
  const item=preview(draft)
  const options=pool(base)
  const limit=limits[draft.rarity]
  const compareSource=original && againstOriginal && targets(original).some(slot=>targets(item).includes(slot))
  function changeBase(id:string){
    set(switchBase(draft,findBase(id)!));mark(null);compare(false)
  }
  function update(index:number,row:Roll){
    set({...draft,rolls:draft.rolls.map((r,i)=>i===index?row:r)})
  }
  function choose(mod:Affix){
    if(replace===null) set({...draft,rolls:[...draft.rolls,rollFor(base,mod)]})
    else {update(replace,rollFor(base,mod));mark(null)}
  }
  function renderRow(r:Roll,index:number){
    const mod=mods.get(r.id)!
    const family=options.filter(m=>m.group===mod.group)
    const issues=candidateIssues(draft,mod)
    const editable=mod.components.some(c=>c.values.some(v=>v.min!==v.max))
    return <div className={'roll'+(replace===index?' replacing':'')} key={index} data-mod={mod.id}>
      <div className="line">
        <select aria-label={mod.components[0].label+'等阶'} value={r.id} onChange={e=>update(index,changeTier(base,r,mods.get(e.target.value)!))}>
          {!tierOf(base,r.id)&&<option value={r.id}>{mod.name} · 不适用</option>}
          {family.map(t=><option key={t.id} value={t.id} disabled={!!candidateIssues(draft,t).length}>
            T{tierOf(base,t.id)} {t.name} · 物等 {t.minLevel}
          </option>)}
        </select>
        {editable&&<button onClick={()=>update(index,{...r,values:rollFor(base,mod,'max').values})}>取上限</button>}
        <button aria-pressed={replace===index} onClick={()=>mark(replace===index?null:index)}>{replace===index?'取消替换':'替换'}</button>
        <button className="remove" aria-label={'移除'+mod.name} onClick={()=>{
          set({...draft,rolls:draft.rolls.filter((_,i)=>i!==index)});mark(null)
        }}>移除</button>
      </div>
      {issues.map(msg=><span className="loss" key={msg}>{msg}</span>)}
      {mod.components.map((c,j)=>c.values.map((range,k)=><NumberField key={j+'-'+k}
        label={c.label+(c.values.length>1?(k?'上限':'下限'):'')} range={range} value={r.values[j][k]} unit={c.unit}
        update={value=>update(index,{...r,values:r.values.map((v,a)=>a===j?v.map((n,b)=>b===k?value:n):v)})}/>))}
    </div>
  }
  return <main className="workshop">
    <header>
      <div className="brand"><Icon slot={targets(item)[0]}/><div>
          <small>国服 PoB　/　{plan.name}</small>
        <h1>{original?'复制并编辑':'新建目标装备'}</h1>
      </div></div>
      <div className="line"><small>草稿仅供预览，保存后可选择穿戴</small>
        <button onClick={cancel}>取消编辑</button>
        <button className="primary" disabled={!!check.errors.length} onClick={()=>save(saveDraft(draft))}>
          {check.status==='pending'?'保存为待确认':'保存到装备库'}</button>
      </div>
    </header>
    <div className="grid">
      <section className="cataloguePanel">
        <nav><h2>选择基底</h2><small>已收录 {bases.length} 种</small></nav>
        <div className="baseFields">
          <label>类别<select disabled={!canSwitch} value={base.category} onChange={e=>changeBase(bases.find(b=>b.category===e.target.value)!.id)}>
            {categories.map(c=><option key={c}>{c}</option>)}
          </select></label>
          <label>基底<select disabled={!canSwitch} value={base.id} onChange={e=>changeBase(e.target.value)}>
            {bases.filter(b=>b.category===base.category).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
          </select></label>
          <label>物品等级<input type="number" min="1" step="1" value={draft.level??''}
            onChange={e=>set({...draft,level:e.target.value===''?null:e.target.valueAsNumber})}/></label>
          <label>稀有度<select value={draft.rarity} onChange={e=>set({...draft,rarity:e.target.value})}>
            {Object.keys(limits).map(r=><option key={r}>{r}</option>)}
          </select></label>
        </div>
        <BaseInfo base={base}/>
        {!canSwitch&&<small className="lockHint">原件有待确认的属性，已锁定基底。</small>}
        <Candidates draft={draft} replace={replace} choose={choose} stop={()=>mark(null)} key={base.id}/>
      </section>
      <section className="editPanel">
        <nav><h2>目标装备</h2><button onClick={()=>set(maximize(draft))}>全部取上限</button></nav>
        <div className="naming">
          <input aria-label="目标装备名称" maxLength={48} placeholder={'目标 · '+base.name} value={draft.title} onChange={e=>set({...draft,title:e.target.value})}/>
          {original&&<small>复制自 {original.name||original.base} · 原件保留</small>}
          {draft.sampleMatch&&<small>分享记录未列出等阶，已按完整实物样本补充。</small>}
        </div>
        <div className={'check '+check.status} role="status">
          <strong>{statusText[check.status]}</strong>
          {check.errors.map((e,i)=><div key={i}>{e}</div>)}
          {check.notes.map((e,i)=><div key={i}>{e}</div>)}
          {!check.errors.length&&!check.notes.length&&<small>仅检查已收录规则，未验证实际工艺。</small>}
        </div>
        {base.implicit&&draft.implicit!==null&&<div className="implicitEdit">
          <b className="implicit">基底词缀</b>
          <NumberField label={'基底 · '+base.implicit.label} range={base.implicit.values[0]}
            unit={base.implicit.unit} value={draft.implicit} update={v=>set({...draft,implicit:v??NaN})}/>
        </div>}
        {sides.map(side=><div key={side}>
          <div className="sideLabel"><b className={side}>{types[side]}</b>
            <small className={used[side]>limit?'loss':''}>{used[side]} / {limit}</small>
            <div className="pips">{Array.from({length:limit},(_,i)=><i className={i<used[side]?side:''} key={i}/>)}</div>
          </div>
          {draft.rolls.map((r,i)=>mods.get(r.id)!.type===side?renderRow(r,i):null)}
          {!used[side]&&<div className="quiet">{limit===0?'普通装备不可添加'+types[side]:'从候选词缀中添加'+types[side]}</div>}
        </div>)}
        {!!locked.length&&<div className="locked"><em>未匹配的词缀 · 只读</em>
          {locked.map((m,i)=><pre key={i}>{[m.header,...m.stats.map(s=>s.raw)].join('\n')}</pre>)}</div>}
        <footer>切换等阶时保留可变数值。若超出新区间，请拖动滑块或取上限。</footer>
      </section>
      <section className="previewPanel">
        <nav><h2>实时预览</h2><b className="simTag">模拟</b></nav>
        <Card item={item} plan={plan} compact/>
        {original&&targets(original).some(slot=>targets(item).includes(slot))&&
          <div className="segments compareTabs">
            <button aria-pressed={!compareSource} onClick={()=>compare(false)}>对比当前方案</button>
            <button aria-pressed={!!compareSource} onClick={()=>compare(true)}>对比原件</button>
          </div>}
        {check.errors.length?<div className="quiet">修正冲突后显示换装差值</div>:compareSource?
          <Comparison draft original items={[original!,item]} gear={{[targets(item)[0]]:0}} id={1}/>:
          <Comparison draft plan={plan} items={[...items,item]} gear={gear} id={items.length}/>}
        <details className="scope">
          <summary>数据范围与来源</summary>
          <small>{base.english} · {options.length} 条候选等阶<br/>仅收录部分常规词缀。最低物等和等阶参考社区数据，国服版本未确认。未收录不代表游戏内无法出现。基础面板不含品质、插槽及其他局部修正。</small>
          <small>{sourceVersion}</small>
          <a target="_blank" rel="noreferrer" href={'https://poe2db.tw/cn/'+base.pool}>词缀来源</a>
          <a target="_blank" rel="noreferrer" href="https://poe2db.tw/cn/Item_Rarity">稀有度规则</a>
        </details>
      </section>
    </div>
  </main>
}
