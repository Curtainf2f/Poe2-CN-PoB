import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {NodeScore} from './NodeScore'
import {round} from './character'
import {rankLabels,type RankMark,type RankMetric,type BranchValue,type CrossingValue} from './treeRanks'
import {active,attributes,kinds,node,nodeText,resolve,sharedOnly,type Mode,type Passive,type Route} from './passives'
import {treeFor,type CombinedTree} from './weaponTrees'
import {weaponLabel,type Item} from './equipment'
import {jewelIndex,socketJewel} from './jewelStats'

type View={x:number,y:number,zoom:number}
type Frame={w:number,h:number}
type Scene={
  items:Item[],
  combined:CombinedTree,shared:boolean,
  route:Route,mode:Mode,nodes:Passive[],start:number,selected:number,trail:number[],
  hits:Set<number>,distance:Map<number,number>,focus:{id:number,fitTrail?:boolean},select:(id:number)=>void,
  ranks?:Map<number,RankMark>,metric?:RankMetric,segment?:BranchValue|CrossingValue
  trailAttribute?:number,preview?:{step:number,available:number,choices:Route['choices'],removing?:boolean}
}
export const attributeColors=['#fc9f92','#9ae4c3','#9fc5fa']
function choiceFor(scene:Scene,n:Passive){
  return scene.route.choices[n.id]??scene.preview?.choices[n.id]??
    (n.kind==='attribute'&&scene.trailAttribute!=null&&scene.trail.includes(n.id)?scene.trailAttribute:commonChoice(scene.combined,n.id))
}
function commonChoice(map:CombinedTree,id:number){
  const owners=map.owners.get(id)
  if(!owners)return
  const choices=owners.map(m=>treeFor(map.trees,m||1).choices[id])
  return choices.every(c=>c===choices[0])?choices[0]:undefined
}
export function NodeOwners({map,id}:{map:CombinedTree,id:number}){
  const list=map.owners.get(id)
  if(!list)return null
  return <small className="nodeOwners">{list.map(m=>{
    const route=treeFor(map.trees,m||1)
    const choice=route.choices[id]
    return <b key={m} style={{color:treeColors[m]}}>{m?'武器组 '+weaponLabel(m):'共享'}
      {choice!=null&&node(id).kind==='attribute'?' · '+attributes[choice]:''}</b>
  })}</small>
}
function attributeColor(scene:Scene,n:Passive){
  const choice=n.kind==='attribute'?choiceFor(scene,n):undefined
  return choice==null?undefined:attributeColors[choice]
}
export const treeColors=['#f6cf8b','#ff6954','#b3df41','#56afff']
const pct=(v:number|null)=>v==null?'无法评分':(v>0?'+':'')+round(v)+'%'
const sectionPath=(s:BranchValue|CrossingValue)=>'path' in s?s.path:[s.entry,...s.ids]
const icons=[
  [/火焰|点燃|燃烧/,'#ff9269','M0 -8 Q9 0 4 5 Q0 9 -5 4 Q-8 0 -4 -4 L-3 0 Q1 -2 0 -8Z'],
  [/闪电|感电/,'#92cffe','M2 -8 L-6 1 H0 L-2 8 L6 -1 H1Z'],
  [/冰霜|冻结/,'#86e0f7','M0 -8V8 M-7 -4L7 4 M-7 4L7 -4 M-3 -6L0 -3L3 -6 M-3 6L0 3L3 6'],
  [/护甲|护盾|格挡|防御/,'#a1c5ea','M-6 -5 L0 -7L6 -5 Q7 3 0 7 Q-7 3 -6 -5Z M0 -5V4'],
  [/生命|流血|力量/,'#fb8885','M0 -8 Q-10 4 0 7 Q10 4 0 -8Z M-3 2L-1 4'],
  [/暴击|命中|精准/,'#f5c083','M0 -7L2 -2L7 0L2 2L0 7L-2 2L-7 0L-2 -2Z'],
  [/中毒|混沌|诅咒|腐蚀/,'#c49ce8','M0 -7 C-8 -7 -8 3 -3 4L-2 7H2L3 4C8 3 8 -7 0 -7Z M-4 -1L-1 1 M4 -1L1 1'],
  [/闪避|速度|敏捷|投射物|弓/,'#7edcb6','M-6 6L6 -6 M0 -6H6V0 M-2 0L-6 -1 M0 2L1 6'],
  [/法术|魔力|智慧|元素/,'#8cacf4','M0 -7L6 4L-6 4Z M0 7L-6 -4H6Z'],
  [/攻击|剑|武器|近战|伤害/,'#e7b894','M-6 6L-3 3L4 -6L7 -7L6 -4L-3 3M-6 0L0 6'],
  [/.*/,'#c4b699','M0 -7L5 0L0 7L-5 0Z M0 -3V3']
] as const
const pathsCache=new Map<string,Path2D>()
function symbol(ctx:CanvasRenderingContext2D,n:Passive,x:number,y:number,size:number,color:string){
  const [,tint,path]=icons.find(([re])=>re.test(n.name+' '+n.stats.join(' ')))!
  const shape=n.kind==='attribute'?'M-5 0H5 M0 -5V5':n.kind==='socket'?'M0 -7L7 0L0 7L-7 0Z':
    n.kind==='start'?'M0 -8L7 -4V4L0 8L-7 4V-4Z M0 -4L3 0L0 4L-3 0Z':path
  if(!pathsCache.has(shape)) pathsCache.set(shape,new Path2D(shape))
  ctx.save()
  ctx.translate(x,y);ctx.scale(size/10,size/10)
  ctx.strokeStyle=color||tint
  ctx.lineWidth=1.45;ctx.lineCap='round';ctx.lineJoin='round'
  ctx.stroke(pathsCache.get(shape)!)
  ctx.restore()
}
function radius(n:Passive,z:number){
  const v={start:130,small:42,key:94,notable:72,socket:67,attribute:42}[n.kind]
  return Math.max(2.1,Math.min(v*z,v*.44))
}
function clamp(z:number){return Math.max(.012,Math.min(.88,z))}
function fit(points:Passive[],frame:Frame,max=.25):View{
  const xs=points.map(n=>n.x),ys=points.map(n=>n.y)
  const l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys)
  return {x:(l+r)/2,y:(t+b)/2,zoom:clamp(Math.min(max,(frame.w-110)/(r-l+40),(frame.h-146)/(b-t+40)))}
}
function origin(start:number,frame:Frame):View{
  const n=node(start)
  if(n.branch) return {x:n.x,y:n.y,zoom:.26}
  return {x:n.x*1.59,y:n.y*1.59,zoom:Math.min(.21,frame.h/1480*.48)}
}
function draw(canvas:HTMLCanvasElement,scene:Scene,view:View,frame:Frame,hover?:number){
  const {nodes,selected,start,route,trail,distance,hits,preview}=scene
  const ctx=canvas.getContext('2d')
  if(!ctx) return
  const {w,h}=frame,scale=Math.min(2,window.devicePixelRatio||1),z=view.zoom
  if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
  }
  ctx.setTransform(scale,0,0,scale,0,0)
  ctx.clearRect(0,0,w,h)
  const sx=(x:number)=>(x-view.x)*z+w/2,sy=(y:number)=>(y-view.y)*z+h/2
  function ring(x:number,y:number,r:number,color:string,lw=1,fill?:string){
    ctx!.beginPath();ctx!.arc(x,y,r,0,2*Math.PI)
    if(fill){ctx!.fillStyle=fill;ctx!.fill()}
    ctx!.strokeStyle=color;ctx!.lineWidth=lw;ctx!.stroke()
  }
  const cx=sx(0),cy=sy(0)
  if(!node(start).branch){
    for(const r of [760,1000,1360,2700,4980,7240,9700,11900]) ring(cx,cy,r*z,'#6383a01e')
    ctx.strokeStyle='#7698b512';ctx.beginPath()
    for(let i=0;i<24;i++){
      const a=i*Math.PI/12
      ctx.moveTo(cx,cy);ctx.lineTo(cx+13200*z*Math.sin(a),cy+13200*z*Math.cos(a))
    }
    ctx.stroke()
  }
  const on=new Set([start,...route.ids]),next=new Set(trail),index=new Set(nodes.map(n=>n.id))
  const owners=new Map(scene.combined.owners)
  owners.set(start,[0])
  const order=new Map(trail.map((id,i)=>[id,i+1]))
  const tint=(step:number)=>!preview?'#85f2cb':preview.removing?(step<=preview.step?'#ff988d':'#8dc3ef'):
    step>preview.available?'#e59e86':step<=preview.step?'#85f2cb':'#8dc3ef'
  const visible=nodes.filter(n=>Math.abs(n.x-view.x)*z<w/2+100&&Math.abs(n.y-view.y)*z<h/2+80)
  // Keep the radius tied to tree distance so adjacent strong nodes form
  // a region without making distant branches glow together when zoomed out.
  if(scene.ranks){
    const size=Math.min(96,740*z)
    for(const n of visible){
      const mark=scene.ranks.get(n.id)
      if(!mark?.heat)continue
      const x=sx(n.x),y=sy(n.y)
      const glow=ctx.createRadialGradient(x,y,0,x,y,size)
      glow.addColorStop(0,'rgba(245,42,65,'+(.22+.44*mark.heat)+')')
      glow.addColorStop(1,'rgba(245,42,65,0)')
      ctx.fillStyle=glow
      ctx.fillRect(x-size,y-size,2*size,2*size)
    }
  }
  const lines=new Map<string,Path2D>()
  for(const n of nodes){
    for(const id of n.links){
      if(id<n.id||!index.has(id)) continue
      const b=node(id)
      const x=sx(n.x),y=sy(n.y),u=sx(b.x),v=sy(b.y)
      if(Math.max(x,u)<0||Math.max(y,v)<0||Math.min(x,u)>w||Math.min(y,v)>h) continue
      const a=owners.get(n.id),bSets=owners.get(id)
      const connected=!a||!bSets?[]:a[0]===0?bSets:bSets[0]===0?a:a.filter(m=>bSets.includes(m))
      const lostAt=Math.min(order.get(n.id)??Infinity,order.get(id)??Infinity)
      const previewEdge=!connected.length&&!preview?.removing&&(!on.has(n.id)||!on.has(id))&&
        (next.has(n.id)||on.has(n.id))&&(next.has(id)||on.has(id))
      const colors=previewEdge?[tint(Math.max(order.get(n.id)??0,order.get(id)??0))]:
        preview?.removing&&lostAt<=preview.step&&on.has(n.id)&&on.has(id)?['#91534f']:
        connected.length?connected.map(m=>treeColors[m]):['#34475a']
      for(const [i,color] of colors.entries()){
        if(!lines.has(color)) lines.set(color,new Path2D())
        const path=lines.get(color)!
        const shift=(i-(colors.length-1)/2)*Math.max(1.8,Math.min(4,z*18))/(Math.hypot(u-x,v-y)||1)
        const dx=(y-v)*shift,dy=(u-x)*shift
        path.moveTo(x+dx,y+dy);path.lineTo(u+dx,v+dy)
      }
    }
  }
  for(const [color,path] of lines){
    ctx.lineWidth=color==='#34475a'?Math.max(.7,Math.min(2.2,z*9)):Math.max(1.8,Math.min(4,z*18))
    ctx.strokeStyle=color
    if((color==='#85f2cb'&&!preview)||color==='#e59e86'||color==='#8dc3ef'||color==='#91534f') ctx.setLineDash([6,3])
    ctx.stroke(path);ctx.setLineDash([])
  }
  const part=scene.segment
  const segmentColors=new Map<number,string>()
  if(part){
    function trace(ids:number[],color:string,dashed=false){
      const path=new Path2D()
      for(const [i,id] of ids.entries()){
        const n=node(id)
        if(!segmentColors.has(id))segmentColors.set(id,color)
        if(i)path.lineTo(sx(n.x),sy(n.y))
        else path.moveTo(sx(n.x),sy(n.y))
      }
      ctx!.lineWidth=dashed?2.5:4
      ctx!.strokeStyle=color
      if(dashed)ctx!.setLineDash([5,4])
      ctx!.stroke(path)
      ctx!.setLineDash([])
    }
    trace(sectionPath(part),'#59e1da')
    if('spur' in part){
      trace(part.spur,'#ffbe68')
      if(part.bypass)trace(part.bypass,'#b5a7f5',true)
    }
  }
  const labels:{x:number,y:number,title:string,ink:string,priority:number}[]=[]
  for(const n of visible){
    const x=sx(n.x),y=sy(n.y),r=radius(n,z),id=n.id
    const membership=owners.get(id)
    const lit=!!membership,pending=next.has(id),hit=hits.has(id),focus=selected===id||hover===id
    const major=n.kind==='notable'||n.kind==='key'||n.kind==='start'
    const normal=n.kind==='socket'?'#b190d7':n.kind==='key'?'#e0ac65':major?'#ad9164':n.kind==='attribute'?'#738ba4':'#5e738a'
    const segmentColor=segmentColors.get(id)
    const color=segmentColor??(lit&&!(preview?.removing&&pending)?treeColors[membership[0]]:pending?tint(order.get(id)!):normal)
    const blocked=!lit&&!distance.has(id)
    const mark=scene.ranks?.get(id)
    if(!segmentColor&&!focus&&!hit&&!lit&&!pending&&scene.ranks&&(!mark||!mark.heat&&z<.045))
      ctx.globalAlpha=(mark?.value??0)>0 ? .65 : .36
    else if(blocked&&!focus&&!hit&&!mark)ctx.globalAlpha=.38
    if(lit||pending||hit||focus){
      const halo=segmentColor??(hit?'#64dfff':focus?'#f7e9ba':color)
      ring(x,y,r+3,halo+'50',5)
      if(hit||focus) ring(x,y,r+6,halo,focus?2:1.5)
    }
    if(mark){
      if(mark.locked||mark.value==null)ctx.setLineDash(mark.locked?[4,3]:[1,3])
      const width=mark.heat?3.5:z<.07?1.5:3
      ring(x,y,r+(focus||hit?10:z<.045?1.7:3),mark.color,width)
      ctx.setLineDash([])
    }
    const fill=preview?.removing&&pending?'#2d2024':lit?['#49351b','#4c1c16','#304215','#132f50'][membership[0]]:pending?'#103a35':major?'#272b32':'#172632'
    const filled=n.kind==='socket'&&jewelIndex(route.jewels[id])!=null
    const attrColor=filled?'#c5a6ff':attributeColor(scene,n)
    ring(x,y,r,color,segmentColor?2.5:r>9?1.8:1,attrColor??(r<4&&(lit||segmentColor)?color:fill))
    if(membership&&membership.length>1&&!segmentColor&&!(preview?.removing&&pending)){
      const arc=2*Math.PI/membership.length
      for(const [i,m] of membership.entries()){
        ctx.beginPath();ctx.arc(x,y,r+1,arc*i-Math.PI/2,arc*(i+1)-Math.PI/2)
        ctx.strokeStyle=treeColors[m];ctx.lineWidth=3;ctx.stroke()
      }
    }
    if(r>=8&&major) ring(x,y,r-3,color+'88',1)
    if(n.kind==='key'||n.kind==='start'){
      ctx.save();ctx.translate(x,y);ctx.rotate(Math.PI/4)
      ctx.strokeStyle=color;ctx.lineWidth=1.4;ctx.strokeRect(-r*.86,-r*.86,r*1.72,r*1.72);ctx.restore()
    }
    if(r>=6) symbol(ctx,n,x,y,r*(major?.76:.88),attrColor?'#0c1921':lit||pending?color:'')
    else if(!attrColor&&(major||pending||hit)) ring(x,y,r*.4,color,1,color)
    if((major&&z>=(n.kind==='key'?.065:.135))||id===start||focus||(z>.36&&n.kind!=='attribute')||preview&&pending&&z>.14){
      const choice=choiceFor(scene,n)
      const title=n.kind==='attribute'&&choice!=null?attributes[choice]+' +5':n.name
      const above=n.kind==='start'&&n.y>0&&!n.branch||segmentColor&&n.links.some(k=>segmentColors.has(k)&&node(k).y>n.y)
      labels.push({x,y:above?y-r-20:y+r+17,title,ink:attrColor??(focus||lit?'#ffdf9d':pending?'#8ae9d7':major?'#dbc597':'#c2d0dc'),priority:focus?4:lit?3:major?2:1})
    }
    ctx.globalAlpha=1
  }
  if(part){
    const path=sectionPath(part)
    for(const id of 'spur' in part?[path[0],path.at(-1)!]:[part.entry]){
      const n=node(id)
      ring(sx(n.x),sy(n.y),radius(n,z)+4,'#59e1da',3)
    }
  }
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='12px "Microsoft YaHei",sans-serif'
  const boxes:{x:number,y:number,d:number}[]=[]
  for(const {x,y,title,ink,priority} of labels.sort((a,b)=>b.priority-a.priority)){
    const d=ctx.measureText(title).width/2+6
    if(priority<4&&boxes.some(b=>Math.abs(b.y-y)<19&&Math.abs(b.x-x)<b.d+d)) continue
    boxes.push({x,y,d})
    ctx.fillStyle='#0b111bef';ctx.fillRect(x-d,y-9,d*2,18)
    ctx.fillStyle=ink;ctx.fillText(title,x,y)
  }
  if(preview){
    const compact=scene.ranks&&z<.13
    for(const [id,step] of order){
      const n=node(id),x=sx(n.x),y=sy(n.y)
      const color=tint(step),current=step===preview.step
      const attrColor=attributeColor(scene,n)
      const target=scene.ranks&&step===trail.length
      if(compact&&!target&&!current){
        ring(x,y,4,color,1.5,attrColor??color)
        continue
      }
      const size=Math.max(target?10:8,Math.min(13,Math.round(z*96)))
      ctx.font='bold '+size+'px Consolas,monospace'
      if(target)ring(x,y,size+3,scene.ranks!.get(id)!.color,3)
      ring(x,y,size*(step>9?1:.86),current?'#fff3cc':attrColor?color:'#0f1d25',current?2.5:1.5,attrColor??color)
      ctx.fillStyle='#0c1921';ctx.fillText(String(step),x,y+.5)
    }
  }
}

export function TreeMap(scene:Scene){
  const {route,nodes,start,focus,select,distance}=scene
  const ref=useRef<HTMLCanvasElement>(null)
  const [frame,resize]=useState({w:0,h:0})
  const [view,move]=useState(()=>origin(start,frame))
  const [tip,show]=useState<{id:number,x:number,y:number}>()
  const popup=useRef<HTMLDivElement>(null)
  const hideTimer=useRef<number|undefined>(undefined)
  function keepTip(){window.clearTimeout(hideTimer.current)}
  function leaveTip(){
    keepTip()
    const el=popup.current
    // Give the pointer time to cross the gap to a scrollable tooltip.
    if(el&&el.scrollHeight>el.clientHeight)hideTimer.current=window.setTimeout(()=>show(undefined),180)
    else show(undefined)
  }
  useLayoutEffect(()=>{
    const el=popup.current
    if(!tip||!el)return
    const {x,y}=tip
    const place=()=>{
      const box=ref.current!.getBoundingClientRect()
      const px=box.left+x,py=box.top+y
      const w=document.documentElement.clientWidth,h=window.innerHeight
      const {offsetWidth:width,offsetHeight:height}=el
      const scrollable=el.scrollHeight>el.clientHeight
      const gap=scrollable?6:20
      const right=px+gap+width<=w-8,left=px-gap-width>=8
      const targetX=right?px+gap:left?px-gap-width:px-width/2
      const targetY=right||left?py-height/2:py<h/2?py+gap:py-gap-height
      el.style.left=Math.max(8,Math.min(w-width-8,targetX))+'px'
      el.style.top=Math.max(8,Math.min(h-height-8,targetY))+'px'
      el.style.pointerEvents=scrollable?'auto':'none'
    }
    place()
    // Scores load after hover and can change the height of an open tooltip.
    const observer=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(place)
    observer?.observe(el)
    const close=()=>show(undefined)
    window.addEventListener('resize',place)
    window.addEventListener('scroll',close)
    return ()=>{
      keepTip()
      observer?.disconnect()
      window.removeEventListener('resize',place)
      window.removeEventListener('scroll',close)
    }
  },[tip])
  const [expanded,expand]=useState(false)
  const drag=useRef<{x:number,y:number,view:View,moved:boolean}|null>(null)
  const allocated=nodes.filter(n=>scene.combined.owners.has(n.id)||n.id===start)
  const selected=tip?resolve(route,tip.id):null
  const jewel=tip&&selected?.kind==='socket'?socketJewel(route.jewels[tip.id],scene.items):undefined
  const owned=tip&&scene.shared&&!!scene.combined.owners.get(tip.id)?.[0]
  const mark=tip&&scene.ranks?.get(tip.id)
  useEffect(()=>{
    if(!expanded)return
    function escape(e:KeyboardEvent){if(e.key==='Escape')expand(false)}
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[expanded])
  const ready=frame.w>0&&frame.h>0
  useLayoutEffect(()=>{
    const canvas=ref.current!
    function measure(){resize({w:canvas.clientWidth||700,h:canvas.clientHeight||650})}
    measure()
    if(typeof ResizeObserver==='undefined') return
    const observer=new ResizeObserver(measure)
    observer.observe(canvas)
    return ()=>observer.disconnect()
  },[])
  useLayoutEffect(()=>{
    if(!ready)return
    show(undefined)
    if(scene.segment){
      const s=scene.segment
      const ids='spur' in s?[...s.path,...s.spur,...s.bypass??[]]:sectionPath(s)
      move(fit(ids.map(node),frame,.24))
    }else if(scene.ranks&&!focus.id){
      move(fit(allocated,frame,.064))
    }else if(focus.fitTrail&&scene.trail.length){
      const first=node(scene.trail[0])
      const anchor=first.links.find(k=>k===start||route.ids.includes(k)&&active(route,k,scene.mode))
      move(fit([...(anchor!=null?[node(anchor)]:[]),...scene.trail.map(node)],frame,.29))
    }else if(focus.id && focus.id!==start){
      const n=node(focus.id)
      move(v=>({x:n.x,y:n.y,zoom:Math.min(.45,Math.max(v.zoom,.21))}))
    }else if(allocated.length>1) move(fit(allocated,frame))
    else if(node(start).branch) move(fit(nodes,frame,.32))
    else move(origin(start,frame))
  },[focus,start,ready,focus.fitTrail&&frame.w,focus.fitTrail&&frame.h])
  useLayoutEffect(()=>{
    if(typeof Path2D==='undefined') return
    const id=requestAnimationFrame(()=>draw(ref.current!,scene,view,frame,tip?.id))
    return ()=>cancelAnimationFrame(id)
  },[scene,frame,view,tip?.id])
  function zoom(factor:number,dx=0,dy=0){
    show(undefined)
    move(v=>{
      const z=clamp(v.zoom*factor)
      return {x:v.x+dx*(1/v.zoom-1/z),y:v.y+dy*(1/v.zoom-1/z),zoom:z}
    })
  }
  useEffect(()=>{
    const canvas=ref.current!
    function wheel(e:WheelEvent){
      e.preventDefault()
      const box=canvas.getBoundingClientRect()
      zoom(Math.exp(-Math.min(240,Math.max(-240,e.deltaY))*.0022),e.clientX-box.left-box.width/2,e.clientY-box.top-box.height/2)
    }
    canvas.addEventListener('wheel',wheel,{passive:false})
    return ()=>canvas.removeEventListener('wheel',wheel)
  },[])
  function hit(x:number,y:number){
    const rect=ref.current!.getBoundingClientRect()
    x-=rect.left;y-=rect.top
    let best=Infinity,id=0
    for(const n of nodes){
      const dx=(n.x-view.x)*view.zoom+frame.w/2-x,dy=(n.y-view.y)*view.zoom+frame.h/2-y
      const dist=dx*dx+dy*dy
      if(dist<best && dist<(radius(n,view.zoom)+6)**2){id=n.id;best=dist}
    }
    return id?{x,y,id}:undefined
  }
  return <section className={'treeMap'+(expanded?' mapExpanded':'')}>
    <canvas ref={ref} aria-label="天赋图，可拖动、滚轮缩放或从左侧搜索定位" tabIndex={0}
      style={{cursor:tip?'pointer':'grab'}}
      onKeyDown={e=>{
        const step=130/view.zoom
        if(e.key==='+'||e.key==='=') zoom(1.3)
        else if(e.key==='-') zoom(.77)
        else if(e.key.startsWith('Arrow')){
          e.preventDefault();move({...view,x:view.x+(e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0),
            y:view.y+(e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0)})
        }
      }}
      onPointerDown={e=>{
        if(e.button!==0)return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current={x:e.clientX,y:e.clientY,view,moved:false}
        show(undefined)
      }}
      onPointerMove={e=>{
        const d=drag.current
        if(!d){
          const target=hit(e.clientX,e.clientY)
          if(target){keepTip();if(target.id!==tip?.id)show(target)}
          else if(tip)leaveTip()
          return
        }
        const dx=e.clientX-d.x,dy=e.clientY-d.y
        if(Math.abs(dx)+Math.abs(dy)>4)d.moved=true
        if(d.moved) move({x:d.view.x-dx/d.view.zoom,y:d.view.y-dy/d.view.zoom,zoom:d.view.zoom})
      }}
      onPointerLeave={leaveTip}
      onPointerCancel={()=>{drag.current=null}}
      onPointerUp={e=>{
        const d=drag.current
        drag.current=null
        if(!d||d.moved)return
        const target=hit(e.clientX,e.clientY)
        if(target) select(target.id)
      }}/>
    <div className="mapTop">
      <button onClick={()=>move(origin(start,frame))}>起点</button>
      <button onClick={()=>move(fit(nodes,frame,.32))}>全图</button>
      <button onClick={()=>move(fit([...allocated,...scene.trail.map(node)],frame))}>路线</button>
      {(scene.ranks||!scene.preview)&&<button aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'收起地图':'展开地图'}</button>}
    </div>
    <div className="mapZoom">
      <button aria-label="放大天赋图" onClick={()=>zoom(1.35)}>＋</button>
      <button aria-label="缩小天赋图" onClick={()=>zoom(1/1.35)}>−</button>
    </div>
    <div className={scene.preview?'legend previewLegend':'legend'}>
      <div className="setLegend">{([0,...scene.combined.sets] as Mode[]).map(m=>
        <b key={m} style={{color:treeColors[m]}}>{m?'武器组 '+weaponLabel(m):'共享'}</b>)}</div>
      {scene.segment?<div className="segmentKey">青色 · {('spur' in scene.segment)?'连通路径　橙色 · 顺取　紫虚线 · 纯属性':'支路'}</div>:
        scene.ranks&&!scene.trail.length?null:
        scene.preview?.removing?<><span>已退回</span><span>待退回</span></>:
        scene.preview?<><span>预览至此</span><span>下一步</span>
        {scene.trail.length>scene.preview.available&&<span>预算外</span>}</>:
        <><span>预览路线</span><span>搜索命中</span></>}
      {scene.ranks&&<div className="rankScale">高<i/>低 <b>零</b> <b>负</b> · 点线未评分{scene.metric!=='perPoint'&&' · 虚线未解锁'}</div>}
      {!scene.ranks&&!node(start).branch&&<div className="attributeLegend">{attributes.map((key,i)=>
        <b key={key} style={{color:attributeColors[i]}}>{key}</b>)}</div>}
    </div>
    {tip&&selected&&createPortal(<div key={tip.id} ref={popup} role="tooltip" className="treeTip"
      onPointerEnter={keepTip} onPointerLeave={()=>show(undefined)}>
      <strong>{selected.name}</strong><NodeOwners map={scene.combined} id={tip.id}/><small>{kinds[selected.kind]} · {scene.preview?.removing?
        (scene.trail.includes(tip.id)?'第 '+(scene.trail.indexOf(tip.id)+1)+' 步退回':route.ids.includes(tip.id)?'已点亮':'未分配'):
        route.ids.includes(tip.id)?'已点亮':owned?'武器组已点亮':!scene.shared&&sharedOnly(selected)?'仅限共享天赋':
        distance.has(tip.id)?'当前范围新增 '+distance.get(tip.id)+' 点':'未解锁'}</small>
      {jewel&&<div className="jewelEffects"><strong>{jewel.name}</strong>
        {jewel.known.map((s,i)=><div key={i}>{s}</div>)}
        {!!jewel.unknown.length&&<em>未计入 · {jewel.unknown.join('、')}</em>}</div>}
      {mark?<div>第 {mark.rank} 名 · {rankLabels[scene.metric!]} {pct(mark.value)}
        {mark.branch&&<div>支路 {mark.branch.ids.length} 点 · 总收益 {pct(mark.branch.score)}</div>}
        {mark.crossing&&<div>↔ 连通 {mark.crossing.path.length-2} 点 · 顺取 +{mark.crossing.spur.length-1} 点</div>}
        {scene.metric!=='perPoint'&&mark.efficiency!=null&&<div>全程每点 {pct(mark.efficiency)}</div>}
        {mark.omitted&&<small>部分效果未计入</small>}
      </div>:selected.kind!=='start'&&<NodeScore id={tip.id}/>}
      {nodeText(selected,choiceFor(scene,selected)).map((l,i)=><div key={i}>{l}</div>)}
    </div>,document.body)}
  </section>
}
