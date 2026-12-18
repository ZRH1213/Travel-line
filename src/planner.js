export const defaults = { start:'09:00', end:'20:00', lunch:'12:00', lunchEnd:'13:30', dinner:'17:00', dinnerEnd:'18:30' }
export const minutes = s => Number(s.slice(0,2))*60 + Number(s.slice(3))
const pad = n=>String(n).padStart(2,'0')
export const clock = t=>pad(Math.floor(t/60))+':'+pad(t%60)
export const iso = d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
export function dates(start,end){
  const out=[]
  for(let d=new Date(start+'T12:00');iso(d)<=end;d.setDate(d.getDate()+1)) out.push(iso(d))
  return out
}
export function validate(t){
  if(Object.keys(defaults).some(k=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(t[k]))) return '请填完整 24 小时时间'
  if(t.start>=t.end) return '返回时间需要晚于出发时间'
  if(t.lunch>=t.lunchEnd || t.dinner>=t.dinnerEnd || t.lunchEnd>t.dinner) return '请检查午休和晚休的先后顺序'
}
export function distance(a,b){
  const [x,y]=a.loc,[u,v]=b.loc
  return Math.hypot((x-u)*Math.cos((y+v)*Math.PI/360),y-v)*111.2
}

import {guide} from './guides.js'
const durations=[
  [/瀑布|观景台|纪念碑|牌坊|石桥|旧址/,40],
  [/美术馆|历史馆|科技馆|湿地公园/,120],
  [/广场|小吃街|夜市|教堂/,60],
  [/乐园|度假区/,210],
  [/灵隐寺|颐和园|拙政园|豫园|兵马俑/,120],
  [/雷峰塔|花港观鱼|平湖秋月|断桥残雪|外滩/,60],
  [/故宫博物院|上海迪士尼|环球度假区|欢乐谷|长隆/,240],
  [/动物园|博物馆|博物院|海洋馆|植物园|古镇|山风景区/,150],
  [/风景名胜区|美术馆|公园|寺|教堂|古街|步行街/,90],
  [/广场|纪念碑|桥|门楼|观景台/,45]
]
export function suggest(p){
  const g=p.guide||guide(p)
  const hit=durations.find(([re])=>re.test(p.name))||durations.find(([re])=>re.test(p.type||''))
  const recommended=g?.minutes||hit?.[1]||60
  return {...p,guide:g,recommended,duration:recommended,source:g?(g.provider||'Trip.com'):hit?'按名称和类别估算':'默认预估'}
}
export const planVersion=3
export const travelMode=trip=>trip.transport==='transit'?'transit':'driving'
// 已保存的旧行程可能仍含提前返回提示，显示时过滤，不改动行程数据。
export function visibleNotices(day){
  return (day.notices??[]).filter(s=>!/^无法按 \d{2}:\d{2} 到达住宿，当前方案 /.test(s))
}
const flexible=p=>!!p.source&&p.source!=='自定义'
function restsFor(t){
  return [{name:'午休',start:minutes(t.lunch),end:minutes(t.lunchEnd)},
          {name:'晚休',start:minutes(t.dinner),end:minutes(t.dinnerEnd)}]
}
function available(start,end,rests){
  return end-start-rests.reduce((sum,r)=>sum+Math.max(0,Math.min(end,r.end)-Math.max(start,r.start)),0)
}

// All entries abut. A visit can pause for a meal, a journey cannot.
async function schedule(home,places,lengths,t,leg){
  const rests=restsFor(t),deadline=minutes(t.end)
  const events=[],stops=[]
  let time=minutes(t.start),current=home
  function rest(r){
    events.push({...r,at:current.name})
    time=r.end
  }
  for(let i=0;i<=places.length;i++){
    const p=places[i]||home
    let travel
    while(true){
      if(time>=deadline)return
      const ongoing=rests.find(r=>time>=r.start&&time<r.end)
      if(ongoing){
        if(i)rest(ongoing)
        else time=ongoing.end
        continue
      }
      travel=await leg(current,p,time)
      const conflict=rests.find(r=>time<r.start&&time+travel.duration>r.start)
      if(!conflict)break
      if(!i){
        // No departure before the break is possible. Report the actual start.
        time=conflict.end
        continue
      }
      if(!flexible(current))return
      const stop=stops.at(-1),extra=conflict.start-time
      stop.duration+=extra
      stop.end=conflict.start
      const last=events.at(-1)
      if(last.number===i){
        last.end=conflict.start
        last.duration+=extra
      }else events.push({number:i,name:current.name+'（继续）',duration:extra,start:time,end:conflict.start})
      rest(conflict)
    }
    if(!i)events.push({...home,start:time,name:'出发 · '+home.name})
    events.push({...travel,start:time,end:time+travel.duration})
    time+=travel.duration
    if(p===home)break
    current=p
    let remaining=lengths[i],first
    while(remaining>0){
      if(time+remaining>deadline)return
      const next=rests.find(r=>r.end>time)
      if(next&&time>=next.start){rest(next);continue}
      const duration=Math.min(remaining,(next?.start??deadline)-time)
      events.push({number:i+1,loc:p.loc,name:p.name+(first===undefined?'':'（继续）'),start:time,end:time+duration,duration})
      first??=time
      time+=duration
      remaining-=duration
    }
    stops.push({...p,start:first,end:time,duration:lengths[i]})
  }
  events.push({...home,start:time,name:'返回 · '+home.name})
  return {events,stops,finish:time}
}

// Re-query every changed departure. Never stretch a ride or a manually timed visit.
async function alignReturn(baseline,places,home,t,leg){
  const deadline=minutes(t.end),rests=restsFor(t)
  if(baseline.finish===deadline||!places.some(flexible))return baseline
  const weight=places.reduce((n,p)=>n+(flexible(p)?p.duration:0),0)
  const spare=available(baseline.finish,deadline,rests)
  let used=0,sum=0
  const lengths=places.map(p=>{
    if(!flexible(p))return p.duration
    sum+=p.duration
    const share=Math.round(spare*sum/weight)
    const length=p.duration+share-used
    used=share
    return length
  })
  let best=baseline, retriedLast=false
  const tried=new Set()
  // Preserve already verified transfers. Correct the last flexible visit first,
  // using its actual duration (including any extension before a meal).
  for(let k=0;k<7;k++){
    const key=String(lengths)
    const next=tried.has(key)?null:await schedule(home,places,lengths,t,leg)
    tried.add(key)
    if(next?.finish===deadline)return next
    if(next&&next.finish<=deadline&&next.finish>best.finish)best=next
    if(!next){
      if(retriedLast)break
      retriedLast=true
      // Redistributing the day can push a connection into a break. Keep the
      // original sequence and try the remaining time at the last flexible stop.
      for(const [i,p] of best.stops.entries())lengths[i]=p.duration
      lengths[places.findLastIndex(flexible)]+=available(best.finish,deadline,rests)
      continue
    }
    const delta=available(Math.min(deadline,next.finish),Math.max(deadline,next.finish),rests)
    let correction=delta*Math.sign(deadline-next.finish)
    for(let i=places.length-1;i>=0;i--){
      if(!flexible(places[i]))continue
      const actual=next.stops[i].duration
      const adjusted=Math.max(places[i].duration,actual+correction)
      correction-=adjusted-actual
      lengths[i]=adjusted
    }
  }
  return best
}

export async function plan(trip,query,progress=()=>{}){
  const {home,spots,start,end}=trip
  const pool=[...spots], days=[], all=dates(start,end)
  const hours=d=>trip.custom&&trip.hours[d]||trip.base
  for(const [index,date] of all.entries()){
    const t=hours(date)
    if(validate(t))throw Error(date+' '+validate(t))
    const cache=new Map()
    async function leg(a,b,time){
      const id=[a.poiId,a.loc,b.poiId,b.loc,time].join('|')
      const departure=clock(time)
      try{
        if(!cache.has(id))cache.set(id,query(a,b,date,departure))
        const travel=await cache.get(id)
        if(!Number.isSafeInteger(travel?.duration)||travel.duration<=0)throw Error('未取得有效通勤耗时')
        return {...travel,name:travel.mode+' · '+travel.duration+' 分钟',travel:true,from:a.name,to:b.name}
      }catch(e){
        throw Error(date+' '+departure+'　'+a.name+' → '+b.name+'：'+e.message)
      }
    }
    const selected=[]
    let route
    const target=Math.ceil(pool.length/(all.length-index))
    while(pool.length){
      progress(index+1,spots.length-pool.length)
      if(selected.length>=target&&index+1<all.length){
        const capacity=all.slice(index+1).map(hours).reduce((sum,h)=>
          sum+available(minutes(h.start),minutes(h.end),restsFor(h)),0)
        if(pool.reduce((s,p)=>s+p.duration,0)<capacity)break
      }
      const current=selected.at(-1)||home
      const score=p=>distance(current,p)+(selected.length?0.45*distance(selected[0],p):0)
      let accepted=false
      for(const p of [...pool].sort((a,b)=>score(a)-score(b))){
        const places=[...selected,p]
        if(places.reduce((sum,x)=>sum+x.duration,0)>available(minutes(t.start),minutes(t.end),restsFor(t)))continue
        const candidate=await schedule(home,places,places.map(x=>x.duration),t,leg)
        if(!candidate||candidate.finish>minutes(t.end))continue
        selected.push(p)
        route=candidate
        pool.splice(pool.indexOf(p),1)
        accepted=true
        break
      }
      if(!accepted)break
    }
    const notices=[]
    if(route){
      route=await alignReturn(route,selected,home,t,leg)
      if(route.events[0].start!==minutes(t.start))notices.push('首段通勤与休息冲突，实际出发时间为 '+clock(route.events[0].start)+'。请调整出发或休息时间。')
      for(const [i,p] of route.stops.entries()){
        if(p.duration!==selected[i].duration)p.adjustedFrom=selected[i].duration
      }
    }
    days.push({date,events:route?.events||[],stops:route?.stops||[],notices})
  }
  return {days,unplaced:pool,version:planVersion}
}
