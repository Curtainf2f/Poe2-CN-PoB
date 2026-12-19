import {useMemo,useState} from 'react'
import {goals,type Goal,type TradeRow,type TradeSlot} from './tradeGains'
import {ranked,scale} from './tradeSearch'
import {speedId} from './tradeScoring'
import {localService} from './runtime'

const sources:Record<string,string>={explicit:'显式',implicit:'固有',rune:'符文',desecrated:'渎灵',trial:'仅试算'}
const kinds=Object.keys(sources)
const source=(id:string)=>sources[id.split('.')[0]]
type Settings={required?:Record<string,number>,ids:string[],effects:string[],fixed:boolean,excluded:string[],multipliers:Record<string,number>}
const defaults:Settings={ids:[],effects:[],fixed:false,excluded:[],multipliers:{}}
function readSettings(key:string):Settings{
  try{
    const value=JSON.parse(localStorage.getItem(key)??'null')
    if(Array.isArray(value))return {...defaults,ids:value}
    if(Array.isArray(value?.ids)&&Array.isArray(value.effects))
      return {required:value.required,ids:value.ids,effects:value.effects,fixed:value.fixed===true,
        excluded:Array.isArray(value.excluded)?value.excluded:[],
        multipliers:Object.fromEntries(Object.entries(value.multipliers??{}).filter((v):v is [string,number]=>typeof v[1]==='number'&&v[1]>0&&v[1]<=10))}
  }catch{}
  return defaults
}

export function useTradeSettings(planKey:string,slot:TradeSlot,part:string,rate:number){
  const key='pob.cn.trade.zero.1.'+JSON.stringify([planKey,slot,part])
  const [edits,store]=useState<Record<string,{settings:Settings,failed:boolean}>>({})
  const settings=useMemo(()=>edits[key]?.settings??readSettings(key),[edits,key])
  const {effects,fixed,excluded,multipliers}=settings
  const rules=useMemo(()=>({effects:new Set(effects),fixedRate:fixed?rate:undefined,excluded:new Set(excluded),multipliers}),
    [effects,fixed,rate,excluded,multipliers])
  function save(settings:Settings){
    let failed=false
    try{
      if(Object.keys(settings.required??{}).length||settings.ids.length||settings.effects.length||settings.fixed||settings.excluded.length||Object.keys(settings.multipliers).length)
        localStorage.setItem(key,JSON.stringify(settings))
      else localStorage.removeItem(key)
    }catch{failed=true}
    store({...edits,[key]:{settings,failed}})
  }
  return {settings,save,rules,rate,failed:edits[key]?.failed}
}

export function tradeWeights({settings,save,rules,rate,failed}:ReturnType<typeof useTradeSettings>,rows:TradeRow[],goal:Goal){
  const {ids,effects,fixed}=settings
  const banned=rows.filter(r=>rules.excluded.has(r.effect))
  const muted=rows.filter(r=>!rules.excluded.has(r.effect)&&(ids.includes(r.id)||rules.effects.has(r.effect)))
  const ignored=new Set([...muted,...banned].map(r=>r.id))
  const positive=ranked(rows,goal,ignored,rules.multipliers)
  const selected=positive.filter(r=>!r.id.startsWith('trial.'))
  const other=rows.filter(r=>!ignored.has(r.id)&&!(Number(r[goal])>0))
  function skipSource(id:string){
    save({...settings,ids:[...ids,id]})
  }
  // The pasted market page may combine sources. Trial preferences must
  // therefore apply by effect, even if the search only matched one source.
  function update(matches:TradeRow[],mode:'zero'|'exclude'|'restore'|'fixed'){
    // Re-enabling one market source must preserve other muted sources
    // and the multiplier applied to the entire effect.
    const affected=new Set(matches.filter(r=>mode!=='restore'||rules.effects.has(r.effect)||rules.excluded.has(r.effect)).map(r=>r.effect))
    const next=new Set(effects)
    const excluded=new Set(settings.excluded)
    const multipliers={...settings.multipliers}
    for(const id of affected){
      if(mode==='zero'||mode==='fixed')next.add(id)
      else next.delete(id)
      if(mode==='exclude')excluded.add(id)
      else excluded.delete(id)
      delete multipliers[id]
    }
    const restore=new Set(matches.map(r=>r.id))
    for(const row of rows)if(affected.has(row.effect))restore.add(row.id)
    save({...settings,ids:ids.filter(id=>!restore.has(id)),effects:[...next],excluded:[...excluded],multipliers,
      fixed:affected.has(speedId)?mode==='fixed':fixed})
  }
  function multiply(row:TradeRow,n:number){
    if(n===0)return update([row],'zero')
    const multipliers={...settings.multipliers}
    if(n===1)delete multipliers[row.effect]
    else multipliers[row.effect]=n
    save({...settings,multipliers})
  }
  function speed(mode:string){
    update(rows.filter(r=>r.effect===speedId),mode==='actual'?'restore':mode==='affix'?'zero':mode==='fixed'?'fixed':'exclude')
  }
  return {positive,selected,muted,banned,other,rules,rate,update,multiply,skipSource,speed,reset:()=>save({...defaults,required:settings.required}),failed}
}

type Props=ReturnType<typeof tradeWeights>&{goal:Goal,cap:number,slot:TradeSlot,attack:boolean,preparing:boolean}
type Tab='value'|'muted'|'other'|'excluded'

export function TradeWeights({positive,selected,muted,banned,other,rules,rate,update,multiply,skipSource,speed,reset,failed,goal,cap,slot,attack,preparing}:Props){
  const [query,search]=useState('')
  const [tab,show]=useState<Tab>('value')
  const [ascending,sort]=useState(false)
  const term=query.trim()
  const take=Math.min(selected.length,cap)
  const max=positive[0]?.gain||1
  const zero=tab==='muted',excluded=tab==='excluded',restore=zero||excluded
  const customized=Object.keys(rules.multipliers).length
  const list=zero?muted:excluded?banned:tab==='other'?other:positive
  const matches=list.filter(r=>r.text.includes(term)||source(r.id).includes(term)||term==='攻速'&&r.effect===speedId)
  const picked=new Map(selected.slice(0,take).map(r=>[r.id,r.weight]))
  function switchTo(t:Tab){show(t);search('')}
  function change(items:TradeRow[],ban=false){
    update(items,restore?'restore':ban?'exclude':'zero')
    if(tab!=='value'&&list.every(r=>items.some(item=>item.id===r.id||
      item.effect===r.effect&&(rules.effects.has(r.effect)||rules.excluded.has(r.effect)))))switchTo('value')
    if(items.length===matches.length)search('')
  }
  if(!preparing&&!positive.length&&!muted.length&&!banned.length&&!other.length&&!attack)return null
  const speedMode=rules.excluded.has(speedId)?'exclude':rules.fixedRate?'fixed':rules.effects.has(speedId)?'affix':'actual'
  return <section className="tradeTable">
    <details className="guideHelp">
      <summary><strong>词条权重与排除</strong> · {slot} · {goals[goal]}　{preparing?'正在试算…':<>{localService?'传统搜索':'市集'}加权 {take} / {cap} 项
        {!!customized&&<em>　自定义 {customized} 项</em>}
        {!!rules.excluded.size&&<em>　已排除 {rules.excluded.size} 项</em>}
        {!!muted.length&&<em>　已归零 {muted.length} 项</em>}</>}</summary>
      {!preparing&&<>
      <div className="weightTools">
        <div className="guidePresets">
          <button aria-pressed={tab==='value'} onClick={()=>switchTo('value')}>价值榜 {positive.length}</button>
          <button aria-pressed={zero} disabled={!muted.length} onClick={()=>switchTo('muted')}>已归零 {muted.length}</button>
          {!!banned.length&&<button aria-pressed={excluded} onClick={()=>switchTo('excluded')}>已排除 {rules.excluded.size}</button>}
          {!!other.length&&<button aria-pressed={tab==='other'} onClick={()=>switchTo('other')}>其他 {other.length}</button>}
        </div>
        <input type="search" aria-label="筛选加权词缀" placeholder="搜索属性或来源" value={query} onChange={e=>search(e.target.value)}/>
        {term?<><button disabled={!matches.length} onClick={()=>change(matches)}>{restore?'恢复':'归零'}匹配的 {matches.length} 项</button>
          {!restore&&<button disabled={!matches.length} onClick={()=>change(matches,true)}>排除匹配</button>}</>:
          (restore||customized>0||banned.length>0)&&<button onClick={()=>{reset();switchTo('value')}}>全部恢复</button>}
        {attack&&<label>攻速<select aria-label="攻速计分" value={speedMode} onChange={e=>{speed(e.target.value);switchTo('value')}}>
          <option value="actual">跟随评分设置</option>
          <option value="affix">只忽略攻速词缀</option>
          <option value="exclude">排除带攻速的装备</option>
          <option value="fixed">统一为 {rate} 次/秒</option>
        </select></label>}
      </div>
      <div className="weightList" key={JSON.stringify([tab,term,ascending])}>
        <small>取消勾选仅移除此来源的市集权重。「忽略收益」将该属性的所有来源归零。「过滤装备」排除含该词条的装备。</small>
        <div className="tradeRow tradeHead"><span>市集 · 来源</span><span>属性</span>
          <span>{tab!=='value'?'每点价值':<button onClick={()=>sort(!ascending)}>每点{goals[goal]} {ascending?'↑':'↓'}</button>}</span>
          <span>市集权重</span><span>倍率 / 操作</span></div>
        {(!zero&&ascending&&tab==='value'?[...matches].reverse():matches).map(r=>{
          const local=r.id.startsWith('trial.'),off=rules.effects.has(r.effect)
          const multiplier=rules.multipliers[r.effect]??1
          const gain=off?0:r[goal]==null?null:r[goal]*multiplier
          return <div className={'tradeRow'+(zero||tab==='other'?' tradeOff':'')} key={r.id} title={r.id}>
            <span><input type="checkbox" title="仅切换此来源的市集加权" checked={tab==='value'&&!local} disabled={off||local||excluded||tab==='other'}
              onChange={()=>zero?change([r]):skipSource(r.id)} aria-label={'市集加权 '+source(r.id)+' '+r.text}/>
              <b className={'tradeKind'+kinds.indexOf(r.id.split('.')[0])}>{source(r.id)}</b></span>
            <span>{r.text}{zero&&<small>{off?' · 试穿已归零':' · 仅市集'}</small>}</span>
            <span>{gain==null?'—':(gain>0?'+':'')+Number(gain.toFixed(5))+'%'}{tab==='value'&&gain!=null&&<i style={{width:(100*gain/max)+'%'}}/>}</span>
            <span>{zero?0:excluded?'排除':local||tab==='other'?'—':picked.get(r.id)??'待补'}</span>
            <span className="affixActions">
              {!restore&&tab==='value'&&<input key={multiplier} type="number" min="0" max="10" step="any" defaultValue={multiplier}
                aria-label={'权重倍率 '+source(r.id)+' '+r.text} title="0 到 10 倍，按回车或点击别处应用"
                onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
                onBlur={e=>{
                  const n=e.target.valueAsNumber
                  if(!(n>=0&&n<=10))e.target.value=String(multiplier)
                  else if(n!==multiplier)multiply(r,n)
                }}/>}
              <button title={restore?'恢复此项规则':'忽略同属性所有来源的收益，保留装备'} onClick={()=>change([r])}>{restore?'恢复':'忽略收益'}</button>
              {!restore&&<button title="过滤含此词条的装备" onClick={()=>change([r],true)}>过滤装备</button>}
            </span>
          </div>
        })}
        {!matches.length&&<footer>{term?'没有匹配的词缀。':zero?'已恢复，可返回价值榜。':'当前没有正收益词缀，可查看「已归零」和「其他」。'}</footer>}
      </div>
      <div className="tradeNotes">
        <span>倍率 0–10，默认 1。按回车应用到同属性的所有来源。倍率改变搜索权重和候选排序，实际增幅保留原值。排除会隐藏带该词条的装备。</span>
        {localService&&<span>自适应搜索会按倍率调整每轮权重，表中列出传统搜索权重。</span>}
        <span>取消勾选只影响这一来源的市集权重。「忽略收益」会把同一属性的所有来源从搜索加权和换装评分中一起移除。</span>
        {attack&&<span className="guideNote">{speedMode==='exclude'?'过滤带攻速词条的装备，保留武器基础攻速。':speedMode==='actual'?'攻速词条按全局权重计入综合提升。权重为 0% 时，单项排名也忽略攻速词条，保留武器基础攻速。':
          (speedMode==='affix'?'保留基底攻速，扣除已识别的攻速加成。':'当前槽位和候选统一按每秒 '+rate+' 次攻击计分。')+'市集改用词缀补搜，已导入装备会重新排名。'}</span>}
        <span>{tab==='other'?'其他项在当前目标下无提升或无法估算。':'市集权重为每点增幅 × '+scale+'，超出容量的词缀依次递补。'}{attack&&'仅试算项没有唯一市集编号。'}
          {failed?<em>设置仅本次有效。</em>:'设置按方案、部位和装备类型记住。'}</span>
      </div>
      </>}
    </details>
  </section>
}
