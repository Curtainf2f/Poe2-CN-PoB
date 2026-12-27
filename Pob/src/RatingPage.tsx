import {useContext,useMemo,useState} from 'react'
import type {Library} from './plans'
import {targets,weaponLabel,type Gear,type Item,type Slot} from './equipment'
import {Scenario} from './BattlePanel'
import {SectionLinks} from './SectionLinks'
import {ComboPanel} from './ComboPanel'
import {baseline,type Assessment} from './assessment'
import type {AttributeShift} from './attributePoints'
import {lifeDelaySeconds} from './battleRules'
import {skills} from './gems'
import {partsOf} from './mechanics'
import {resistanceCap,round} from './character'
import {unmodelled} from './totals'
import {areaText} from './output'
import {measures,percent,rateSwap,trials,unidentified,type Preferences} from './rating'
import {Icon} from './Icon'
import {Card} from './Card'
import {ItemInput,titleOf,type Candidate,type Inspect} from './RatingInputs'
import {RatingSummary,SceneGains,useRating} from './GlobalRating'
import {PricePanel,useValuation,type Prices} from './PricePanel'
import {ComparisonPanel} from './ComparisonPanel'
import {AppliedJewel,socketLabel} from './JewelSockets'
import {jewelTarget,rateJewel,type JewelScore} from './jewelRating'
import {OnlinePrice,useOnlinePrice} from './OnlinePrice'
import './rating.css'

export type {Candidate}
type Stats=ReturnType<typeof measures>
type Rating=ReturnType<typeof rateSwap>
const direction=(delta:number)=>round(delta)>0?'gain':round(delta)<0?'loss':'same'
const signed=(v:number)=>(round(v)>0?'+':'')+round(v)
const fmt=(v?:number|null)=>v===Infinity?'∞':v!=null&&Number.isFinite(v)?String(round(v)):'—'
function Delta({value}:{value?:number|null}){
  return value==null?<span className="same">—</span>:<span className={direction(value)}>{signed(value)}%</span>
}
function Pair({a,b,unit=''}:{a?:number|null,b?:number|null,unit?:string}){
  return <span className="ratingPair">{fmt(a)}{unit}{b!==undefined&&<> → <span>{fmt(b)}{unit}</span></>}</span>
}

function Defence({before,after,rating,opts}:{before:Stats,after?:Stats,rating?:Rating,opts:Preferences}){
  const a=before.survival,b=after?.survival
  const peak=Math.max(1,...[...a.lines,...b?.lines??[]].map(l=>l.limit).filter(Number.isFinite))
  const position=(n:number)=>Math.min(100,n*100/peak)+'%'
  const weak=b?.weakest??a.weakest
  return <section className="survival">
    <nav><h2>防御与一击线</h2><small>单击原伤 {a.hit} · {opts.element==='全部'?'五类等概率':opts.element}</small></nav>
    <div className="lifeOverview">
      <div><small>平均可承受原伤</small><Pair a={a.mean} b={b?.mean}/>{rating&&<Delta value={rating.mean}/>}</div>
      <div><small>最低一击线 · {weak.type}</small><Pair a={a.weakest.limit} b={b?.weakest.limit}/>{rating&&<Delta value={rating.limit}/>}</div>
    </div>
    <div className="thresholds">
      <div className="limitRow limitLabels"><span>伤害</span><span>减免后单击</span><span>一击线 · 当前{b&&' → 试穿'}</span><span>{b?'变化':'余量'}</span></div>
      {a.lines.map((l,i)=>{
        const next=b?.lines[i],line=next??l
        return <div key={l.type} className={'limitRow'+(l.included?'':' ignored')} data-element={l.type}>
          <span><i/>{l.type}</span><Pair a={l.taken} b={next?.taken}/>
          <div className="limitBar">
            <Pair a={l.limit} b={next?.limit}/>
            <div><div style={{width:position(line.limit)}}/>
              {next&&<i style={{left:position(l.limit)}}/>}</div>
          </div>
          {line.limit===Infinity?<span className="gain">{line.immune?'免疫':'无上限'}</span>:line.limit<=a.hit?<em className="loss">可致命</em>:next?<Delta value={percent(l.limit,next.limit)}/>:<span>{signed(l.limit-a.hit)}</span>}
        </div>
      })}
    </div>
    <div className="defNotes">
      {rating?.lost.length?<em>一击线下降 · {rating.lost.map(l=>l.type).join('、')}</em>:null}
      <small>一击线为满血满盾下可立即致命的原始单击伤害，不计闪避、格挡和偏转。{b&&'白线标记试穿前数值。'}</small>
      {(a.delayedLifePercent>0||!!b?.delayedLifePercent)&&<small>防御流派使击中造成的生命损失有 <Pair a={a.delayedLifePercent} b={b?.delayedLifePercent} unit="%"/> 在随后 {lifeDelaySeconds} 秒内扣除。平均承伤仍计全额。
        {b?'试穿后':'当前'}满盾承受一次{weak.type}测试击中，立即失去 {fmt(weak.instantLife)} 生命，随后每秒失去 {fmt(weak.delayedPerSecond)} 生命。</small>}
      <small>平均承伤{opts.avoid?<>按命中值 {a.accuracy} 估算，闪避 <Pair a={a.evade} b={b?.evade} unit="%"/>，格挡 <Pair a={a.block} b={b?.block} unit="%"/>。</>:'按必定命中且未格挡、未偏转估算。'}</small>
      {opts.avoid&&<small>偏转几率 <Pair a={a.deflect} b={b?.deflect} unit="%"/>，成功时阻挡 <Pair a={a.prevented} b={b?.prevented} unit="%"/>，平均减伤 <Pair a={a.deflectReduction} b={b?.deflectReduction} unit="%"/>。</small>}
    </div>
  </section>
}

function Travel({before,after,rating}:{before:Stats,after?:Stats,rating?:Rating}){
  const a=before.travel,b=after?.travel
  const aps=a.weapon!=null||!!a.chosen
  return <section className="travelData">
    <nav><h2>跑图效率</h2>{rating&&<Delta value={rating.travel}/>}</nav>
    <div className="ratingPad">
      <div>移速倍率<Pair a={a.walk} b={b?.walk} unit="%"/>{rating&&<Delta value={rating.walk}/>}</div>
      <div>{a.chosen?a.chosen.name+' / 秒':aps?'攻击次数 / 秒':'攻速倍率'}<Pair a={aps?a.dash:100*a.dash!}
        b={!b?undefined:rating?.dash==null?null:aps?b.dash:100*b.dash!} unit={aps?'':'%'}/>{rating&&<Delta value={rating.dash}/>}</div>
      {a.teleport?<><div>闪现冷却<Pair a={a.cooldown||null} b={b?b.cooldown||null:undefined} unit=" 秒"/></div>
        <div>闪现米数 / 秒<Pair a={a.blinkRate} b={b?.blinkRate}/>{rating&&<Delta value={rating.blink}/>}</div></>:
        <div>冷却回复<Pair a={a.blink} b={b?.blink} unit="%"/>{rating&&<Delta value={rating.blink}/>}</div>}
      <small>{a.chosen?'位移按已选技能动作与冷却上限估算。':'位移按武器攻速与全局速度估算。'}
        {a.teleport?'闪现按宝石距离和冷却估算。':'传送按冷却回复频率估算。'}未模拟地形、前摇与资源消耗。</small>
    </div>
  </section>
}

function AttributeChanges({start,result}:{start:ReturnType<typeof baseline>,result?:Assessment|null}){
  const p=start.before,next=result?.after
  const notes=new Set([...(result?.notes??[]),...p.extra.flatMap(e=>e.lines),...next?.extra.flatMap(e=>e.lines)??[]])
  for(const e of [...p.excluded,...next?.excluded??[]]){
    if(unmodelled(e))notes.add(e.slot+' · '+e.raw+'（'+e.reason+'）')
  }
  const rows=p.rows.map((r,i)=>({name:r.name,from:r.value,to:next?.rows[i].value,unit:r.percent?'%':''}))
  rows.push({name:'剩余精魂',from:p.spirit.left,to:next?.spirit.left,unit:''})
  return <section className="ratingChanges">
    <nav><h2>角色属性</h2><small>抗性缺口按各项抗性上限计算</small></nav>
    <div className="changeGrid">
      {rows.filter(r=>r.name.includes('抗性')||['生命上限','能量护盾上限','剩余精魂','护甲','闪避值','偏转值'].includes(r.name)||
        r.to!=null&&r.from!==r.to).map(r=>{
        const gap=r.name.includes('抗性')?Math.max(0,resistanceCap(next??p,r.name.slice(0,2))-(r.to??r.from)):0
        return <div key={r.name}><small>{r.name.replace('上限','')}{gap>0&&<em> 缺 {gap}%</em>}</small>
          <Pair a={r.from} b={r.to} unit={r.unit}/>
          {r.to!=null&&r.to!==r.from&&<span className={direction(r.to-r.from)}>{signed(r.to-r.from)}</span>}</div>
      })}
    </div>
    {!!notes.size&&<details><summary>未计入与待复核 · {notes.size} 项</summary>
      {[...notes].map(s=><small key={s}>{s}</small>)}</details>}
  </section>
}

type Props=Prices&{library:Library,candidate?:Candidate,inspect:Inspect,craft:(item:Item)=>void,
  equip:(items:Item[],gear:Gear,id:number,shift?:AttributeShift)=>void,
  equipJewel:(items:Item[],hole:number,id:number,item?:number)=>void}
export function RatingPage({library,candidate,inspect,equip,equipJewel,quotes,setQuotes,craft}:Props){
  const {items,plans,active}=library,plan=plans[active]
  const scenario=useContext(Scenario)
  const {c,group,choice,combo,dpsLabel}=scenario
  const {opts:o}=useRating()
  const idx=candidate?items.indexOf(candidate.item):-1
  const item=candidate?.source==='装备库'&&idx<0?undefined:candidate?.item
  const pool=useMemo(()=>item&&idx<0?[...items,item]:items,[item,items,idx])
  const start=useMemo(()=>baseline(pool,plan,c,group,choice,undefined,combo,'cycles',library),[library,pool,plan,c,group,choice,combo])
  const itemId=idx<0?items.length:idx
  const options=useMemo(()=>item?trials(start,itemId):[],[start,item,itemId])
  const {target,before:p,active:skill}=start
  const isJewel=item?.category==='珠宝'
  const socket=useMemo(()=>isJewel&&!unidentified(item)?jewelTarget(p.route,itemId,candidate?.hole):undefined,
    [p,itemId,item,isJewel,candidate?.hole])
  const jewel=useMemo(()=>socket?rateJewel(start,o,socket.id,socket.item):undefined,[socket,start,o])
  const [last,record]=useState<{candidate:Candidate,score:JewelScore}>()
  const before=useMemo(()=>measures(p,p.gear,pool,start,o),[p,pool,start,o])
  const evaluated=useMemo(()=>options.map(t=>{
    if(!t.result)return {...t,after:undefined,rating:undefined}
    const after=measures(t.result.after,t.next,pool,start,o)
    return {...t,after,rating:rateSwap(start,t.next,before,after,t.result,o)}
  }),[options,pool,start,o,before])
  const eligible=evaluated.filter(v=>v.rating&&v.rating.score!=null&&!v.result?.issues.length&&!v.rating.unavailable.length)
  const best=eligible.sort((a,b)=>b.rating!.score!-a.rating!.score!)[0]
  const selected=evaluated.find(v=>v.slot===candidate?.slot)??best??evaluated.find(v=>v.result)??evaluated[0]
  const result=jewel?.result??selected?.result,rating=jewel?.summary.rating??selected?.rating,after=jewel?.after??selected?.after
  const rotation=result?.reference??start.rotation
  const worn=selected&&!selected.affected.length&&!selected.blocked
  const equipButton=candidate&&socket&&jewel?socket.id!=null&&<button className="primary" onClick={()=>{
    if(socket.id==null)return
    const next:Candidate={...candidate,source:'装备库',hole:socket.id}
    inspect(next)
    record({candidate:next,score:jewel.summary})
    equipJewel(pool,socket.id,itemId,socket.item)
  }}>{idx<0?'入库并':''}{jewel.summary.action}珠宝</button>:candidate&&selected&&<button className="primary" disabled={!result||worn}
    title={selected.blocked||(idx<0?'加入装备库并装备到当前方案':'装备到当前方案')}
    onClick={()=>{
      inspect({...candidate,source:'装备库',slot:selected.slot})
      equip(pool,selected.next,itemId,result?.attributeShift)
    }}>{worn?'已装备':result?.issues.length?'规划装备':'装备'}{result?.attributeShift&&'并调点'} · {selected.slot}</button>
  const notice=rotation?start.notice:scenario.notice||start.notice
  const cols=[['输出',rating?.output,o.dps],['生存',rating?.defence,o.defence],['跑图',rating?.travel,o.travel]] as const
  const nameOf=(id?:number)=>id==null?'空位':'#'+(id+1)+' '+(pool[id].base||pool[id].name)
  const gaps=rating?.lethal.map(l=>l.type)
  const pricing=useValuation(quotes,isJewel?undefined:item)
  const live=useOnlinePrice(item)
  const scoreLabel=jewel?jewel.summary.action+(socket?.id==null?'':'后'):rating?.verdict==='推荐换上'&&(!plan.skills||notice||item?.unmatched.length||item?.unknownElements.length)?
    '需复核':rating?.verdict
  return <>
    <SectionLinks sections={[['装备输入','.ratingInput'],['评分','.ratingMain'],['防御','.survival'],[isJewel?'珠宝':'估价','.ratingSide']]}/>
    <div className="ratingPage">
    <ItemInput items={items} id={idx} inspect={inspect}>
      <small>　{target.name} Lv.{target.level}{rotation?' · 技能连招':skill?' · '+skills.get(skill.g.id)!.name:''}</small>
      <h2>{item?titleOf(item):'等待复制装备'}</h2>
      {rating&&after?<><div><strong>{scoreLabel}</strong><Delta value={rating.score}/>{equipButton}</div>
        <div>{cols.map(([title,value])=><span key={title}>{title} <Delta value={value}/></span>)}</div>
        <div>最低一击线 · {after.survival.weakest.type} <Pair a={before.survival.weakest.limit} b={after.survival.weakest.limit}/></div>
        {result?.issues.length?<em>{result.issues.join('，')}</em>:!!gaps?.length&&<em>{gaps.join('、')} 新增致命风险</em>}
        {result?.attributeShift&&<em>{result.attributeShift.note}</em>}
      </>:item&&<em>{selected?.blocked||'此装备无法评估'}</em>}
      <small>{isJewel?(socket?.id==null?'未点亮珠宝孔':'珠宝孔 #'+socket.id):live.summary?'国服严格挂牌 · '+live.summary:pricing.summary?'手填挂牌 · '+pricing.summary:'国服参考挂牌 · 暂无估价'}</small>
    </ItemInput>
    <div className="ratingOverview">
      <section><RatingSummary/></section>
      <Travel before={before} after={after} rating={rating}/>
    </div>
    <div className="ratingMain">
      <section className="report">
        <div className="ratingHero" aria-live="polite">
          <Icon slot={item&&targets(item)[0]}/>
          <div><small>{item?[item.rarity,item.category,candidate?.source,idx<0?'':'#'+(idx+1),
            candidate?.at?new Date(candidate.at).toLocaleTimeString('zh-CN'):''].filter(Boolean).join(' · '):'当前方案 · '+plan.name}</small>
            <h2>{item?titleOf(item):'等待复制装备'}</h2></div>
          {equipButton}
          {item&&<button onClick={()=>craft(item)}>装备打造</button>}
          {item&&<button onClick={()=>inspect()}>清空</button>}
        </div>
        {last&&last.candidate===candidate&&<AppliedJewel score={last.score}/>}
        {socket&&jewel&&<div className="jewelBox">
          {socket.id==null?<small>按一个空孔试算，未扣开孔点数。请先在天赋树点亮共享珠宝孔。</small>:
            socket.current!=null?<strong>珠宝孔 #{socket.id} · 拆卸后保留天赋点和库内珠宝</strong>:
            <label>目标珠宝孔
              <select aria-label="评估珠宝孔" value={socket.id} onChange={e=>inspect({...candidate!,hole:+e.target.value})}>
                {socket.sockets.map(id=><option key={id} value={id}>#{id} · {socketLabel(p.route,id,pool)}</option>)}
              </select>
            </label>}
          <div>{jewel.summary.removed??'空孔'} → {jewel.summary.incoming??'空孔'}</div>
          {!!jewel.summary.unknown.length&&<small className="loss">未计入 · {jewel.summary.unknown.join('、')}</small>}
        </div>}
        {evaluated.length>1&&<div className="ratingTabs">
          {evaluated.map(t=><button key={t.slot} aria-pressed={t.slot===selected.slot} onClick={()=>inspect({...candidate!,slot:t.slot})}>
            {t.slot} {best===t&&best!==selected&&<small>推荐部位 </small>}{t.blocked?'冲突':t.result?.issues.length?'暂不可用':t.rating?.verdict==='资料不足'?'资料不足':<Delta value={t.rating?.score}/>}
          </button>)}
        </div>}
        {rating&&result?<div className="scoreLine" aria-live="polite">
          <div className="totalScore"><small>综合评分 · {scoreLabel}</small><Delta value={rating.score}/></div>
          {cols.map(([title,value,weight])=><div key={title}><small>{title} <span>权重 {weight}</span></small><Delta value={value}/></div>)}
        </div>:item?<div className="ratingAlert">{selected?.blocked||(unidentified(item)?'未鉴定，仅可查看可见信息。':'暂未适配此装备类别。')}</div>:
        <div className="baseLine"><div><small>{dpsLabel}</small>{fmt(start.dps)}</div><div><small>平均承伤量</small>{fmt(before.survival.mean)}</div>
          <div><small>最低一击线</small>{fmt(before.survival.weakest.limit)}</div><div><small>移速倍率</small>{before.travel.walk}%</div></div>}
        <div className="reportBody">
          <SceneGains values={rating?.scenes}/>
          {!!rating?.affixAdjustment&&<small>词条修正 · 综合评分调整 {signed(rating.affixAdjustment)} 个百分点</small>}
          {result&&selected&&<small>{selected.affected.length?selected.affected.map(slot=>slot+' '+nameOf(p.gear[slot])+' → '+
            (selected.next[slot]==null?'空位':item?.base||item?.name)).join('　·　'):'当前已穿戴在此槽位'}</small>}
          {result?.attributeShift&&<strong>{result.attributeShift.note}。已按调整后评分，点击装备时同步修改当前方案。</strong>}
          {!item&&<small>粘贴一件装备或从装备库选择，查看各槽位的换装收益。试穿不会入库或改动方案。</small>}
          {!!result?.issues.length&&<div className="ratingAlert">仅供规划 · {result.issues.join('，')}</div>}
          {!!gaps?.length&&<div className="ratingAlert">换装后 {gaps.join('、')} 一击线降至测试伤害以内，可能被秒杀。</div>}
          {(jewel?.summary.outputNotice||notice)&&<em>{jewel?.summary.outputNotice||notice}</em>}
          {rating?.missing&&<em>部分指标缺少基准或无法计算，已按其余有效权重重算。</em>}
          {rating?.score==null&&result&&<em>没有可加权的指标，请核对权重和技能。</em>}
          {!!rating?.unavailable.length&&<em role="alert">{rating.unavailable.join('、')} · 换装后输出技能不可用，请检查武器和连招。</em>}
          {!!rating?.losses.length&&<em>{rating.losses.join('、')} · 秒伤或范围下降</em>}
          {result?.damage?.to===null&&<em>{result.rotation?.error?'试穿后 · '+result.rotation.error:'试穿后主技能无法计算，请核对武器和技能要求。'}</em>}
          {result?.notes.filter(s=>s.includes('精魂')||s.includes('角色等级')).map(s=><em key={s}>{s}</em>)}
          <div className="ratingContext">
            <div>{rotation?<strong>连招秒伤　<Pair a={rotation.dps} b={result?.damage?.to}/></strong>:skill?<>{skills.get(skill.g.id)!.name} · 第 {skill.index+1} 组 · {partsOf(skill.g.id)[skill.selected]?.name??'默认'}
              <strong>　秒伤 <Pair a={skill.sim.total} b={result?.damage?.to}/></strong></>:'未配置可计算的输出技能'}
              {rating&&<>　<Delta value={rating.dps}/></>}
              {!!skill?.sim.minions.length&&<small>其中召唤物秒伤 <Pair a={skill.sim.minionDps} b={result?.damage?.minions?.to}/></small>}
              <small>技能范围 {areaText(start.area)}{result?.damage&&<> → {areaText(result.damage.area.to)}　<Delta value={rating?.area}/></>}</small>
              <small>{start.area==null?o.area===100?'当前场景无范围数据，本项不计分':'无范围数据，仅按'+dpsLabel+'计分':
                '范围 '+o.area+'% · '+dpsLabel+' '+(100-o.area)+'%'}　武器组 {weaponLabel(p.loadout.mode)} · {target.name} Lv.{target.level} · {rotation?'完整循环均值':c.seconds+' 秒'}</small></div>
            <button onClick={scenario.open}>战斗设置 →</button>
          </div>
        </div>
      </section>
      <ComparisonPanel library={library} item={item} params={[start,o,selected,jewel]}/>
      <ComboPanel before={rotation} after={result?.rotation}/>
      <Defence before={before} after={after} rating={rating} opts={o}/>
      <AttributeChanges start={start} result={result}/>
    </div>
    <div className="ratingSide">
      <OnlinePrice library={library} item={item} slot={isJewel?undefined:selected?.slot} live={live}/>
      {item&&<section className="ratingCard">
        <Card item={item} plan={plan}/>
        <details><summary>装备原文</summary><pre>{item.raw}</pre></details>
      </section>}
      {!isJewel&&<PricePanel item={item} quotes={quotes} setQuotes={setQuotes} pricing={pricing}/>}
      <section><details><summary>计算方法与限制</summary>
        <small>综合变化按输出、防御、跑图的相对变化加权。刷图与首领战各自计算范围和秒伤提升，再加权合并。防御使用首领战条件，跑图使用刷图条件。防御按平均承伤量和所选类型中最低的一击线加权。</small>
        <small>平均承伤量按每次单击消耗的生命与护盾比例估算。混沌按一半护盾计算，护甲按击中大小计算。计入已识别的抗性上限、闪避与格挡限制，按各部分实际承受的伤害类型计算转伤，不包含持续回复。</small>
        <small>跑图基于移速、攻击频率和冷却回复的相对变化。双持取平均攻击间隔，没有武器面板时仅比较全局攻速。设置按本机方案保存。</small>
      </details></section>
    </div>
  </div></>
}
