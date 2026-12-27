import {entries,gemKinds,ticketKinds,highlight,tones,type Kind,type Highlights} from './filterHighlights'
import {inspectDrop,type Filter,type FilterSettings} from './itemFilter'
import {labelBackground} from './filterRules'

type Props={filter:Filter,prefs:FilterSettings,change:(patch:Partial<FilterSettings>)=>void}
export function HighlightSettings({filter,prefs,change}:Props){
  const {plan}=filter,opts=prefs.highlights
  function row(k:Kind){
    const e=entries[k],v=opts[k]??{},label=e.label
    function update(patch:Highlights[Kind]){
      change({highlights:{...opts,[k]:{...v,...patch}}})
    }
    const key=k==='skill'?'minSkill':k==='spirit'?'minSpirit':undefined
    const auto=e.market&&v.hide==null
    const market=e.market?inspectDrop(filter,{name:label,en:e.en,rarity:'普通',stack:1}).rule:undefined
    const priced=market?.style?.category?market.style:undefined
    const level=k==='skill'||k==='spirit'?plan[k]:v.min??1
    const levels=key?[level,...[19,20].filter(n=>n>level)]:e.trial&&level<75?[level,75]:[level]
    return <div className="highlightRow" key={k}>
      <strong>{label}</strong>
      {key?<label>最低等级
        <select aria-label={label+'最低等级'} value={prefs[key]??''} onChange={ev=>change({[key]:Number(ev.target.value)||undefined})}>
          <option value="">自动{prefs[key]==null?' · '+level+' 级':''}</option>
          {Array.from({length:20},(_,i)=><option key={i} value={i+1}>{i?i+1+' 级':'1 级 · 全留'}</option>)}
        </select>
      </label>:<label>掉落
        <select aria-label={label+'显示方式'} value={auto?'auto':v.hide?'hide':'show'}
          onChange={ev=>update({hide:ev.target.value==='auto'?undefined:ev.target.value==='hide'})}>
          {e.market&&<option value="auto">跟随行情</option>}
          <option value="show">{e.market?'强制显示':'显示'}</option><option value="hide">隐藏</option>
        </select>
      </label>}
      {e.trial&&!v.hide&&<label>最低物等
        <input type="number" min={1} max={100} aria-label={label+'最低物等'} key={v.min??0} placeholder="1" defaultValue={v.min??''}
          onKeyDown={ev=>{if(ev.key==='Enter')ev.currentTarget.blur()}}
          onBlur={ev=>{
            const f=ev.currentTarget
            if(!f.value||f.validity.valid)update({min:f.valueAsNumber||undefined})
            else f.value=String(v.min??'')
          }}/>
      </label>}
      {market?.hide||v.hide?<small>{auto?'低于行情门槛，隐藏':'隐藏，不播放提示音'}</small>:<>
        <label>字色<select aria-label={label+'样式'} value={v.tone??e.tone} onChange={ev=>update({tone:ev.target.value as keyof typeof tones})}>
          {Object.entries(tones).map(([id,t])=><option key={id} value={id}>{t.label}</option>)}
        </select></label>
        {priced?<small>跟随{priced.band?priced.band+' 档':'暂无估价'}提醒</small>:<label>提示音<select disabled={!prefs.sound} aria-label={label+'提示音'} value={v.sound??''}
          onChange={ev=>update({sound:ev.target.value===''?undefined:Number(ev.target.value)})}>
          <option value="">默认</option>
          {Array.from({length:17},(_,i)=><option key={i} value={i}>{i||'静音'}</option>)}
        </select></label>}
        <div className="highlightSamples">{levels.map(n=>{
          const s=priced??highlight(k,opts,n)
          return <span key={n} className="dropLabel" style={{color:'rgb('+s.text+')',borderColor:'rgb('+s.border+')',background:labelBackground(s),textShadow:priced?'none':undefined,fontSize:s.size*.4}}>
            {priced?(s.band??'◆')+' · ':key||k==='support'?'✚ ':'■ '}{key?n+' 级':e.trial?'物等 '+n:label} · {prefs.sound&&s.sound?'音效 '+s.sound:'静音'}
          </span>
        })}</div>
      </>}
    </div>
  }
  function reset(kinds:readonly Kind[]){
    const highlights={...opts}
    for(const k of kinds)delete highlights[k]
    change({highlights,...(kinds===gemKinds?{minSkill:undefined,minSpirit:undefined}:{})})
  }
  return <>
    <details className="highlightSettings">
      <summary>宝石掉落　<small>技能 ≥ {plan.skill} 级　精魂 ≥ {plan.spirit} 级　辅助{opts.support?.hide?'隐藏':'显示'}</small></summary>
      {gemKinds.map(row)}
      <small>十字标记宝石，19 级起附短光柱。最低等级仅过滤未切割宝石。自动模式在开荒、起步和宽松档全留，成型只看价值时从 19 级起，换装时按启用组最低基础等级加一，最高 19 级，缺项全留。辅助开关控制未切割和普通辅助，已有行情的血脉辅助仍按行情处理。</small>
      <button onClick={()=>reset(gemKinds)}>恢复宝石默认设置</button>
    </details>
    <details className="highlightSettings">
      <summary>门票掉落　<small>巨灵币、贪婪战书、钥匙及终局门票</small></summary>
      {ticketKinds.map(row)}
      <small>金框标记门票。强制显示跳过低价隐藏，有报价时仍按价值档播放提示音、显示图标和光柱。巨灵币、贪婪战书按物等过滤，留空全留，75 物等起加强提示。任务物品优先保留。</small>
      <button onClick={()=>reset(ticketKinds)}>恢复门票默认设置</button>
    </details>
  </>
}
