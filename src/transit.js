// 高德路径规划 2.0，驾车及公交 https://lbs.amap.com/api/webservice/guide/api/newroute
function coordinate(value){
  const parts=value?.split(',')
  if(parts?.length!==2||parts.some((x,i)=>!x.trim()||!Number.isFinite(+x)||Math.abs(+x)>(i?90:180)))return
  return parts.map(x=>Number(x).toFixed(6)).join(',')
}

export function drivingParams(q){
  const origin=coordinate(q.get('a')),destination=coordinate(q.get('b'))
  if(!origin||!destination)return
  const args={origin,destination,strategy:32,show_fields:'cost'}
  for(const [key,field] of [['fromId','origin_id'],['toId','destination_id']]){
    const id=q.get(key)
    if(id&&/^[a-zA-Z0-9]{5,32}$/.test(id))args[field]=id
  }
  return args
}

export function transitParams(q){
  const origin=coordinate(q.get('a')),destination=coordinate(q.get('b'))
  const city1=q.get('c'),city2=q.get('d'),date=q.get('date'),time=q.get('time')
  if(!origin||!destination||![city1,city2].every(x=>/^\d{3,4}$/.test(x))
    ||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return
  const args={origin,destination,city1,city2,date,time:time.replace(':','-'),strategy:0,AlternativeRoute:1,show_fields:'cost'}
  const originpoi=q.get('fromId'),destinationpoi=q.get('toId')
  if([originpoi,destinationpoi].every(x=>x&&/^[a-zA-Z0-9]{5,32}$/.test(x)))Object.assign(args,{originpoi,destinationpoi})
  return args
}

function positiveInteger(raw){
  if(!['string','number'].includes(typeof raw)||!/^\d+$/.test(raw))return
  const value=Number(raw)
  if(Number.isSafeInteger(value)&&value>0)return value
}

export function readDriving(data){
  const path=data?.route?.paths?.[0]
  const seconds=positiveInteger(path?.cost?.duration)
  if(data?.status!='1'||!seconds)return
  return {provider:'高德地图',mode:'驾车',seconds,duration:Math.ceil(seconds/60),distanceMeters:positiveInteger(path.distance)}
}

export function readTransit(data){
  const route=data?.route?.transits?.[0]
  const seconds=positiveInteger(route?.cost?.duration)
  if(data?.status!='1'||!seconds)return
  const lines=[]
  for(const segment of Array.isArray(route.segments)?route.segments:[]){
    const line=segment.bus?.buslines?.[0]?.name||segment.railway?.name
    if(typeof line==='string')lines.push(line)
  }
  return {provider:'高德地图',mode:'公交',seconds,duration:Math.ceil(seconds/60),lines}
}
