import {clock,visibleNotices,travelMode} from './src/planner.js'
export function download(trip,index){
  const day=trip.result.days[index]
  const notices=visibleNotices(day)
  const canvas=document.createElement('canvas')
  canvas.width=1080
  canvas.height=860+Math.max(1,day.events.length)*82+notices.length*44
  const c=canvas.getContext('2d'), blue='#3163f5',ink='#18253d',gray='#65758b'
  const label=(s,x,y,size=28,color=ink,weight=500,width=945)=>{
    c.fillStyle=color
    c.font=weight+' '+size+'px "Microsoft Yahei",sans-serif'
    c.fillText(s,x,y,width)
  }
  c.fillStyle='white';c.fillRect(0,0,1080,canvas.height)
  label('TravelLine     /     DAY '+(index+1)+'     /     '+day.date,60,68,28,blue,700)
  label(trip.name,60,142,48,ink,700)
  c.fillStyle='#eff5ff';c.fillRect(60,182,960,486)
  label('北 ↑',916,233,22,gray)
  const points=[trip.home,...day.stops]
  const xy=points.map(({loc:[x,y]})=>[x*Math.cos(trip.home.loc[1]*Math.PI/180),-y])
  const xs=xy.map(p=>p[0]),ys=xy.map(p=>p[1])
  const mx=(Math.min(...xs)+Math.max(...xs))/2,my=(Math.min(...ys)+Math.max(...ys))/2
  const k=Math.min(810/Math.max(0.001,Math.max(...xs)-Math.min(...xs)),350/Math.max(0.001,Math.max(...ys)-Math.min(...ys)))
  const path=xy.map(([x,y])=>[540+(x-mx)*k,425+(y-my)*k])
  c.strokeStyle=blue;c.lineWidth=6
  c.beginPath()
  for(const [x,y] of path)c.lineTo(x,y)
  c.closePath();c.stroke()
  const used=[]
  path.forEach(([x,y],i)=>{
    let a=x,b=y
    for(let j=0;j<120 && used.some(([u,v])=>Math.hypot(u-a,v-b)<56);j++){
      a=Math.min(986,Math.max(94,x+12*Math.sqrt(j)*Math.cos(j*2.4)))
      b=Math.min(634,Math.max(216,y+12*Math.sqrt(j)*Math.sin(j*2.4)))
    }
    used.push([a,b])
    c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.stroke()
    c.beginPath();c.arc(a,b,26,0,2*Math.PI);c.fillStyle=i?blue:'#ed8839';c.fill()
    c.textAlign='center';label(i||'宿',a,b+9,25,'white',700);c.textAlign='left'
  })
  label('路线示意图   ·   按序号游览后返回住宿   ·   非导航路线',60,718,23,gray)
  if(!day.events.length)label('当天未安排景点',60,808)
  day.events.forEach((e,i)=>{
    const y=807+82*i
    label(clock(e.start)+(e.end?' – '+clock(e.end):''),60,y,26,gray)
    label((e.number?e.number+'   ':'')+e.name,298,y,30,e.travel?gray:ink,e.travel?400:700,718)
  })
  notices.forEach((s,i)=>label(s,60,807+82*day.events.length+i*44,22,'#ac5700'))
  const transit=travelMode(trip)==='transit'
  label(transit?'公交耗时来自高德地图推荐方案，向上取整至分钟。出行前请核对实际班次。':'驾车耗时来自查询时的高德推荐方案，向上取整至分钟。实际耗时随路况变化。',60,canvas.height-40,22,gray)
  const a=document.createElement('a')
  a.download=trip.name+'-'+day.date+'.png'
  a.href=canvas.toDataURL()
  a.click()
}
