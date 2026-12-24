import {usePreferences} from './usePreferences'
import {useEffect,useState} from 'react'
import catalog from '../data/trade.json' with {type:'json'}
import {localService} from './runtime'
import {validLeague} from './tradeSearch'

export function useLeagues(enabled=true){
  const [online,load]=useState<string[]>()
  const {shared:{league:chosen},change}=usePreferences()
  useEffect(()=>{
    if(!enabled||!localService||!window.fetch)return
    const controller=new AbortController()
    fetch('/api/trade-leagues',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal})
      .then(r=>r.json()).then(({leagues})=>{
        if(Array.isArray(leagues)&&leagues.length&&leagues.every(l=>typeof l==='string'&&validLeague(l)))load(leagues)
      }).catch(()=>{})
    return ()=>controller.abort()
  },[enabled])
  const leagues=online??catalog.leagues
  return {leagues,online,league:chosen||leagues[0],choose:(league:string)=>change({league})}
}
