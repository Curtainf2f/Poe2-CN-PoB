import {supportMilestones} from './passiveRules'
import {NumberBox} from './NumberBox'
import {useContext,useMemo,useState} from 'react'
import {NumberField,Scenario} from './BattlePanel'
import {resolveStep} from './comboSteps'
import {row,skillProfile,withPassives} from './battleRules'
import {weaponLabel,weaponSlots,type WeaponSet} from './equipment'
import {weaponSkills,setWeaponLinks,supportCounts,type WeaponSkill} from './weaponSkills'
import {alternateScene,compareDamage,damagePreview,outputChange} from './assessment'
import {SkillConditions} from './SkillConditions'
import {areaText} from './output'
import {combinedOutput} from './rating'
import {SceneGains,useRating} from './GlobalRating'
import {canReserve,conflict,detach,countLimit,isMulti,link,skillRequirements,skills,socketed,supports,
  isMagus,isZealot,type SkillReference,type Skill,type Support,type Link,type Loadout} from './gems'
import {character,displayMovement,round} from './character'
import {HitCard} from './SkillData'
import {unmodelled} from './totals'
import {effectiveLevel,minionAttack,partsOf} from './mechanics'
import {previewHit} from './damage'
import {effects,supportValues} from './reference'
import type {Library} from './plans'
import {resolve} from './passives'
import './skills.css'

type Props={library:Library,update:(s:Loadout)=>void,panel:boolean,initialGroup?:number,equip:(n:WeaponSet)=>void}
type Profile=ReturnType<typeof character>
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
function SpiritBar({profile}:{profile:Profile}){
  const {spirit:{used,left,unknown},spiritTotal:spirit}=profile
  return <div className="spiritBar" aria-live="polite">
    <div className="line"><b>已计入 {used} / {spirit}</b>
    <span className={left<0?'loss':unknown?'pending':'gain'}>{left<0?'超出 '+(-left):unknown?'另有 '+unknown+' 组待核对':'剩余 '+left}</span></div>
    <div><i style={{width:(!used?0:Math.min(100,100*used/Math.max(1,spirit)))+'%',background:left<0?'#ed8977':undefined}}/></div>
  </div>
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

function Finder({current,native,addSkill,connect,pick,toggle}:{current?:Link,native?:WeaponSkill,addSkill:(s:Skill)=>void,
  connect:(s:Support)=>void,pick:boolean,toggle:(pick:boolean)=>void}){
  const [main,query]=useState(''),[aux,filter]=useState('')
  const [all,show]=useState(false),[color,chooseColor]=useState(0)
  const active=pick||!current
  const search=active?main:aux
  const options:Gem[]=active?[...skills.values()]:[...supports.values()]
  const rows=options.filter(g=>(active||!color||g.color===color)&&findGem(g,search))
    .map(g=>({g,reason:g.support&&current?conflict(current,g,native?.skill,native?.limit):''}))
    .filter(row=>!row.reason||all).sort((a,b)=>Number(!!a.reason)-Number(!!b.reason)||a.g.tier-b.g.tier)
  return <section className="gemFinder">
    <nav><button aria-pressed={active} onClick={()=>toggle(true)}>添加技能</button>
      <button disabled={!current} aria-pressed={!active} onClick={()=>toggle(false)}>连接辅助</button>
      <small>{rows.length} / {options.length}</small></nav>
    <div className="filterBox">
      <input type="search" aria-label="搜索宝石" value={search} placeholder={active?'搜索技能、标签或武器':'搜索辅助、标签或英文名'}
        onChange={e=>(active?query:filter)(e.target.value)}/>
      {!active&&<select aria-label="辅助颜色" value={color} onChange={e=>chooseColor(+e.target.value)}>
        <option value={0}>全部颜色</option><option value={1}>红色</option><option value={2}>绿色</option><option value={3}>蓝色</option>
      </select>}
      {!active&&<label><input type="checkbox" checked={all} onChange={e=>show(e.target.checked)}/>显示冲突和原因</label>}
    </div>
    <div className="gemScroll" key={search+active+current?.id}>
      {!rows.length&&<footer>{!active&&current&&current.supports.length>=(native?.limit??5)?'连接已满，移除一个辅助后可继续。':'没有符合条件的宝石。'}{!active&&!all&&'可勾选上方选项查看冲突。'}</footer>}
      {rows.map(({g,reason})=><button key={g.id} disabled={!!reason} className="gemRow"
        aria-label={(g.support?'连接':'添加')+g.name} title={g.en} onClick={()=>{
          if(g.support){connect(g);filter('')}else{addSkill(g);query('');filter('')}
        }}>
        <GemIcon gem={g}/><span>{g.name}<small>{g.tags.join(' · ')}{!g.support&&g.weapon?' · '+weapon(g):''}</small>
        {reason?<small className="loss">{reason}</small>:g.support&&
          <small className="gain">{[note(g),...supportValues[g.id]??[]].filter(Boolean).join(' · ')}</small>}</span>
        <small>阶 {g.tier}</small>
      </button>)}
    </div>
  </section>
}
function Editor({g,profile:origin,set,remove,connect}:{g:Link,profile:Profile,set:(next:Link)=>void,remove:()=>void,connect:()=>void}){
  const scenario=useContext(Scenario)
  const profile=skillProfile(g,origin)
  const active=g===scenario.group&&!scenario.combo.enabled
  const [preview,view]=useState(0)
  const choice=active?scenario.choice:preview
  const output=(scenario.scene==='mapping'?'刷图':'首领')+'输出'
  const s=skills.get(g.id)!,r=profile.reservations.get(g)!,level=g.level-1,req=s.req[level]
  return <section className="skillEditor">
    <nav><GemIcon gem={s}/><h2>{s.name}</h2><label><input type="checkbox" checked={g.enabled}
      onChange={e=>set({...g,enabled:e.target.checked})}/>启用</label><button className="loss" onClick={remove}>移除技能</button></nav>
    {g.enabled&&previewHit(g,profile,choice)&&<div className="line outputChoice">
      {active?<strong className="gain">当前{output}</strong>:<>
        <button onClick={()=>scenario.single(g,choice)}>设为{output}</button>
        <small>{scenario.combo.enabled?'切换为单技能，保留连招步骤':'正在预览，未改变评分'}</small>
      </>}
    </div>}
    <div className="gemIntro"><Source gem={s}/><small>{s.tags.join(' · ')}</small>
      {s.weapon&&<small>需要 {weapon(s)}</small>}
      <div className="line"><label>使用武器组 <select aria-label="技能武器组" value={g.weaponSet??''}
        onChange={e=>set({...g,weaponSet:e.target.value?Number(e.target.value) as WeaponSet:undefined})}>
        <option value="">{origin.sets.length===3?'三组均可':'两组均可'}</option>
        {origin.sets.map(n=><option key={n} value={n}>仅武器组 {weaponLabel(n)}</option>)}
      </select></label>
      <small>{g.weaponSet?'仅在武器组 '+weaponLabel(g.weaponSet)+' 生效，施放时自动切换武器和天赋树。':'可在任一武器组施放，连招可逐步指定。'}</small></div>
      {canReserve(g)&&origin!==profile&&<small>武器组 {weaponLabel(profile.loadout.mode)} 剩余精魂 {profile.spirit.left} / {profile.spiritTotal}</small>}
      <div className="line"><NumberBox label="宝石等级" min={s.tier} max={20} value={g.level} change={level=>set({...g,level})}/>
        <NumberBox label="品质 %" max={20} value={g.quality} change={quality=>set({...g,quality})}/>
        {isMulti(s)&&<label><input type="checkbox" checked={r.auto} disabled={g.override!==undefined}
          onChange={e=>set({...g,autoCount:e.target.checked})}/>按精魂自动计算数量</label>}
        {r.auto?<strong>自动 {r.total===null?'待核对':r.count+' 个'}</strong>:
          countLimit(s)>1&&<NumberBox label="数量" min={1} max={countLimit(s)} value={g.count}
            change={count=>set({...g,count,...(isMulti(s)?{autoCount:false}:{})})}/>}</div>
      {r.auto&&<small>先扣除其他固定保留，再按技能组顺序分配剩余精魂。{r.total===null?'请先核对保留未知的技能组。':''}</small>}
      {minionAttack(g.id)&&<small>按持续在场并攻击的数量估算。{g.id==='RaiseZombiePlayer'?'普通魔卫最多 10 个，未计强化和补召耗时。':'按单目标炸弹命中估算，未计指令引爆。'}</small>}
      <small><span className={req>profile.loadout.level?'loss':''}>需求等级 {req||1}</span>
        {skillRequirements(s,g.level).map(({name,value})=><span key={name}
          className={value>row(profile,name)?'loss':''}> · {name} {value}</span>)}
        {s.mana&&' · 宝石原始魔力消耗 '+s.mana[level]}{!!s.crit&&' · 基础暴击率 '+s.crit[level]+'%'}</small>
      {g.quality>0&&!s.efficiency&&<small>已按当前品质计算支持的效果。其余属性见下方计算说明。</small>}
    </div>
    <SkillConditions g={g} p={profile}/>
    {canReserve(g)&&<div className="reserveBox">
      <div className="line"><h2>精魂 {r.total??'待核对'}{!g.enabled?' · 未计入':''}</h2>
      <label><input type="checkbox" checked={g.override!==undefined} onChange={e=>set({...g,
        ...(r.auto?{autoCount:false,count:Math.max(1,r.count)}:{}),override:e.target.checked?r.estimate??0:undefined})}/>手填整组</label></div>
      {g.override!==undefined&&<NumberBox label="实际保留" value={g.override} max={99999} change={override=>set({...g,override})}/>}
      <small>{r.each===null?'需要核对嵌入技能和实际保留，可手填整组精魂。':
        '（基础 '+(r.base??0)+' + 辅助 '+r.extra+'）× '+r.multiplier+' ÷ '+(100+r.efficiency)+'% ≈ '+r.each+(isMulti(s)?' / 个，共 '+r.count+' 个':'')}</small>
    </div>}
    <LinkedSupports g={g} set={set} connect={connect}/>
    <HitCard g={g} profile={origin} choice={choice} choose={n=>active?scenario.select(g,n):view(n)}/>
  </section>
}

function LinkedSupports({g,native,set,connect}:{g:Link,native?:WeaponSkill,set:(next:Link)=>void,connect:()=>void}){
  const limit=native?.limit??5
  return <>
    <nav><h2>辅助宝石</h2><small>{g.supports.length} / {limit}</small>
      <button onClick={connect} disabled={g.supports.length>=limit}>＋ 连接</button></nav>
    {!g.supports.length&&<footer>在宝石库选择辅助。列表会按技能类型和已连接的辅助筛选。</footer>}
    {socketed(g).map((item,i)=><div key={item.id} className="gemRow"><GemIcon gem={item}/>
      <span>{item.name} <Source gem={item}/>{i>=limit&&<small className="loss">孔位未解锁，未计入</small>}<small>{[note(item),supportValues[item.id]?.join(' · ')||effects[item.id]].filter(Boolean).join(' · ')}</small></span>
      <button aria-label={'移除'+item.name} onClick={()=>{
        const next=detach(g,item.id,native?.skill)
        if(next.supports.length===g.supports.length-1||confirm('依赖该辅助的连接也会移除，继续吗？')) set(next)
      }}>移除</button></div>)}
  </>
}

function SocketRow({row}:{row:WeaponSkill}){
  const gems=socketed(row)
  return <span className="nativeSockets" aria-label={'已连接 '+gems.length+' / '+row.limit}>
    {Array.from({length:row.limit},(_,i)=><i key={i} title={gems[i]?.name??'空孔'}>
      {gems[i]&&<GemIcon gem={gems[i]}/>}
    </i>)}
  </span>
}

function SupportMeter({profile}:{profile:Profile}){
  const {colors,route}=profile
  const ordinary=supportCounts(profile.loadout,[])
  const {node,entries,threshold,bonus}=supportMilestones
  const active=route.ids.includes(node)&&(!route.weapons[node]||route.weapons[node]===profile.loadout.mode)
  return <section className="supportMeter" aria-label="辅助宝石统计" aria-live="polite">
    <div><b>宝石爱好者</b><small>{active?'已点亮':'当前组未点亮'} · 全部普通技能 + 当前组武器</small></div>
    {entries.map(([label,key,stat],i)=>{
      const count=colors[key]
      return <div key={key} className={'meterColor c'+(i+1)}>
        <div className="line"><b>{label}　{count} / {threshold}</b><small>技能 {ordinary[key]} · 武器 {count-ordinary[key]}</small></div>
        <small className={active&&count>=threshold?'gain':''}>{stat} +{bonus}% · {count<threshold?'还差 '+(threshold-count)+' 颗':active?'已生效':'已达标'}</small>
        <span><i style={{width:Math.min(100,count*100/threshold)+'%'}}/></span>
      </div>
    })}
  </section>
}

function DamagePreview({profile,other,items}:{profile:Profile,other:Profile|null,items:Library['items']}){
  const [editing,edit]=useState(false)
  const {c,group,choice,combo,select,open,scene,settings}=useContext(Scenario)
  const current=useMemo(()=>damagePreview(profile,c,group,choice,combo),[profile,c,group,choice,combo])
  const {active,target,dps,notice,available}=current
  const peer=useMemo(()=>other&&dps!=null?compareDamage(current,other):null,[current,other,dps])
  const {opts}=useRating()
  const mapping=scene==='mapping'
  const alternate=useMemo(()=>other&&settings&&alternateScene(settings,settings.plans[settings.active],profile,mapping,'rounds'),
    [other,settings,profile,mapping])
  const compared=useMemo(()=>alternate&&other&&compareDamage(alternate,withPassives(other,alternate.c)),[alternate,other])
  const {output,scenes}=combinedOutput({damage:outputChange(peer,current),dual:other&&settings?{
    mapping,bossArea:settings.weights?.area,alternate:outputChange(compared,alternate)
  }:undefined},opts)
  const delta=peer?.dps!=null&&dps!=null?round(dps-peer.dps):null
  const groups=profile.loadout.groups
  const parts=active?partsOf(active.g.id):[]
  const minions=current.rotation?.minions??active?.sim.minions??[]
  const minionDps=minions.reduce((sum,s)=>sum+s.dps,0)
  const mode=active?[skills.get(active.g.id)?.name,parts.length>1&&parts[active.selected]?.name].filter(Boolean).join(' · '):
    combo.enabled?'技能连招':'单技能'
  return <section className="damagePreview">
    <div className="damageOverview">
      <div><h2>伤害预览 · {mode}</h2><small>{target.name} Lv.{target.level} · {c.distance} 米</small></div>
      {dps!=null?<div className="damageNumbers" aria-live="polite">
        <div><small>{scene==='mapping'?'群体':'首领'}综合秒伤</small><strong>{dps.toFixed(2)}</strong>
          {!!minions.length&&<small>角色 {round(dps-minionDps)} · 召唤物 {round(minionDps)}</small>}</div>
        <div><small>技能范围{peer?.area!=null?' · 对比 '+areaText(peer.area):''}</small><strong>{areaText(current.area)}</strong></div>
        {peer?.dps!=null&&delta!=null&&<div>
          <small>对比方案秒伤 {round(peer.dps)}</small>
          <strong className={delta>0?'gain':delta<0?'loss':''}>当前 {delta>0?'+':''}{delta}
            {peer.dps>0&&'（'+(delta>0?'+':'')+round((dps-peer.dps)*100/peer.dps)+'%）'}</strong>
        </div>}
        {output!=null&&<div><small>综合输出收益</small><strong className={output>0?'gain':output<0?'loss':''}>{output>0?'+':''}{round(output)}%</strong></div>}
      </div>:!notice&&<small>请在「技能」页启用输出技能，并核对武器要求。</small>}
      <SceneGains values={scenes}/>
      <div className="line">
        {!combo.enabled&&active&&<button aria-expanded={editing} onClick={()=>edit(!editing)}>{editing?'收起技能设置':'设置技能使用'}</button>}
        <button onClick={open}>战斗设置 →</button>
      </div>
    </div>
    <div className="setDamage" aria-label="武器组秒伤对比">
      {profile.sets.map(n=>{
        const selected=profile.loadout.mode===n
        const currentProfile=selected?profile:profile.alternate(n)
        const profileGear=currentProfile.gear
        const value=selected?current:damagePreview(currentProfile,c,active?.g??group,active?.selected??choice,combo)
        return <div key={n} data-current={selected}>
          <strong>武器组 {weaponLabel(n)}{selected?' · 当前':''}</strong>
          <b>{value.dps!=null?value.dps.toFixed(2)+' 秒伤':'无法计算'}</b>
          <small>{weaponSlots.map(s=>{
            const id=profileGear[s],item=items[id!]
            return s+' '+(item?'#'+(id!+1)+' '+(item.name||item.base)+(currentProfile.activeGear[s]==null?'（未生效）':''):'空')
          }).join('　')}</small>
          {value.active?.g.weaponSet&&<small>{value.active.sim.mode===n?'本组施放':'自动切换至武器组 '+weaponLabel(value.active.sim.mode)+' 施放 · '+value.active.sim.swapTime+' 秒'}</small>}
          {!selected&&value.notice&&<small>{value.notice}</small>}
          {!active&&value.active&&<small>{skills.get(value.active.g.id)?.name}</small>}
        </div>
      })}
      {combo.enabled&&combo.steps.some(s=>s.enabled&&resolveStep(groups,s).mode)&&<small>分别从各组起手，技能限定的武器组优先。</small>}
    </div>
    {(notice||peer?.error)&&<footer role="status">{notice||'对比方案无法比较，'+peer?.error}</footer>}
    {editing&&!combo.enabled&&active&&<div className="ratingPage usageSettings">
      <div className="comboPanel">
        <div className="line">
            <label>输出技能<select aria-label="输出技能" value={active.index} onChange={e=>select(groups[+e.target.value],0)}>
              {available.map(i=><option key={i} value={i}>第 {i+1} 组 · {skills.get(groups[i].id)?.name}</option>)}
            </select></label>
            {parts.length>1&&<label>形态<select aria-label="输出技能形态" value={active.selected}
              onChange={e=>select(active.g,+e.target.value)}>
              {parts.map((part,i)=><option key={i} value={i}>{part.name}</option>)}
            </select></label>}
            <NumberField k="seconds" title="观察秒数" min={1} max={300}/>
        </div>
      </div>
    </div>}
  </section>
}

function Panel({library,profile}:{library:Library,profile:Profile}){
  const [comparison,compare]=useState(-1)
  const {c}=useContext(Scenario)
  const other=useMemo(()=>comparison>=0&&comparison!==library.active&&library.plans[comparison]?
    withPassives(character(library,comparison),c):null,[comparison,library,c])
  const {rows,extra}=profile
  const excluded=profile.excluded.filter(unmodelled)
  return <div className="panelGrid">
    <DamagePreview profile={profile} other={other} items={library.items}/>
    <section>
    <nav><h2>基础属性估算</h2>
      <select aria-label="对比方案" value={comparison} onChange={e=>compare(+e.target.value)}>
        <option value={-1}>选择对比方案</option>
        {library.plans.map((p,i)=>i!==library.active&&<option key={i} value={i}>{p.name}</option>)}
      </select></nav>
    {profile.failures.map(({message})=><small key={message}>未生效 · {message}</small>)}
    {!!profile.conditional.length&&<small>属性和技能页的单次击中均按「战斗设置 → 天赋条件」计算。</small>}
    {!!(profile.skillStats.get('闪避获得偏转%')||profile.skillStats.get('护甲获得偏转%'))&&
      <small>偏转基础值由最终闪避值的 {profile.skillStats.get('闪避获得偏转%')??0}% 和最终护甲的 {profile.skillStats.get('护甲获得偏转%')??0}% 相加，不扣除原属性。</small>}
    <div className="statScroll"><table className="characterStats"><thead>
      <tr><th>属性</th><th>基础</th><th>装备</th><th>天赋</th><th>剧情奖励</th><th>主线惩罚</th><th>总提高</th><th>当前</th>
      {other&&<><th>对比</th><th>差值</th></>}</tr></thead>
      <tbody>{rows.map((r,i)=>{
        const delta=round(r.value-(other?.rows[i].value??0))
        if(r.name==='移动速度修正')return <tr key={r.name} className="movementStat">
          <td>{r.name}</td><td>{r.base}%</td><td>{r.gear}%</td><td>{r.flat}%</td><td>{r.story}%</td>
          <td>—</td><td>{r.inc}%</td><td><strong>{displayMovement(r.value)}</strong></td>
          {other&&<><td>{displayMovement(other.movement.value)}</td><td className={delta>0?'gain':delta<0?'loss':''}>{displayMovement(delta)}</td></>}
        </tr>
        return <tr key={r.name}><td>{r.name}</td><td>{r.base}</td><td>{r.gear}</td><td>{r.flat}</td><td>{r.story||!r.storyInc?r.story+(r.percent?'%':''):''}{r.storyInc?(r.story?' / ':'')+'提高 '+r.storyInc+'%':''}</td>
          <td className={r.penalty?'loss':''}>{r.penalty?r.penalty+'%':'—'}</td>
          <td>{r.percent?'—':(r.inc+r.storyInc)+'%'}</td><td><strong>{r.value}{r.percent?'%':''}</strong></td>
          {other&&<><td>{other.rows[i].value}{r.percent?'%':''}</td><td className={delta>0?'gain':delta<0?'loss':''}>{delta>0?'+':''}{delta}{r.percent?'%':''}</td></>}
        </tr>
      })}</tbody></table></div>
    <footer className="movementNote">
      移动速度修正 <strong>{displayMovement(profile.movement.value)}</strong>　胸甲 −{profile.movement.chest}% · 盾牌 −{profile.movement.shield}%
      {profile.movement.ignore?'（已免除惩罚）':''}。基础速度 {100-profile.movement.penalty}% × 提高后的倍率 {100+profile.movement.increased}%，取整前修正 {displayMovement(profile.movement.raw)}。
    </footer>
    {other&&<footer>差值为当前减去对比方案，抗性差值按百分点显示。对比角色为 {other.role.name}，主线 {other.campaign.stage}（元素抗性 {other.campaign.penalty}%），等级 {other.loadout.level}，武器组 {other.loadout.mode}，已计入精魂 {other.spirit.used} / {other.spiritTotal}{other.spirit.unknown?'，另有待核对的保留':''}。</footer>}
    <footer>生命基础 = 16 + 等级 × 12 + 力量 × 2。魔力基础 = 30 + 等级 × 4 + 智慧 × 2。常规属性按基础、装备、天赋与剧情固定值之和乘提高倍率（含剧情提高），生命和魔力上限四舍五入，其他常规属性向下取整。主线进度为「{profile.campaign.stage}」，元素抗性修正 {profile.campaign.penalty}%（在「剧情」设置）。抗性显示扣减后数值，未套用上限。</footer>
    <details><summary>更多属性与加成</summary>
      <div className="breakdown">
        <div className="breakdownRow"><span>每秒生命再生</span><strong>{round(profile.regen)}</strong></div>
        {profile.equipment.pulse&&<div className="breakdownRow"><span>每 {profile.equipment.pulse.seconds} 秒回复生命</span><strong>{round(profile.pulseLife)}</strong></div>}
        {[...profile.skillStats].filter(([k])=>k!=='移动速度%'&&!rows.some(r=>r.name===k)).map(([key,n])=>
          <div className="breakdownRow" key={key}><span>{key.replace(/^(命中值|晕眩阈值)%$/,'$1提高').replace(/%$/,'').replace('技能等级:','技能等级 · ')}</span>
            <strong>{n>0?'+':''}{round(n)}{key.endsWith('%')?'%':''}</strong></div>)}
      </div>
      <small>列出装备与当前武器组天赋的固定加成和提高值。需要满足特定技能类型的加成仅用于相符的技能。</small>
    </details>
    <details><summary>含未计入效果的装备词条和天赋 · {excluded.length+extra.length}</summary>
      {excluded.map((e,i)=><small key={i}>{e.slot} · {e.raw}（{e.reason}）</small>)}
      {extra.map(e=><small key={e.id}>{resolve(profile.route,e.id).name} · {e.lines.join('，')}</small>)}
      <small>武器与防具局部词缀以成品面板为准。触发效果、条件增益和珠宝未作为常驻属性。</small>
    </details>
  </section></div>
}

export function SkillPlanner({library,update,panel,initialGroup=0,equip}:Props){
  const scenario=useContext(Scenario)
  // Skill previews use the unconditioned character. BattlePanel applies its own scenario.
  const profile=useMemo(()=>character(library),[library]),plan=profile.loadout,groups=plan.groups
  const weapons=useMemo(()=>panel?[]:weaponSkills(library.plans[library.active],library.items,n=>profile.alternate(n).activeGear),
    [panel,library,profile])
  const [index,select]=useState(groups[initialGroup]?initialGroup:0),[pick,toggle]=useState(!groups.length&&!weapons.length)
  const [selected,chooseWeapon]=useState<string|undefined>(groups.length?undefined:weapons[0]?.key)
  const native=weapons.find(w=>w.key===selected)
  const g:Link=native?{id:native.id,level:native.level,count:1,enabled:native.enabled,quality:0,supports:native.supports}:groups[index]
  function addSkill(s:Skill){
    chooseWeapon(undefined)
    const next=link(s)
    update({...plan,groups:[...groups,next]})
    select(groups.length);toggle(false)
  }
  function edit(next:Link){
    if(native){update(setWeaponLinks(plan,native,next.supports));return}
    const updated=groups.map((group,i)=>index===i?next:group)
    if(g===scenario.group)scenario.select(next,scenario.choice,updated)
    update({...plan,groups:updated})
  }
  function editReference(index:number,patch:Partial<SkillReference>){
    update({...plan,references:plan.references?.map((row,i)=>i===index?{...row,...patch}:row)})
  }
  function remove(){
    if(!confirm('移除「'+skills.get(g.id)!.name+'」和其辅助宝石？'))return
    const updated=groups.filter((_,i)=>i!==index)
    scenario.select(g===scenario.group?undefined:scenario.group,scenario.choice,updated)
    update({...plan,groups:updated})
    select(Math.max(0,index-1));toggle(groups.length===1)
  }
  return <div className="skillPage">
    <section className="skillTools line">
      <strong>{profile.role.name}{profile.asc?' · '+profile.asc.name:''}</strong>
      <select aria-label="面板武器组" value={plan.mode} onChange={e=>update({...plan,mode:+e.target.value as WeaponSet})}>
        {profile.sets.map(n=><option key={n} value={n}>武器组 {weaponLabel(n)}</option>)}
      </select>
      <NumberBox label="手动指定精魂" value={plan.spirit||undefined} max={99999} change={spirit=>update({...plan,spirit})}/>
      {plan.spirit>0&&<button type="button" onClick={()=>update({...plan,spirit:0})}>恢复自动计算（{profile.autoSpirit}）</button>}
      <SpiritBar profile={profile}/>
      {scenario.notice&&(!panel||!scenario.combo.enabled)&&<em role="status">{scenario.notice}</em>}
      <small>剧情精魂 +{profile.storySpirit} · 装备 +{profile.equipment.bonuses.get('精魂')??0} · 自动总量 {profile.autoSpirit}
        {plan.spirit>0&&<strong className={plan.spirit<profile.autoSpirit?'loss':undefined}> · 已手动指定 {plan.spirit}，不随剧情和装备更新</strong>}
      </small>
    </section>
    {profile.route.ids.includes(supportMilestones.node)?<SupportMeter profile={profile}/>:
      <details className="supportFold"><summary>辅助宝石统计 · 宝石爱好者未点亮</summary><SupportMeter profile={profile}/></details>}
    {!!plan.references?.length&&<section>
      <strong>WeGame 召唤物</strong>
      {plan.references.map((row,i)=><div key={i}>
        <div className="line"><b>第 {groups.length+i+1} 组 · {row.name} Lv.{row.level}</b>
          {isMagus(row)?<label><input type="checkbox" checked={row.count!==0}
            onChange={e=>editReference(i,{count:e.target.checked?1:0})}/>启用 · 升华赠予，保留 0 精魂</label>:
            row.source==='技能槽'&&<>
              <NumberBox label="在场数量" value={row.count??1} max={99} change={count=>editReference(i,{count})}/>
              <NumberBox label="每只实际保留" value={row.reserve} max={99999} change={reserve=>editReference(i,{reserve})}/>
              {row.reserve!==undefined&&<span>合计 {(row.count??1)*row.reserve} 精魂</span>}
            </>}
        </div>
        <div className="line">{row.sockets.map((name,j)=>isMagus(row)?
          <NumberBox key={j} label={name+'等级'} min={1} max={40} value={row.levels?.[j]||undefined}
            change={n=>editReference(i,{levels:row.sockets.map((_,k)=>j===k?n:row.levels?.[k]??0)})}/>:
          <span key={j}>{name}</span>)}
          {isZealot(row)&&<>
            <label><input type="checkbox" checked={!!row.spark} onChange={e=>editReference(i,{spark:e.target.checked})}/>混沌试炼 · 电火花型</label>
            {row.spark&&<NumberBox label="每次施法单体命中" value={row.hits??1} min={1} max={20} change={hits=>editReference(i,{hits})}/>}
          </>}
        </div>
        {isMagus(row)?<small>按瘟疫、精华吸取轮流施放估算。缺少法术等级时请补填。</small>:
          <small>{row.spark?'额外投射物不自动折算为同一目标的命中数。':'未确认支持的灵体变体，仅记录保留。'}</small>}
      </div>)}
    </section>}
    {panel?<Panel library={library} profile={withPassives(profile,scenario.c)}/>:<div className="skillGrid">
      <section className="groupList">
        <nav><h2>技能组 · {groups.length}</h2><button onClick={()=>toggle(true)}>＋ 添加</button></nav>
        {(!!weapons.length||profile.sets.length===3)&&<details className="weaponFold" open={!!native}>
          <summary>武器自带技能 · {weapons.length}</summary>
          {weapons.map(row=><button key={row.key} className="weaponSkillRow" aria-pressed={row===native}
            aria-label={'武器组 '+weaponLabel(row.mode)+' '+row.slot+' '+row.skill.name}
            onClick={()=>{chooseWeapon(row.key);toggle(false)}}>
            <b>{weaponLabel(row.mode)}</b>
            <span>{row.skill.name} <small>等级 {row.level} · {row.slot}{!row.enabled?' · 未生效':''}</small>
              <SocketRow row={row}/></span>
          </button>)}
          {profile.sets.length===3&&profile.sets.filter(n=>!weapons.some(w=>w.mode===n)).map(n=>
            <button key={n} className="weaponSkillRow" onClick={()=>equip(n)}>
              <b>{weaponLabel(n)}</b><span>{profile.alternate(n).gear.主手==null?'未装备主手':'未识别自带技能'}<small>前往装备 →</small></span>
            </button>)}
        </details>}
        {!groups.length&&<footer>从宝石库添加技能。可按中文、英文、武器和标签搜索。</footer>}
        {groups.map((entry,i)=>{
          const s=skills.get(entry.id)!
          const choice=entry===scenario.group?scenario.choice:0
          const cast=skillProfile(entry,profile)
          const r=cast.reservations.get(entry)!
          const hit=previewHit(entry,cast,choice)
          const level=hit?.level??effectiveLevel(entry,cast.skillStats)
          const summary=hit?.reason===null&&!hit.triggered?
            (hit.dps==null?'平均击中 '+hit.average.toFixed(2):'每秒伤害 '+hit.dps.toFixed(2)):null
          return <button key={i} className="gemRow" style={{order:!scenario.combo.enabled&&entry===scenario.group?0:1}} aria-pressed={!native&&i===index} onClick={()=>{chooseWeapon(undefined);select(i);toggle(false)}}>
            <GemIcon gem={s}/><span>{s.name}{entry===scenario.group&&!scenario.combo.enabled&&<small className="gain">{scenario.scene==='mapping'?'刷图':'首领'}输出</small>}<small>等级 {level}{entry.level!==level&&'（宝石 '+entry.level+'）'} · 辅助 {entry.supports.length}
            {entry.weaponSet&&' · 仅 '+weaponLabel(entry.weaponSet)}
            {!entry.enabled?' · 已停用':canReserve(entry)?' · 精魂 '+(r.total??'待定'):''}</small>
            {entry.enabled&&summary&&<small className="skillSummary">{minionAttack(entry.id)&&(r.auto?'自动 ':'')+r.count+' 个 · 每个'}{summary}</small>}</span>
          </button>
        })}
      </section>
      {native?<section className="skillEditor">
        <nav><h2>{native.skill.name}</h2><small>武器组 {weaponLabel(native.mode)} · {native.slot}</small></nav>
        <div className="gemIntro">
          <strong>{native.item.name||native.item.base} · 技能等级 {native.level}</strong>
          <SocketRow row={native}/>
          <small>辅助按武器组和技能分别保存，计入镶嵌总数。这里的连接不改变主技能、连招或弹药伤害。</small>
          {!native.enabled&&<small className="loss">该武器未生效，辅助暂不计入。</small>}
          {native.id.startsWith('Melee')&&<small>角色达到 36、64、90 级时分别解锁第 3、4、5 孔。</small>}
        </div>
        <LinkedSupports g={g} native={native} set={edit} connect={()=>toggle(false)}/>
      </section>:g?<Editor key={index+g.id} g={g} profile={profile} set={edit} remove={remove} connect={()=>toggle(false)}/>:
      <section className="gemStart"><nav><h2>选择第一颗技能宝石</h2></nav>
        <footer>下列法术可以预览单次击中。也可以在宝石库搜索其他技能。</footer>
        {Array.from(skills.values()).filter(s=>s.hits).map(s=><button className="gemRow" key={s.id} onClick={()=>addSkill(s)}>
          <GemIcon gem={s}/><span>{s.name}<small>{s.en}</small></span><small>{s.element} · 阶 {s.tier}　＋</small></button>)}
      </section>}
      <Finder current={g} native={native} pick={pick} toggle={toggle} addSkill={addSkill} connect={s=>{
        if(g&&!conflict(g,s,native?.skill,native?.limit)) edit({...g,supports:[...g.supports,s.id]})
      }}/>
    </div>}
    <footer>数据参考社区 PoB 1.0 和 PoE2DB，国服版本待核对。角色与天赋在「天赋树」中设置。精魂总量可按游戏面板手填，武器组同时切换主副手和分组天赋。普通组按已镶嵌的辅助计数，停用技能仍保留计数。普通宝石实际孔数、特殊需求和触发条件需自行核对。</footer>
  </div>
}
