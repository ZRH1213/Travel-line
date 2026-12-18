import {distance} from './planner.js'

const cache=new Map()
const waiting=new Map()
const numeric={'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10}
const part=/^(\d+(?:\.\d+)?)(分钟|分|小时|时|天|日)?$/
export function parseDuration(input){
  if(typeof input!=='string'||input.length>60)return null
  const label=input.trim()
  const text=label.normalize('NFKC').replace(/\s|建议游玩|左右|大约|约|个/g,'')
    .replace(/[一二两三四五六七八九十]/g,s=>numeric[s])
    .replace(/(\d+)小时半/g,'$1.5小时').replace(/半/g,'0.5')
    .replace(/(\d+)小时(\d+)分钟/g,(_,h,m)=>(Number(h)*60+Number(m))+'分钟')
  const bounds=text.split(/[-–—~至到]/).map(s=>part.exec(s))
  if(bounds.length>2||bounds.some(x=>!x)||!bounds.at(-1)[2])return null
  const minutes=bounds.map(([,num,unit])=>{
    const u=unit||bounds.at(-1)[2]
    return Number(num)*(/[天日]/.test(u)?480:u.includes('时')?60:1)
  })
  if(minutes[0]<=0||minutes[0]>minutes.at(-1)||minutes.at(-1)>1440)return null
  return {provider:'百度地图',label,minutes:Math.max(1,Math.round((minutes[0]+minutes.at(-1))/2)),dayUnit:/天|日/.test(text)}
}

function normalize(name){
  return name.replace(/[（(][^()（）]*[）)]/g,'').replace(/\s/g,'')
    .replace(/^西湖风景名胜区[-·]?/,'').replace(/(风景名胜区|风景区|景区)$/,'')
}
export function matchPlace(place,results){
  const name=normalize(place.name)
  if(!name)return
  return results.filter(r=>r.uid && r.location && r.name)
    .map(r=>({...r,km:distance(place,{loc:[r.location.lng,r.location.lat]})}))
    .filter(r=>r.km<3 && (normalize(r.name)===name||normalize(r.name)===name+'公园'||normalize(r.name)+'公园'===name))
    .sort((a,b)=>a.km-b.km)[0]
}
async function baidu(path,params){
  const query=new URLSearchParams({...params,ak:process.env.BAIDU_MAP_AK,output:'json',scope:2,ret_coordtype:'gcj02ll'})
  const response=await fetch('https://api.map.baidu.com/place/v3/'+path+'?'+query,{
    redirect:'error',signal:AbortSignal.timeout(5000)
  })
  const data=await response.json()
  if(!response.ok||Number(data.status)!==0)throw Error('baidu')
  return data.results||[]
}

export async function queryDuration(place,call=baidu){
  const [lng,lat]=place.loc
  const nearby=await call('around',{query:place.name,location:lat+','+lng,coord_type:2,radius:3000,radius_limit:true,page_size:10})
  const hit=matchPlace(place,nearby)
  if(!hit)return {reason:'未匹配到百度同名景点'}
  const details=await call('detail',{uid:hit.uid})
  const detail=details.find(r=>r.uid===hit.uid)
  const guide=parseDuration(detail?.detail_info?.sug_time)
  return guide?{guide:{...guide,place:detail.name}}:{reason:'百度未提供可用的建议时长'}
}

export async function lookupDuration(place){
  if(!process.env.BAIDU_MAP_AK)return {reason:'未配置百度地图 AK'}
  const key=JSON.stringify(place)
  const item=cache.get(key)
  if(item?.expiry>Date.now())return item.data
  if(waiting.has(key))return waiting.get(key)
  const task=queryDuration(place).then(data=>{
    if(cache.size>=500)cache.delete(cache.keys().next().value)
    cache.set(key,{data,expiry:Date.now()+30*60000})
    return data
  }).catch(()=>({reason:'百度地图暂不可用'})).finally(()=>waiting.delete(key))
  waiting.set(key,task)
  return task
}
