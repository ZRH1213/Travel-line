import test from 'node:test'
import assert from 'node:assert/strict'
import {plan,defaults,dates,validate,minutes,suggest,visibleNotices,travelMode} from '../src/planner.js'
const point=(x,duration=50)=>({loc:[120+x/100,30],name:String(x),duration})
const trip={home:point(0),spots:[point(1),point(2),point(10),point(11)],base:defaults,start:'2026-12-31',end:'2027-01-01'}
const ride=async()=>({duration:25,mode:'公交'})

test('通勤方式按行程保存，未指定、旧数据和无法识别的值默认驾车',()=>{
  const busTrip={...trip,transport:'transit'}
  assert.equal(travelMode(trip),'driving')
  assert.equal(travelMode({...trip,transport:'driving'}),'driving')
  assert.equal(travelMode(JSON.parse(JSON.stringify(busTrip))),'transit')
  assert.equal(travelMode({...trip,transport:'other'}),'driving')
})

test('按城市匹配攻略，避免同名地点误用推荐时长',()=>{
  const museum=suggest({name:'故宫博物院',city:'010'})
  assert.equal(museum.duration,300)
  assert.equal(museum.guide.label,'240–360 分钟')
  assert.equal(suggest({name:'外滩',city:'0571'}).guide,null)
  assert.equal(suggest({name:'断桥残雪',city:'0571'}).duration,45)
})

test('跨年和单日日期区间',()=>{
  assert.deepEqual(dates(trip.start,trip.end),[trip.start,trip.end])
  assert.equal(dates(trip.start,trip.start).length,1)
})
test('按邻近程度分组且每天往返住宿',async()=>{
  const {days,unplaced}=await plan(trip,ride)
  assert.deepEqual(days.map(d=>d.stops.map(x=>x.name)),[['1','2'],['10','11']])
  assert.equal(unplaced.length,0)
  for(const day of days) {
    assert.equal(day.events.at(-1).loc,trip.home.loc)
    assert.ok(day.events.at(-1).start<=minutes(defaults.end))
  }
})
test('为返程预留时间，遵守分日作息和休息窗口',async()=>{
  const hours={[trip.start]:{...defaults,end:'10:30'},[trip.end]:{...defaults,start:'11:50'}}
  const {days}=await plan({...trip,custom:true,hours},ride)
  assert.equal(days[0].stops.length,0)
  assert.ok(days[1].stops.length)
  for(const e of days[1].events.filter(e=>e.travel||e.number)){
    assert.ok(e.start>=minutes('13:30'))
    assert.ok(e.end<=minutes('17:00')||e.start>=minutes('18:30'))
  }
})
test('时间冲突及超长游玩',async()=>{
  assert.ok(validate({...defaults,lunchEnd:'18:00'}))
  const {unplaced}=await plan({...trip,spots:[point(1,600)]},ride)
  assert.equal(unplaced.length,1)
})
test('长时游览中间保留午休且不重复计数',async()=>{
  const {days}=await plan({...trip,spots:[point(1,300)]},ride)
  const first=days[0]
  assert.equal(first.stops.length,1)
  assert.equal(first.events.filter(e=>e.number).reduce((s,e)=>s+e.end-e.start,0),300)
  assert.ok(first.events.some(e=>e.name==='午休'))
})

test('跨午休重新查询公交，晚休就地，连续排到指定的住宿到达时刻',async()=>{
  const calls=[]
  const query=async(a,b,date,time)=>{
    calls.push([a.name,b.name,date,time])
    const duration=a.name==='0'?73:b.name!=='0'?(time==='13:30'?82:89):time>'19:00'?73:72
    return {duration,mode:'公交'}
  }
  const spots=[1,2].map(x=>({...point(x,90),source:'百度地图'}))
  const {days:[d]}=await plan({...trip,spots,end:trip.start,base:{...defaults,start:'07:00'}},query)
  assert.deepEqual(d.notices,[])
  assert.equal(d.events.at(-1).start,minutes('20:00'))
  assert.equal(d.events.find(e=>e.name==='晚休').at,'2')
  assert.equal(d.events.find(e=>e.name==='午休').at,'1')
  assert.deepEqual(d.events.filter(e=>e.travel).map(e=>e.duration),[73,82,72])
  assert.ok(calls.some(c=>c.join(',')==='1,2,'+trip.start+',13:30'))
  assert.ok(calls.some(c=>c.join(',')==='2,0,'+trip.start+',18:48'))
  for(const [i,e] of d.events.entries()){
    if(i)assert.equal(d.events[i-1].end??d.events[i-1].start,e.start)
    if(i&&i<d.events.length-1)assert.ok(e.number||e.travel||['午休','晚休'].includes(e.name))
  }
  assert.deepEqual(spots.map(p=>p.duration),[90,90])
})

test('手动时长不变，提前返回保留到达时刻，不提示或填充空白时间',async()=>{
  const spots=[{...point(1,90),source:'自定义'}]
  const {days:[d]}=await plan({...trip,spots,end:trip.start},ride)
  assert.equal(d.stops[0].duration,90)
  assert.deepEqual(d.notices,[])
  assert.equal(d.events.at(-1).start,minutes('11:20'))
  assert.equal(d.events.length,5)
})

test('旧攻略仅隐藏提前返回提示，保留其他提示',()=>{
  const day={notices:['首段通勤与休息冲突','无法按 19:00 到达住宿，当前方案 15:19 到达。请增加景点、修改游玩时长或调整返回时间。']}
  assert.deepEqual(visibleNotices(day),['首段通勤与休息冲突'])
  assert.equal(day.notices.length,2)
})

test('缺少高德数据时停止生成，明确给出哪一段出错',async()=>{
  await assert.rejects(plan(trip,async()=>undefined),/09:00.*0 → 1.*未取得有效通勤耗时/)
  await assert.rejects(plan(trip,async()=>{throw Error('超时')}),/09:00.*0 → 1.*超时/)
})
