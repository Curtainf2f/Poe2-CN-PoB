import type {Item} from './equipment'
import {modStatus} from './parser'
import {active,bondedActive,resolve} from './passives'
import {ingredients,recipes} from './anointments'
import {treeFor} from './weaponTrees'
import type {Plan} from './plans'

function Anointment({plan,raw,ids}:{plan:Plan,raw:string,ids:number[]}){
  const mode=plan.skills?.mode??1,route=treeFor(plan,mode)
  return <div className="stat anointment">
    <span>{raw}</span>
    {ids.length>1&&<em>天赋重名，未计入。请在名称后加上对应的 #编号。</em>}
    {ids.map(id=>{
      const {passive,conflict}=recipes.get(id)!
      const duplicate=!conflict&&route.ids.includes(passive)&&active(route,passive,mode)
      return <div key={id}>
        <small>#{id} · {ingredients(id)}</small>
        {(conflict??resolve(route,passive).stats).map((line,i)=><div key={i}>{line}</div>)}
        {conflict?<em>与本地天赋树版本冲突，未计入。</em>:duplicate&&<small>本组已点亮，效果不叠加。</small>}
      </div>
    })}
  </div>
}

export function Card({item,plan,compact=false}:{item:Item,plan:Plan,compact?:boolean}) {
  const bonded=bondedActive(plan.route,plan.skills?.mode??1)
  const {physicalDamage: damage, flask} = item
  const metrics = {
    '物品等级':item.itemLevel, '需求等级':item.requiredLevel, ...item.defences, ...item.panel,
    '品质':item.quality==null?null:item.quality+'%',
    ...Object.fromEntries(Object.entries(item.requirements).map(([k,v])=>['需求'+k,v])),
    ...Object.fromEntries(Object.entries(item.damage).filter(([k])=>k!=='物理').map(([k,d])=>[k+'伤害',d.min+'–'+d.max])),
    '待分辨元素':item.unknownElements.map(d=>d.min+'–'+d.max).join('、')||null,
    '物理伤害':damage && damage.min+'–'+damage.max+(damage.augmented?' ↑':''),
    '暴击率':item.criticalChance!=null ? item.criticalChance.toFixed(2)+'%' : null,
    '每秒攻击次数':item.attacksPerSecond, '获得技能':item.skills.join('、') || null,
    '回复生命':flask?.life, '回复魔力':flask?.mana, '持续秒数':flask?.seconds, '当前充能':flask?.charges,
    '充能上限':flask?.capacity, '每次消耗':flask?.cost
  }
  const stats = item.mods.flatMap(m => m.stats.filter(s=>modStatus(m,s.raw)!=='bonded'))
  const count = stats.filter(s => s.statId).length
  const pending = stats.length - count + item.unmatched.length + item.mods.filter(m => !m.stats.length).length

  return <>
      <article className={item.rarity==='传奇'?'unique':item.rarity==='魔法'?'magic':item.rarity==='普通'?'normal':''}>
        <small>{[item.rarity,item.category].filter(Boolean).join('　/　') || '未识别装备类型'}</small>
        <h3>{item.name || item.base || '名称未知'}</h3>{item.name && item.base}
        <div className="metrics">{Object.entries(metrics).filter(([,v])=>v!=null).map(([k,v])=><div key={k}>{k}<strong>{v ?? '—'}</strong></div>)}</div>
        {damage?.augmented && <small>↑ 面板已增强，附加伤害无需重复相加</small>}
        {flask?.description && <small>{flask.description}</small>}
      </article>
      {item.simulation&&<details className="simInfo">
        <summary>模拟装备 · {item.simulation.review?'需复核':item.simulation.status==='pending'?'待确认':'已通过已知规则'}</summary>
        {item.simulation.review&&<em>{item.simulation.review}</em>}
        {item.simulation.notes.map(n=><div key={n}>{n}</div>)}
        {item.simulation.draft.sampleMatch&&<div>等阶和数值区间来自匹配的本地实物样本。</div>}
        <small>数据版本 {item.simulation.version}</small>
        {item.simulation.draft.sourceRaw&&<details><summary>复制时的实物原文</summary><pre>{item.simulation.draft.sourceRaw}</pre></details>}
      </details>}
      {!compact&&<nav><h2>词缀明细</h2><small>已识别 {count} 条属性</small>{pending>0 && <em>待确认 {pending} 项</em>}</nav>}
      {item.mods.map((m,i)=><div className="mod" key={i}>
        <div className="line"><b className={m.type}>{m.fractured&&'破碎'}{m.stats.some(s=>s.anointments)?'涂油':({prefix:'前缀',suffix:'后缀',implicit:'基底',explicit:'显式词缀',unique:'传奇属性',rune:'镶嵌符文',enchant:'强化',other:'其他'})[m.type]} {m.tier && 'T'+m.tier}</b>
        {m.type==='implicit' ? '固有属性' : m.type==='other' ? (m.header.includes('utilityMods')?'使用效果':/veiledMods/i.test(m.header)?'渎灵词缀':m.header) : m.name}<small>{m.tags.join(' · ')}</small></div>
        {!m.stats.length && <em>缺少属性描述</em>}
        {m.stats.map((s,j)=>{
          const status=modStatus(m,s.raw)
          if(status==='bonded')return <div className="stat" key={j}><span>{s.raw}</span><small title="需要萨满升华天赋「众神之智」">{bonded?'羁绊已激活':'羁绊未激活'}</small></div>
          if(status)return <div className="stat" key={j}><em title={s.raw}>导入数据缺少{status==='hiddenPrefix'?'前':'后'}缀详情</em></div>
          if(s.anointments)return <Anointment key={j} plan={plan} raw={s.raw} ids={s.anointments}/>
          return <div className="stat" key={j}>{s.unit==='text'?<span>{s.raw}</span>:s.statId ? <>
          <span>{s.label}</span>{s.low && s.high ? <>
            <small>{[s.low,s.high].map(r=>r.min==null?'—':r.min+'–'+r.max).join(' / ')}</small>
            <strong>{s.low.value} – {s.high.value}</strong></> : <><small>{s.min!=null && s.min+' – '+s.max}</small><strong>{(s.value??0)>0 && '+'}{s.value}{s.unit==='percent' && '%'}</strong></>}
        </> : <em>未识别　{s.raw}</em>}</div>})}
      </div>)}
      {!!item.flavour.length&&<div className="mod flavour">{item.flavour.join('\n')}</div>}
      {!!item.unmatched.length && <div className="mod"><em>未识别文本</em><pre>{item.unmatched.join('\n')}</pre></div>}

  </>
}
