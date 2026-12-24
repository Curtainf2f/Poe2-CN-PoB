import {useState} from 'react'
import {round} from './character'
import {weaponLabel,type WeaponSet} from './equipment'
import type {Output} from './gearCalculations'
import {skills,socketed,supportChange,supports,type Link,type Skill,type Support} from './gems'
import {effects,supportValues} from './reference'
import {compareSupports,type SupportRating} from './supportRatings'
import type {NativeSkill} from './weaponSkills'
import {useRating} from './GlobalRating'

type Gem=Skill|Support
const weaponNames:Record<string,string>={
  'Quarterstaff':'节杖','Spear':'战矛','Bow':'弓','Crossbow':'战弩','Talisman':'魔符','Dagger':'匕首',
  'One Hand Mace':'单手锤','Two Hand Mace':'双手锤','One Hand Sword':'单手剑','Two Hand Sword':'双手剑',
  'Armoured Shield':'护甲盾牌','Any Shield':'盾牌','Any Melee Martial Weapon':'近战武器','Any Martial Weapon':'武术武器',
  'Dual Swords':'双持剑','Unarmed':'空手','Any Melee Martial Weapon or Unarmed':'近战武器或空手',
  'Dagger & Parrying Shield':'匕首和招架盾（轻盾）','Dual Daggers':'双持匕首'
}
export function weapon(g:Skill){return g.weapon.split(', ').map(t=>weaponNames[t]??t).join(' / ')}
export function GemIcon({gem}:{gem:Gem}){return <span aria-hidden className={'gemIcon c'+gem.color+(gem.support?' hollow':'')}/>}
export function Source({gem}:{gem:Gem}){
  return <a className="dbLink" href={'https://poe2db.tw/cn/'+gem.path} target="_blank" rel="noreferrer" title="在浏览器查看 PoE2DB 简中条目">{gem.en} ↗</a>
}
export function note(s:Support){
  const m=s.spell
  return [s.extra?'精魂 +'+s.extra:'',s.reserve?'保留倍率 '+(100+s.reserve)+'%':'',s.cost?'消耗倍率 '+(100+s.cost)+'%':'',
    m?.speed?'施法速度提高 '+m.speed+'%':'',m?.speedMore?'施法速度总降 '+(-m.speedMore)+'%':'',
    m?.damageMore?'法术击中伤害总增 '+m.damageMore+'%':'',m?.noCrit?'无法暴击':''].filter(Boolean).join(' · ')
}
function findGem(g:Gem,text:string){
  const source=[g.name,g.en,...g.tags,g.support?note(g):weapon(g),g.id,effects[g.id],...supportValues[g.id]??[]].join(' ').toLowerCase()
  return text.toLowerCase().trim().split(/\s+/).every(t=>source.includes(t))
}


export type LinkActions={
  replace?:number,choose:(index?:number)=>void,ratings?:Output<'supports'>
}
type Props=LinkActions&{
  current?:Link,native?:NativeSkill,addSkill:(s:Skill)=>void,connect:(next:Link)=>void,
  pick:boolean,toggle:(pick:boolean)=>void,sets:readonly WeaponSet[],mode:WeaponSet,simulate:(n:WeaponSet)=>void,
  error?:string
}

export function Change({value}:{value?:number|null}){
  const n=value==null?null:round(value)
  return <span className={n==null||!n?'':n>0?'gain':'loss'}>{n==null?'—':(n>0?'+':'')+n+'%'}</span>
}

function Breakdown({rating:r}:{rating:SupportRating}){
  const {opts}=useRating()
  return <div className="supportBreakdown">
    {(['mapping','boss'] as const).map(key=>{
      const d=r[key],mapping=key==='mapping'
      return <div key={key}>
        <div>{mapping?'刷图':'首领'}输出（{mapping?opts.mappingShare:100-opts.mappingShare}%） <Change value={r.scenes?.[key]}/></div>
        {d?<small>秒伤 {round(d.from)} → {d.to==null?'—':round(d.to)}（<Change value={d.dps}/>）
          {d.area!=null&&<> · 范围 <Change value={d.area}/></>}</small>:<small>缺少输出基准</small>}
      </div>
    })}
    <div>输出 <Change value={r.output}/> · 生存 <Change value={r.defence}/> · 跑图 <Change value={r.travel}/></div>
    {r.spirit.from!==r.spirit.to&&<div>剩余精魂 {r.spirit.from} → {r.spirit.to}</div>}
  </div>
}

function Candidate({s,replace,reason,rating:r,apply}:{s:Support,replace?:string,reason:string,rating?:SupportRating,apply:()=>void}){
  const [open,show]=useState(false)
  const description=[note(s),supportValues[s.id]?.join(' · ')||effects[s.id]].filter(Boolean).join(' · ')
  return <div className="gemRow supportRow" data-recommended={r?.recommended}>
    <div className="supportTitle">
      <GemIcon gem={s}/><span title={s.en}>{s.name} <small>阶 {s.tier}</small></span>
      {r&&<strong><Change value={r.score}/></strong>}
      <button disabled={!!reason} onClick={apply} aria-label={replace?'用'+s.name+'替换'+replace:'连接'+s.name}>
        {replace?'替换':'连接'}</button>
    </div>
    {reason?<small className="loss">{reason}</small>:<>
      {r&&<button className="supportDetail" aria-label={s.name+'收益明细'} aria-expanded={open} onClick={()=>show(!open)}>
        {r.recommended&&<span className="gain">推荐</span>}
        <span>刷图 <Change value={r.scenes?.mapping}/></span><span>首领 <Change value={r.scenes?.boss}/></span>
        <span>{open?'收起 ▴':'明细 ▾'}</span>
      </button>}
      {!!r?.issues.length&&<small className="loss">{r.issues.join(' · ')}</small>}
      {!!r?.warnings.length&&<small className="pending">{r.warnings.join(' · ')}</small>}
      {open&&r&&<Breakdown rating={r}/>}
      <small className={open?'':'supportText'} title={description}>{description||s.tags.join(' · ')}</small>
      {open&&<small>{s.tags.join(' · ')}　<Source gem={s}/></small>}
    </>}
  </div>
}

export function Finder({current,native,addSkill,connect,pick,toggle,replace,choose,ratings,error,mode,sets,simulate}:Props){
  const [main,query]=useState(''),[aux,filter]=useState('')
  const [all,show]=useState(false),[color,chooseColor]=useState(0)
  const [tier,maxTier]=useState(5),[only,recommend]=useState(false)
  const [last,record]=useState<{before:Link,next:Link,label:string,mode:WeaponSet,rating?:SupportRating}>()
  const active=pick||!current,limit=native?.limit??5
  const full=!!current&&current.supports.length>=limit&&replace==null
  const linked=current?socketed(current):[]
  const old=replace==null?undefined:linked[replace]
  const mainRows=active?[...skills.values()].filter(g=>findGem(g,main)).sort((a,b)=>a.tier-b.tier):[]
  const options=active?[]:[...supports.values()].filter(s=>(!color||s.color===color)&&s.tier<=tier&&findGem(s,aux))
    .map(s=>({s,...supportChange(current,s,replace,native?.skill,limit),rating:ratings?.candidates.get(s.id)}))
  const count=options.filter(o=>o.rating?.recommended).length
  const rows=options.filter(o=>only?o.rating?.recommended:all||!o.reason)
    .sort((a,b)=>Number(!!a.reason)-Number(!!b.reason)||compareSupports(a.rating,b.rating)||a.s.tier-b.s.tier)
  return <section className="gemFinder">
    <nav><button aria-pressed={active} onClick={()=>toggle(true)}>添加技能</button>
      <button disabled={!current} aria-pressed={!active} onClick={()=>toggle(false)}>连接辅助</button>
      <small>{active?mainRows.length:rows.length} / {active?skills.size:supports.size}</small></nav>
    {active?<><div className="filterBox">
      <input type="search" aria-label="搜索宝石" value={main} placeholder="搜索技能、标签或武器" onChange={e=>query(e.target.value)}/>
    </div>
    <div className="gemScroll" key={main}>
      {!mainRows.length&&<footer>没有符合条件的宝石。</footer>}
      {mainRows.map(g=><button key={g.id} className="gemRow" aria-label={'添加'+g.name} title={g.en}
        onClick={()=>{addSkill(g);query('');filter('')}}>
        <GemIcon gem={g}/><span>{g.name}<small>{g.tags.join(' · ')}{g.weapon?' · '+weapon(g):''}</small></span>
        <small>阶 {g.tier}</small>
      </button>)}
    </div></>:<>
    {last&&(current===last.next||native&&current.supports===last.next.supports)&&
      <div className="supportApplied" role="status">
        <span>{last.label}{last.rating&&<small>上次试算 · 武器组 {weaponLabel(last.mode)} · 综合分 <Change value={last.rating.score}/></small>}</span>
        <button onClick={()=>{connect(last.before);record(undefined)}}>撤销</button>
      </div>}
    <div className="supportTarget">
      <select aria-label="辅助孔位" value={replace??''} onChange={e=>choose(e.target.value===''?undefined:+e.target.value)}>
        <option value="">{linked.length>=limit?'已满 · 选择替换孔位':'新增辅助 · 第 '+(linked.length+1)+' 孔'}</option>
        {linked.slice(0,limit).map((s,i)=><option key={s.id} value={i}>替换 {i+1} · {s.name}</option>)}
      </select>
      {native?<small>武器组 {weaponLabel(native.mode)}</small>:
        <select aria-label="辅助试算起手武器组" value={mode} onChange={e=>simulate(+e.target.value as WeaponSet)}>
          {sets.map(n=><option key={n} value={n}>起手武器组 {weaponLabel(n)}</option>)}
        </select>}
      <small>{native?'node' in native?'计入已解锁孔位、精魂和已建模的全局效果。':'仅计算本组已解锁孔位的颜色收益。':
        '只试算，不切换面板。'+(current.weaponSet?'本技能限定武器组 '+weaponLabel(current.weaponSet)+'。':'连招沿用各步武器设置。')}</small>
    </div>
    <div className="filterBox">
      <input type="search" aria-label="搜索宝石" value={aux} placeholder="搜索辅助、标签或英文名" onChange={e=>filter(e.target.value)}/>
      <select aria-label="辅助颜色" value={color} onChange={e=>chooseColor(+e.target.value)}>
        <option value={0}>全部颜色</option><option value={1}>红色</option><option value={2}>绿色</option><option value={3}>蓝色</option>
      </select>
      <select aria-label="辅助最高阶" value={tier} onChange={e=>maxTier(+e.target.value)}>
        {[1,2,3,4,5].map(t=><option key={t} value={t}>{t===5?'全部等阶':'最高 '+t+' 阶'}</option>)}
      </select>
      <label><input type="checkbox" checked={all} onChange={e=>{show(e.target.checked);recommend(false)}}/>显示冲突和原因</label>
    </div>
    <div className="supportRank">
      <div className="line"><strong>综合分变化 ↓</strong>
        <label><input type="checkbox" checked={only} onChange={e=>{recommend(e.target.checked);show(false)}}/>只看推荐{ratings?'（'+count+'）':''}</label>
      </div>
      <small role="status">{error??(!ratings?'正在试算辅助收益…':full?'选择上方孔位，或点已连接宝石旁的「替换」。':
        !current.enabled?'该技能未生效，按实际计入的效果估算。':
        '与当前方案比较，优先显示正收益推荐。')}</small>
      {ratings?.notices.map(n=><small key={n} className="pending">{n}</small>)}
      {!!ratings?.original.length&&<small className="pending">原组未完整计入 · {ratings.original.join('、')}</small>}
    </div>
    <div className="gemScroll" key={[current.id,aux,replace,color,tier,only,mode].join('/')}>
      {!rows.length&&!full&&(ratings||!only)&&<footer>{only?'暂无符合条件的推荐，可取消「只看推荐」查看估算和原因。':'没有符合条件的宝石。'}</footer>}
      {rows.map(({s,reason,rating,next})=><Candidate key={s.id} s={s} reason={reason} rating={rating} replace={old?.name}
        apply={()=>{
          if(!next)return
          record({before:current,next,label:(old?old.name+' → ':'已连接 ')+s.name,mode,rating})
          connect(next);filter('')
        }}/>)}
    </div>
    </>}
  </section>
}
