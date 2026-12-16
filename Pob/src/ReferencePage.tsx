import {useMemo,useState,type ReactNode} from 'react'
import {specialParts,specialVersion,type Special} from './affixes'
import {equipmentVersion,levelLabel,runeCategories,runeEffects,runes,runeSeries,uniques,type Rune,type UniqueItem} from './equipmentLibrary'
import {at as valueAt,mechanics,partsOf} from './mechanics'
import {DataNotes} from './SkillData'
import {bases,blank,mods,pool,tierOf,type Base,type Draft} from './craft'
import {describe} from './catalogRules'
import {treeFor} from './weaponTrees'
import {inBranch,kinds,node,profession,resolve,type Passive} from './passives'
import {conflict,emptyLoadout,link,skillRequirements,skills,supports,type Loadout,type Skill,type Support} from './gems'
import type {Plan} from './plans'
import {GemIcon,Source,note,weapon} from './SkillPlanner'
import {allowedTables,branches,catalogue,categories,colors,compatible,craftTier,effects,fresh,keyOf,names,
  pageSize,parts,poolNames,searchEntries,sortKeys,unique,unweighted,variants,version,supportValues,
  type Category,type Entry,type Family,type Filter} from './reference'
import './reference.css'

export type Actions={
  plan:Plan,work:(draft:Draft)=>void,locate:(id:number)=>void,
  equipGem:(skills:Loadout,index:number)=>void
}
type Jump=(kind:Category,id:string|number)=>void
const db='https://poe2db.tw/cn/'
const starKey='pob.cn.reference.stars.1'
function readStars():Set<string>{
  try{
    const values=JSON.parse(localStorage.getItem(starKey)??'[]')
    if(Array.isArray(values))return new Set(values.filter(v=>typeof v==='string'))
  }catch{}
  return new Set()
}
const labels={mod:['装备部位','词缀类型'],special:['装备部位','词条来源'],desecrated:['装备部位','来源名称'],rune:['适用部位','增幅器类型'],unique:['装备部位','装备大类'],
  base:['基底类别'],passive:['天赋类型','天赋分支'],skill:['宝石属性','宝石等阶'],support:['宝石属性','宝石等阶']}
function Select({label,options,value,change}:{label:string,options:string[],value:string,change:(s:string)=>void}){
  if(!options.length)return null
  return <label>{label}<select value={value} onChange={e=>change(e.target.value)} aria-label={label}>
    <option value="">全部</option>{options.map(x=><option key={x}>{x}</option>)}</select></label>
}
function Fact({name,children}:{name:string,children:ReactNode}){
  return <div className="refFact"><small>{name}</small><div>{children}</div></div>
}
function External({path,children}:{path:string,children:ReactNode}){
  return <a className="refLink" href={db+path} rel="noreferrer" target="_blank">{children} ↗</a>
}
function Tags({tags}:{tags:string[]}){
  return <div className="refTags">{tags.map(t=><span key={t}>{t}</span>)}</div>
}
function ModDetails({m,q,work}:{m:Family,q:Filter,work:Actions['work']}){
  const list=allowedTables(m,q.first,q.pool,q.editor).filter(t=>t.rows.some(r=>(!q.level||r.level<=+q.level)&&(!q.editor||r.editor)))
  const keys=list.flatMap(t=>t.pools).filter(p=>(!q.first||parts[p]===q.first)&&(!q.pool||p===q.pool))
  const [selected,select]=useState(''),[choice,choose]=useState('')
  const terms=q.query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const match=keys.find(key=>terms.some(s=>s.includes(parts[key])||s.includes(poolNames[key])))??
    list.find(t=>t.rows.some(r=>terms.some(s=>s===r.name||s===r.editor?.toLowerCase())))?.pools[0]??
    list.find(t=>t.rows.some(r=>r.editor))?.pools[0]
  const selectedKey=keys.includes(selected)?selected:keys.includes(match??'')?match!:keys[0]
  const series=list.find(t=>t.pools.includes(selectedKey))!
  const options=bases.filter(b=>b.pool===selectedKey)
  const base=options.find(b=>b.id===choice)??options[0]
  const editable=base&&series.rows.some(r=>r.editor)
  const rows=q.editor?series.rows.filter(r=>r.editor):series.rows
  const preview=rows.find(r=>!q.level||r.level<=+q.level)!
  return <>
    <div className="refEffect"><small>{poolNames[selectedKey]} · {q.level?'物等 '+q.level+' 可选范围示例':'最高物等档'}　{preview.name}</small>{preview.text}</div>
    <Tags tags={[m.type==='prefix'?'前缀':'后缀',...m.tags]}/>
    <Fact name="词缀组">{m.group}</Fact>
    <div className="refControls">
      <label>适用装备<select aria-label="适用装备" value={selectedKey} onChange={e=>select(e.target.value)}>
        {keys.map(p=><option key={p} value={p}>{poolNames[p]}</option>)}</select></label>
      {editable&&<label>做装基底<select aria-label="做装基底" value={base.id} onChange={e=>choose(e.target.value)}>
        {options.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
    </div>
    {unweighted.includes(selectedKey)&&<small className="refCaution">来源未提供正权重，仅供查阅，不代表可以随机获得。</small>}
    <div className="refTable"><table><thead><tr><th>最低物等</th><th>词缀名</th><th>数值范围</th>{editable&&<th>模拟</th>}</tr></thead>
    <tbody>{rows.map((r,i)=>{
      const disabled=!!q.level&&r.level>+q.level
      const mod=r.editor?mods.get(r.editor):undefined
      return <tr key={i} className={disabled?'refLocked':''}>
        <td>{r.level}{disabled&&<small>物等不足</small>}</td><td>{r.name}
          {base&&mod&&<small>T{tierOf(base,mod.id)}</small>}</td><td>{r.text}</td>
        {editable&&<td>{mod?<button disabled={disabled} aria-label={'试做'+r.name} onClick={()=>work(craftTier(base,r,+q.level))}>试做</button>:'—'}</td>}</tr>
    })}</tbody></table></div>
    <small>{editable?'试做会新建一件稀有装备草稿，数值取下限。':'当前部位的这组词缀仅供查询，暂未接入做装。'} 力、敏、智表示基底属性分类。</small>
    <Fact name="参考数据"><External path={selectedKey+'#ModifiersCalc'}>PoE2DB · {poolNames[selectedKey]}</External></Fact>
  </>
}
function SpecialDetails({m,jump}:{m:Special,jump:Jump}){
  const rune=(m.kind==='增幅器'||m.kind==='绑定词缀')&&runes.find(r=>r.name===m.name)
  const gear=m.kind==='传奇'||m.kind==='固有'?uniques.filter(u=>u.name+' '+u.base===m.name):[]
  return <>
    <Tags tags={[m.kind,...unique(m.pools.map(k=>specialParts[k]??parts[k]))]}/>
    {m.kind==='渎灵词缀'&&<small>这里列出渎灵专属词缀。灵魂之井也可能提供普通词缀，可在装备词条库查询。<External path="Abyss">灵魂之井</External></small>}
    {m.name&&<Fact name="来源名称">{m.name}</Fact>}
    {m.group&&<Fact name="词缀组">{m.group}</Fact>}
    {!!m.level&&<Fact name="资料等级">{m.level}</Fact>}
    {rune&&<button className="primary" onClick={()=>jump('rune',rune.id)}>查看{rune.name}的完整效果</button>}
    {!!gear.length&&<div className="refActions">{gear.map(u=><button key={u.id} onClick={()=>jump('unique',u.id)}>
      查看{u.name} · {u.variant??u.base}</button>)}</div>}
    <Fact name="参考数据"><div className="refActions">{m.pools.map(k=>
      <External key={k} path={k}>{specialParts[k]??poolNames[k]}</External>)}</div></Fact>
    <small>特殊词条按来源与原始数值收录，供导入识别和检索。资料等级不代表可制作物等。是否生效请查看当前技能和面板。快照 {specialVersion}。</small>
  </>
}
function RuneDetails({r,q,jump,filter}:{r:Rune,q:Filter,jump:Jump,filter:(q:Filter)=>void}){
  const effects=runeEffects(r,q.first,q.tag)
  const series=runeSeries(r)
  const source=r.id.startsWith('Legacy_of_')&&uniques.find(u=>'Legacy_of_'+u.id===r.id)
  return <>
    <External path={r.id}>PoE2DB · {r.en}</External>
    <Tags tags={[r.type,levelLabel(r.level),r.limit??'',r.bound?'插槽绑定':''].filter(Boolean)}/>
    {series.length>1&&<div className="refActions refSeries">{series.map(s=>
      <button key={s.id} aria-pressed={s===r} disabled={s===r} onClick={()=>
        filter({...fresh('rune'),first:q.first,tag:q.tag,query:s.name,key:keyOf('rune',s.id)})}>{s.name}</button>)}</div>}
    {(q.first||q.tag)&&<div className="refConnect"><span>当前筛选 · {[q.first,q.tag].filter(Boolean).join(' · ')}</span>
      <button onClick={()=>jump('rune',r.id)}>查看全部效果</button></div>}
    {['镶嵌效果','羁绊效果'].map(kind=>{
      const rows=effects.filter(e=>e.kind===kind)
      return !!rows.length&&<div key={kind} className={kind==='羁绊效果'?'refBond':''}>
        <h4>{kind}{kind==='羁绊效果'&&<small> · 需要触发羁绊</small>}</h4>
        <div className="refLines">{rows.map(e=><div key={e.key}>
          <small>{e.targets.join('、')}</small>
          <div>{e.text}</div>
          {e.categories.join()!==e.targets.join()&&<details><summary>适用部位 · {e.categories.length}</summary>{e.categories.join('、')}</details>}
        </div>)}</div>
      </div>
    })}
    {source&&<div className="refActions"><button onClick={()=>jump('unique',source.id)}>关联传奇 · {source.name}</button></div>}
    <small className="refHint">部位按资料词缀池列出，实际镶嵌还需核对插槽与装备限制。未标等级表示来源未列出要求。</small>
  </>
}
function UniqueDetails({u,jump,filter}:{u:UniqueItem,jump:Jump,filter:(q:Filter)=>void}){
  const legacy=runes.find(r=>r.id==='Legacy_of_'+u.id)
  const variants=uniques.filter(row=>row.slug===u.slug)
  const canSocket=runeCategories.has(u.category)
  return <>
    <External path={u.slug}>PoE2DB · {u.en}</External>
    <Tags tags={unique([u.group,u.category,u.base,u.corrupted?'被腐化':''])}/>
    <Fact name="使用需求">{u.requirements??'来源未标注'}</Fact>
    {variants.length>1&&<div className="refActions">{variants.map(v=>
      <button key={v.id} aria-pressed={v===u} disabled={v===u} onClick={()=>jump('unique',v.id)}>{v.variant??v.base}</button>)}</div>}
    {!!u.implicit.length&&<><h4>固有属性与技能</h4><div className="refEffect">{u.implicit.join('\n')}</div></>}
    {!!u.explicit.length&&<><h4>传奇词条</h4><div className="refLines">{u.explicit.map((line,i)=><div key={i}>{line}</div>)}</div></>}
    {u.hidden&&<details className="refExtra" open={!u.explicit.length}><summary>隐藏字段 · {u.hidden.length}</summary>{u.hidden.join('\n')}</details>}
    {u.cultivated&&<details className="refExtra"><summary>独立变体 · Cultivated</summary>
      <small>以下为变体资料，与上方原版词条分开查阅。</small><div>{u.cultivated.join('\n')}</div></details>}
    <div className="refActions">
      {canSocket&&<button onClick={()=>filter({...fresh('rune'),first:u.category})}>查看{u.category}符文</button>}
      {legacy&&<button onClick={()=>jump('rune',legacy.id)}>{legacy.name}</button>}
    </div>
    <small>数值范围供查阅。试穿请导入带实际面板和词条的装备原文。</small>
  </>
}
function BaseDetails({b,work,filter}:{b:Base,work:Actions['work'],filter:(q:Filter)=>void}){
  const req=b.requirements
  const requirements=[['等级',req.level],['力量',req.str],['敏捷',req.dex],['智慧',req.int]].filter(([,n])=>n)
  const available=pool(b)
  return <>
    <small>{b.english}</small>
    <div className="refEffect">{b.implicit?describe(b.implicit):b.weapon?'物理伤害 '+b.weapon.min+'–'+b.weapon.max+' · 每秒攻击 '+b.weapon.attacksPerSecond+' 次 · 暴击率 '+b.weapon.criticalChance+'%':
      Object.entries(b.defences).map(([key,n])=>key+' '+n).join('　')||'未收录固定属性'}</div>
    <Fact name="所属部位">{poolNames[b.pool]}</Fact>
    <Fact name="使用需求">{requirements.map(([k,v])=>k+' '+v).join(' · ')||'无已知需求'}</Fact>
    {b.weapon&&<Fact name="获得技能">{b.weapon.skill}</Fact>}
    <Fact name="可模拟词缀">{unique(available.map(m=>m.group)).length} 组 · {available.length} 个等阶</Fact>
    <div className="refActions">
      <button className="primary" onClick={()=>work(blank(b))}>用此基底做装</button>
      <button onClick={()=>filter({...fresh(),first:parts[b.pool],pool:b.pool,editor:true})}>查看可做词缀</button>
    </div>
    <Fact name="基底编号">{b.id}</Fact>
    <External path={b.pool}>PoE2DB · {b.category}</External>
  </>
}
function Talent({n,actions,jump}:{n:Passive,actions:Actions,jump:Jump}){
  const route=treeFor(actions.plan,actions.plan.skills?.mode??1),{role,asc}=profession(route)
  const current=resolve(route,n.id),changes=variants(n.id)
  const owners=branches.filter(a=>a.branch===n.branch)
  const available=inBranch(route,n)&&(!n.variant||route.choices[n.variant[0]]===n.variant[1])
  const selected=route.ids.includes(n.id)
  return <>
    <small>{n.en} · #{n.id}</small>
    <Tags tags={[kinds[n.kind],...owners.length?owners.map(a=>a.role+' · '+a.name):['普通天赋'],...selected?['已点亮']:[]]}/>
    <div className="refEffect">{n.stats.join('\n')||(n.kind==='socket'?'可放置珠宝':'无固定加成')}</div>
    {!!n.options?.length&&n.options.map(o=><Fact key={o.id} name={'选项 '+o.id}>{o.stats.join(' · ')}</Fact>)}
    {changes.length>0&&<><h4>职业与升华替换</h4>
      {changes.map(c=><Fact key={c.name} name={c.name}>{c.value.name}　{c.value.stats.join('，')}</Fact>)}</>}
    {n.requires?.map(i=><Fact key={i} name="前置天赋"><button onClick={()=>jump('passive',i)}>{node(i).name} · #{i}</button></Fact>)}
    {n.variant&&<Fact name="选项前置">{node(n.variant[0]).name} · {n.variant[1]}</Fact>}
    <Fact name="当前角色">{role.name} {asc?.name} {current.name!==n.name?' · 对应「'+current.name+'」':''}</Fact>
    {available?<button className="primary" onClick={()=>actions.locate(n.id)}>在天赋树定位</button>:
      <small className="refCaution">当前升华或已选变体不匹配，暂不能定位此节点。</small>}
    <h4>相邻节点</h4>
    <div className="refActions">{n.links.filter(id=>node(id).kind!=='start').map(id=>
      <button key={id} onClick={()=>jump('passive',id)}>{node(id).name} · #{id}</button>)}</div>
    <small>{n.cn?'简中条目':n.fallback?'参考译文':'社区译名'} · <External path="passive-skill-tree/">PoE2DB 天赋树</External></small>
  </>
}

function Related({gem,jump}:{gem:Skill|Support,jump:Jump}){
  const list=useMemo(()=>compatible(gem),[gem])
  const [search,type]=useState(''),[limit,more]=useState(12)
  const terms=search.toLowerCase().trim().split(/\s+/)
  const rows=list.filter(s=>terms.every(t=>[s.name,s.en,...s.tags,effects[s.id]].join(' ').toLowerCase().includes(t)))
  return <div className="refRelated">
    <h4>{gem.support?'能辅助的主动宝石':'可连接的辅助宝石'} · {rows.length}</h4>
    <small>按单个主动技能与单个辅助的类型初筛。点击名称可查看详情。</small>
    <input type="search" aria-label="筛选兼容宝石" placeholder="在兼容结果中搜索" value={search} onChange={e=>{type(e.target.value);more(12)}}/>
    <div className="refActions">{rows.slice(0,limit).map(g=>
      <button key={g.id} onClick={()=>jump(g.support?'support':'skill',g.id)}><GemIcon gem={g}/>{g.name}</button>)}
      {rows.length>limit&&<button onClick={()=>more(limit+30)}>更多结果</button>}
      {!rows.length&&<small>没有匹配的宝石</small>}
    </div>
  </div>
}

type LevelControl={level:number,set:(level:number)=>void}
function ActiveDetails({s,actions,control}:{s:Skill,actions:Actions,control:LevelControl}){
  const loadout=actions.plan.skills??emptyLoadout()
  const level=Math.max(s.tier,control.level),set=control.set
  const at=level-1,hit=s.hits?.[level-s.tier]
  return <>
    <div className="refControls">
      <label>宝石等级<select aria-label="查阅宝石等级" value={level} onChange={e=>set(+e.target.value)}>
        {Array.from({length:21-s.tier},(_,i)=><option key={i}>{s.tier+i}</option>)}</select></label>
      <button className="primary" onClick={()=>actions.equipGem({...loadout,groups:[...loadout.groups,{...link(s),level}]},loadout.groups.length)}>添加到当前方案</button>
    </div>
    <Fact name="使用需求">角色等级 {s.req[at]||1}{skillRequirements(s,level).map(r=>' · '+r.name+' '+r.value)}{s.weapon?' · '+weapon(s):''}</Fact>
    {s.mana&&<Fact name="基础消耗">{s.mana[at]} 魔力</Fact>}
    {s.types.includes('HasReservation')&&<Fact name="精魂保留">{s.spirit?.[at]??'取决于嵌入的技能'}{s.types.includes('MultipleReservation')?' / 个':''}</Fact>}
    {s.efficiency>0&&<Fact name="品质效果">每 1% 品质提高 {s.efficiency}% 保留效率</Fact>}
    {s.crit&&<Fact name="基础暴击率">{s.crit[at]}%</Fact>}
    {s.time>0&&s.types.includes('Spell')&&<Fact name="施法时间">{s.time} 秒</Fact>}
    {partsOf(s.id).filter(p=>p.attack).map((part,i)=><Fact key={i} name={part.name+' · 攻击伤害'}>{Math.round(valueAt(part.attack,level)*100)}% 基础</Fact>)}
    {valueAt(mechanics[s.id].cooldown,level)>0&&<Fact name="冷却时间">{valueAt(mechanics[s.id].cooldown,level)} 秒</Fact>}
    {hit&&<Fact name="基础击中">{hit[0]}–{hit[1]} {s.element}伤害</Fact>}
  </>
}
function SupportDetails({s,actions,jump}:{s:Support,actions:Actions,jump:Jump}){
  const loadout=actions.plan.skills??emptyLoadout()
  const all=loadout.groups.map((g,i)=>({g,i,reason:conflict(g,s)}))
  const same=[...supports.values()].filter(g=>g.id!==s.id&&g.family.some(f=>s.family.includes(f)))
  return <>
    {supportValues[s.id]&&<Fact name="效果数值">{supportValues[s.id].join(' · ')}</Fact>}
    {note(s)&&<Fact name="已收录数值">{note(s)}</Fact>}
    <small>仅显示已收录的部分数值，完整效果请查看上方英文名链接。</small>
    {same.length>0&&<Fact name="同组互斥"><div className="refActions">{same.map(g=>
      <button key={g.id} onClick={()=>jump('support',g.id)}>{g.name}</button>)}</div></Fact>}
    {!!all.length&&<><h4>当前方案的技能组</h4>
      {all.map(({g,i,reason})=><div className="refConnect" key={i}>
        <span>#{i+1} {skills.get(g.id)?.name}</span>{reason?<small>{reason}</small>:<button onClick={()=>{
          const groups=loadout.groups.map((group,k)=>i===k?{...g,supports:[...g.supports,s.id]}:group)
          actions.equipGem({...loadout,groups},i)
        }}>连接此辅助</button>}
      </div>)}</>}
  </>
}
function GemDetails({g,actions,jump,control}:{g:Skill|Support,actions:Actions,jump:Jump,control:LevelControl}){
  return <>
    <Source gem={g}/>
    <Tags tags={['等阶 '+g.tier,colors[g.color],...g.tags]}/>
    <div className="refEffect">{effects[g.id]}</div>
    {g.support?<SupportDetails s={g} actions={actions} jump={jump}/>:<ActiveDetails s={g} actions={actions} control={control}/>}
    <DataNotes id={g.id} level={g.support?1:Math.max(g.tier,control.level)}/>
    <Related gem={g} jump={jump}/>
    <small>{g.id} · {['SupportBurningRunesPlayer','SupportBoneShrapnelPlayer'].includes(g.id)?'参考译文':'PoE2DB 简中'}</small>
  </>
}


function Filters({q,change}:{q:Filter,change:(patch:Partial<Filter>)=>void}){
  const {firsts,seconds,tags}=useMemo(()=>{
    const list=catalogue().filter(e=>e.kind===q.category)
    return {
      firsts:unique(list.flatMap(e=>e.filters[0])).sort(sortKeys),
      seconds:unique(list.flatMap(e=>e.filters[1]??[])).sort(sortKeys),
      tags:unique(list.flatMap(e=>e.tags)).sort(sortKeys)
    }
  },[q.category])
  const pools=Object.keys(parts).filter(p=>parts[p]===q.first)
  const levelName=q.category==='mod'?'物品等级':'角色等级'
  return <div className="refFilters">
    <Select label={labels[q.category][0]} value={q.first} options={firsts} change={first=>change({first,pool:''})}/>
    {q.category==='mod'&&pools.length>1&&<label>属性分类<select aria-label="属性分类" value={q.pool} onChange={e=>change({pool:e.target.value})}>
      <option value="">全部</option>{pools.map(p=><option value={p} key={p}>{poolNames[p]}</option>)}</select></label>}
    <Select label={labels[q.category][1]} value={q.second} options={seconds} change={second=>change({second})}/>
    <Select label={q.category==='rune'?'效果类型':'标签'} value={q.tag} options={tags} change={tag=>change({tag})}/>
    {['mod','unique','rune'].includes(q.category)&&<>
      <label>{levelName}<input type="number" aria-label={levelName} value={q.level} placeholder="不限" min={1} max={100}
        onChange={e=>change({level:e.target.value===''?'':String(Math.min(100,Math.max(1,Math.trunc(+e.target.value))))})}/></label>
      {q.category==='mod'?<label className="refCheck"><input type="checkbox" checked={q.editor} onChange={e=>change({editor:e.target.checked})}/>仅可试做</label>:
        <small>{q.category==='rune'?'含灵核、雕像和其他增幅器。':''}等级筛选保留未标等级的条目。</small>}</>}
  </div>
}

function SymbolMark({entry}:{entry:Entry}){
  if(entry.kind==='skill'||entry.kind==='support')return <GemIcon gem={entry.item}/>
  if(entry.kind==='rune')return <span aria-hidden className="refMark runeMark">{entry.item.type==='其他增幅器'?'增':entry.item.type[0]}</span>
  if(entry.kind==='unique')return <span aria-hidden className="refMark uniqueMark">传</span>
  const letter=entry.kind==='mod'?(entry.item.type==='prefix'?'前':'后'):entry.kind==='desecrated'?'渎':entry.kind==='special'?'特':entry.kind==='base'?'基':kinds[entry.item.kind][0]
  return <span aria-hidden className={'refMark '+(letter==='后'?'suffixMark':'')}>{letter}</span>
}

type Props={actions:Actions,q:Filter,set:(q:Filter)=>void}
export function ReferencePage({actions,q,set}:Props){
  const [stars,favorite]=useState(readStars)
  const [warning,warn]=useState('')
  const [trail,back]=useState<Filter[]>([])
  const {counts,rows}=useMemo(()=>searchEntries(q,stars),[q,stars])
  const maxPage=Math.max(0,Math.ceil(rows.length/pageSize)-1)
  const page=Math.min(q.page,maxPage)
  const shown=rows.slice(page*pageSize,(page+1)*pageSize)
  const entry=shown.find(e=>e.key===q.key)??shown[0]
  const starred=!!entry&&stars.has(entry.key)
  const pick=(value:Filter)=>{back([...trail.slice(-24),{...q,key:entry?.key??''}]);set(value)}
  const jump:Jump=(kind,id)=>pick({...fresh(kind),key:keyOf(kind,id),query:String(id)})
  const change=(patch:Partial<Filter>)=>set({...q,key:'',page:0,gemLevel:0,...patch})
  function toggle(e:Entry){
    const next=new Set(stars)
    if(next.has(e.key))next.delete(e.key)
    else next.add(e.key)
    favorite(next)
    try{localStorage.setItem(starKey,JSON.stringify([...next]));warn('')}
    catch{warn('无法在此浏览器中保存收藏，本次浏览仍可使用。')}
  }
  return <div className="refPage">
    <section className="refTop">
      <input type="search" aria-label="搜索词条库" placeholder="搜索名称、效果、标签、英文名或编号，空格分隔多个关键词" value={q.query}
        onChange={e=>change({query:e.target.value})}/>
      <button aria-pressed={q.stars} onClick={()=>change({stars:!q.stars})}>★ 我的收藏 · {stars.size}</button>
      <button onClick={()=>{back([]);set(fresh(q.category))}}>重置筛选</button>
      <small>离线数据 · {q.category==='rune'||q.category==='unique'?equipmentVersion:q.category==='special'||q.category==='desecrated'?specialVersion:version}　国服版本待核对</small>
    </section>
    {warning&&<small role="alert">{warning}</small>}
    <div className="refGrid">
      <section className="refRail">
        <nav><h2>分类</h2><small>匹配数</small></nav>
        <div className="refCategories">{categories.map(k=><button key={k} aria-label={names[k]+'库'} aria-pressed={k===q.category}
          onClick={()=>{back([]);set({...fresh(k),query:q.query,stars:q.stars})}}>
          {names[k]}<span>{counts[k]}</span></button>)}</div>
        <Filters q={q} change={change}/>
      </section>
      <section className="refResults">
        <nav><h2>{names[q.category]}库</h2><small aria-live="polite">{rows.length} {q.category==='mod'?'组':q.category==='unique'?'件':q.category==='rune'?'种':'条'}</small></nav>
        <div className="refRows" key={[q.category,q.first,q.second,q.pool,q.tag,q.query,q.editor,q.level,q.stars,page].join('/')}>
          {shown.map(row=><button key={row.key} data-entry={row.key} aria-pressed={entry.key===row.key} onClick={()=>{
            set({...q,key:row.key,gemLevel:row.key===entry?.key?q.gemLevel:0})
            if(window.matchMedia?.('(max-width:780px)').matches)document.querySelector('.refDetail')?.scrollIntoView({block:'start'})
          }}>
            <SymbolMark entry={row}/><span>{row.name}<small>{row.subtitle}</small></span>
            {stars.has(row.key)&&<strong aria-label="已收藏">★</strong>}
          </button>)}
          {!rows.length&&<footer>当前分类没有匹配结果。{categories.some(k=>k!==q.category&&counts[k])?'可以切换到其他有匹配项的分类。':'请调整关键词或重置筛选。'}</footer>}
        </div>
        {rows.length>pageSize&&<div className="refPager">
          <button disabled={!page} onClick={()=>change({page:page-1})}>上一页</button>
          <small>{page+1} / {maxPage+1}</small>
          <button disabled={page===maxPage} onClick={()=>change({page:page+1})}>下一页</button>
        </div>}
      </section>
      <section className="refDetail" data-kind={q.category}>
        <nav>{trail.length>0&&<button onClick={()=>{set(trail.at(-1)!);back(trail.slice(0,-1))}}>返回</button>}
          <h2>{entry?.name??'词条详情'}</h2>
          {entry&&<button aria-pressed={starred} aria-label={starred?'取消收藏':'收藏词条'} onClick={()=>toggle(entry)}>{starred?'★ 已收藏':'☆ 收藏'}</button>}
        </nav>
        {entry?<div className="refBody" key={entry.key}>
          {entry.kind==='mod'?<ModDetails m={entry.item} q={q} work={actions.work}/>:
            entry.kind==='special'||entry.kind==='desecrated'?<SpecialDetails m={entry.item} jump={jump}/>:
            entry.kind==='rune'?<RuneDetails r={entry.item} q={q} jump={jump} filter={pick}/>:
            entry.kind==='unique'?<UniqueDetails u={entry.item} jump={jump} filter={pick}/>:
            entry.kind==='base'?<BaseDetails b={entry.item} work={actions.work} filter={pick}/>:
            entry.kind==='passive'?<Talent n={entry.item} actions={actions} jump={jump}/>:
            <GemDetails g={entry.item} actions={actions} jump={jump} control={{level:q.gemLevel,set:gemLevel=>set({...q,gemLevel})}}/>}
        </div>:<footer>选中词条后，在这里查看效果和适用条件。</footer>}
      </section>
    </div>
  </div>
}
