import {useOption} from './usePreferences'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {baseRound,bestBases,checkRound,mismatchedBase,pickBases,roundSize,searchModes,searchRounds,type BasePick,type Scored,type Search,type SearchMode} from './tradeRounds'
import {goals,type Goal} from './tradeGains'
import {importListings,listingLimit,sortLabels,type Listing} from './tradeListings'
import {tradeLink,type Query} from './tradeSearch'

function DirectLink({league,query}:{league:string,query:Query}){
  const [url,setUrl]=useState<string>()
  useEffect(()=>{
    let active=true
    tradeLink(league,query).then(link=>{if(active)setUrl(link)}).catch(()=>{if(active)setUrl('')})
    return ()=>{active=false}
  },[league,query])
  const [state,change]=useState<'ready'|'copied'|'manual'>('ready')
  async function copy(url:string){
    try{
      await navigator.clipboard.writeText(url)
      change('copied')
    }catch{change('manual')}
  }
  if(url==='')return <footer><em>无法生成市集链接，请使用支持 gzip 压缩的新版浏览器。</em></footer>
  if(!url)return <footer>正在生成链接…</footer>
  return <div className="tradeDirect">
    <a className="primary" href={url} target="_blank" rel="noreferrer">打开国服市集 ↗</a>
    <button onClick={()=>copy(url)}>{state==='copied'?'已复制':'复制链接'}</button>
    {state==='manual'&&<label>请按 Ctrl+C 复制搜索链接
      <input aria-label="市集搜索链接" value={url} readOnly autoFocus onFocus={e=>e.currentTarget.select()} onClick={e=>e.currentTarget.select()}/>
    </label>}
  </div>
}


type Props={league:string,part:string,goal:Goal,pending:boolean,rows:Scored[],search?:Search,error:string,listings:Listing[],update:(v:Listing[])=>void}
type Step={count:number,skipped?:boolean,covered?:boolean}

export function TradeGuide({league,part,goal,pending,rows,search,error,listings,update}:Props){
  const [mode,setMode]=useOption<SearchMode>('guide','mode','normal')
  const [steps,setSteps]=useState<Step[]>([])
  const [sample,setSample]=useState(new Set<string>())
  const [frozen,freeze]=useState<BasePick[]>()
  const [limit,setLimit]=useOption('guide','limit',3)
  const [processed,mark]=useState<Step[]>([])
  const [complete,finish]=useState(false)
  const [message,report]=useState('')
  const [warning,warn]=useState('')
  const [reading,setReading]=useState(false)
  const input=useRef<HTMLTextAreaElement>(null)
  const rounds=search?searchRounds(search,mode):[]
  const index=steps.length
  const stage=complete?undefined:rounds[index]
  const pinned=search?.supplement?.pinned
  // Freeze the ranking on entry, after React has applied the last import.
  // Newly trialled items may move up the leaderboard, never the search queue.
  useLayoutEffect(()=>{
    if(stage?.byBase&&!pending&&!frozen)freeze(mode==='quick'?[]:bestBases(rows,sample))
  },[stage?.byBase,pending,frozen,mode,rows,sample])
  const picks=pickBases(frozen??[],limit,pinned)
  const nextBase=picks[processed.length]
  const current=stage?.byBase?(search&&nextBase?baseRound(search,nextBase.name):undefined):stage
  const queryKey=JSON.stringify([league,current?.query??search?.primary])
  const sort=current?.sort&&sortLabels[current.sort]
  const size=roundSize(mode)
  const samePage=current&&!current.byBase&&index>0&&current.query===rounds[index-1].query&&!steps[index-1].skipped
  function restart(next=mode){
    setMode(next)
    setSteps([])
    setSample(new Set())
    freeze(undefined)
    mark([])
    finish(false)
    report('')
    warn('')
  }
  function advanceBase(step:Step){
    const done=[...processed,step]
    mark(done)
    if(done.length===picks.length)setSteps([...steps,{count:done.reduce((n,s)=>n+s.count,0),skipped:done.every(s=>s.skipped)}])
  }
  function skip(){
    if(!current)return
    const step={count:0,skipped:true}
    if(current.byBase)advanceBase(step)
    else setSteps([...steps,step])
    warn('')
    report('已跳过「'+(current.query.type??current.name)+'」，已导入的候选仍保留。')
  }
  function receive(raw:string){
    try{
      const origin=raw.match(/《流放之路：降临》\s*-\s*([^\r\n]+)/)?.[1].trim()
      if(origin&&origin!==league){warn('复制的交易区与当前选择不同，请使用本轮链接。');return}
      const batch=importListings(raw,part,listings,current?.budgetQuery??current?.query??search?.primary,search?.rates)
      const result=current&&checkRound(current,batch,mode)
      if(current?.byBase&&mismatchedBase(current,batch)){
        report('本次未导入，请核对基底。')
        warn(result?.warning||'请复制本次补搜结果。')
        return
      }
      const info=[batch.found&&'本次识别 '+batch.found+(batch.shown?' / '+batch.shown:''),
        batch.matches>batch.shown&&'共匹配 '+batch.matches,batch.added&&'新增 '+batch.added,
        batch.duplicates&&'重复 '+batch.duplicates,batch.other&&'类型不符 '+batch.other,batch.outside&&'超出等级、预算或无法折算 '+batch.outside,
        batch.invalid&&'无法解析 '+batch.invalid,batch.overflow&&'超过 '+listingLimit+' 件上限，跳过 '+batch.overflow].filter(Boolean)
      report(info.join(' · '))
      if(!batch.found){warn('没识别到装备。请点市集「正在展示…」标题后再按 Ctrl+A、Ctrl+C。');return}
      if(batch.added){
        if(current&&batch.values.length){
          const source='第 '+(index+1)+' 轮 · '+current.name+(current.query.type?' · '+current.query.type:'')
          for(const added of batch.listings.slice(listings.length))added.source=source
        }
        update(batch.listings)
      }
      if(!current||!result){warn('');return}
      if(!current.byBase&&batch.keys.length)setSample(prev=>new Set([...prev,...batch.keys]))
      warn(result.warning)
      if(result.done){
        if(current.byBase){advanceBase({count:batch.values.length});return}
        const next=[...steps,{count:batch.values.length}]
        // Identical weights and all top hits meeting the floor prove that
        // the mixed query cannot add new hits within this round's limit.
        const mixed=search?.mixed
        if(current.sort==='sum'&&current.query===search?.weighted&&mixed&&rounds[index+1]?.query===mixed&&search.field&&search.threshold&&
          JSON.stringify(current.query.stats)===JSON.stringify(mixed.stats)&&
          batch.values.every(v=>v[sortLabels[search.field!]]>=search.threshold!)){
          next.push({count:batch.values.length,covered:true})
        }
        setSteps(next)
        if(result.full&&!current.continueOnFull&&(current.query===search?.primary||current.query===search?.weighted))finish(true)
      }
    }catch(e){warn((e as Error).message)}
  }
  useLayoutEffect(()=>{
    function paste(e:ClipboardEvent){
      if(!search||error||(e.target as Element)?.closest?.('input,[contenteditable],textarea:not(.tradePaste)'))return
      const raw=e.clipboardData?.getData('text/plain')
      if(!raw)return
      // A direct paste supersedes a pending clipboard request, even before
      // React has rendered the permission error and re-enabled the button.
      e.preventDefault()
      request.current++
      setReading(false)
      receive(raw)
    }
    document.addEventListener('paste',paste)
    return ()=>document.removeEventListener('paste',paste)
  })
  const request=useRef(0)
  useLayoutEffect(()=>{
    setReading(false)
    return ()=>{request.current++}
  },[index,mode,part,listings,processed,limit,error,queryKey])
  async function read(){
    const id=++request.current
    setReading(true)
    try{
      const text=await navigator.clipboard.readText()
      if(request.current===id)receive(text)
    }catch{
      if(request.current!==id)return
      warn('浏览器没有提供剪贴板内容。直接按 Ctrl+V 即可。')
      input.current?.focus()
    }finally{if(request.current===id)setReading(false)}
  }
  return <div className="guide">
    <div className="guideBar">
      <strong>{current?'② 搜集候选 · 第 '+(index+1)+' / '+rounds.length+' 轮':error?'② 搜集候选':complete?'② 已读完本轮匹配项':'② 搜集结束'}</strong>
      <select aria-label="搜索范围" value={mode} disabled={reading} onChange={e=>restart(e.target.value as SearchMode)}>
        {Object.entries(searchModes).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>
    </div>
    {error?<em role="alert">{error}</em>:<>
      {rounds.length>1&&!complete&&<div className="guideSteps">{rounds.map((r,i)=>
        <span key={r.name} aria-current={index===i?'step':undefined}>{i+1}　{r.name}
          {steps[i]?(steps[i].skipped?' · 已跳过':steps[i].covered?' · 已覆盖':' ✓ '+steps[i].count+' 件'):''}</span>)}</div>}
      {frozen&&picks.length>0&&<div className="guideBases">
        <div className="guideBar">
          <strong>{current?'依次补搜 '+(processed.length+1)+' / '+picks.length:'补搜记录'} · {goals[goal]}</strong>
          {!processed.length&&frozen.length>2&&<select aria-label="自动补搜基底数量" disabled={reading}
            value={limit} onChange={e=>setLimit(+e.target.value)}>
            {[2,3,4,5].map(n=><option value={n} key={n}>最多 {n} 种</option>)}
          </select>}
        </div>
        <div className="baseQueue">{picks.map((p,i)=>
          <div key={p.name} aria-current={i===processed.length?'step':undefined}>
            <strong>{i+1}. {p.name}{p.pinned?' · 手选':''}</strong>
            {p.count>0&&<small>前十 {p.top} 件 · 最高 +{Number(p.peak.toFixed(2))}%</small>}
            <small>{processed[i]?(processed[i].skipped?'已跳过':'已读取 '+processed[i].count+' 件'):i===processed.length?'当前补搜':'待补搜'}</small>
          </div>)}</div>
        <small>只统计前几轮能穿且有提升的挂牌。先看进入前十的件数，再比最高增幅。{current&&'一次复制一种基底，读完自动切换。'}</small>
      </div>}
      {current?<div className="guideActions">
        <div>
          <h3>{current.byBase?'点「打开国服市集」搜索'+current.query.type:samePage?'回到刚才的市集页面，换个排序':index?'再点「打开国服市集」补搜':'点「打开国服市集」开始'}</h3>
          {current.note&&<div className="guideNote">{current.note}</div>}
          <ol>
            <li>用「默认」布局。{sort?<>点{['护甲','闪避','能量护盾'].includes(sort)?'装备下方的':'装备的'} <strong>{sort}</strong> 数字，若从小到大就再点一次。匹配不超过 {size} 件可免排序。</>:'保留当前顺序。'}</li>
            {size>10&&<li>按 <kbd>End</kbd> 到底部点「加载更多」，通常点 {size/10-1} 次。加载到 {size} 件或没有更多就停。</li>}
            <li>点结果区空白处，按 <kbd>Ctrl+A</kbd> 全选，再按 <kbd>Ctrl+C</kbd> 复制。</li>
            <li>回这里点「读取剪贴板并排名」，也可以直接按 <kbd>Ctrl+V</kbd>。</li>
          </ol>
          <small>{current.byBase?'没有结果就点「跳过此基底」，其他基底照常补搜。':index?'本轮没有结果或找不到排序项，可点「跳过本轮」。':'找不到排序项可点「跳过本轮」。没有结果时，回第①步提高预算。'}</small>
        </div>
        <div>
          <DirectLink key={queryKey} league={league} query={current.query}/>
          <button className="guideSkip" disabled={reading} onClick={skip}>{current.byBase?'跳过此基底':'跳过本轮'}</button>
        </div>
      </div>:<div className="guideDone">
        <span>{complete?'不用再补搜，直接看下方排名。':stage?.byBase&&!picks.length?'前几轮没有识别到可穿且有提升的挂牌基底，已跳过补搜。':'已导入的候选会保留，可继续粘贴其他结果。'}</span>
        <button onClick={()=>restart()}>重新搜集</button>
        {!complete&&mode!=='deep'&&<button onClick={()=>restart('deep')}>继续深搜</button>}
      </div>}
    </>}
    <div className="guidePaste">
      <button className={current?'':'primary'} disabled={reading||!search||!!error} onClick={read}>{reading?'读取中…':'读取剪贴板并排名'}</button>
      <textarea ref={input} disabled={!search||!!error} value="" onChange={()=>{}} rows={1} className="tradePaste" aria-label="粘贴市集结果" placeholder="也可在此 Ctrl+V 粘贴 · 自动合并去重"/>
    </div>
    {message&&<small role="status">{message}</small>}
    {warning&&<em role="alert">{warning}</em>}
  </div>
}
