import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {loadEnvFile} from 'node:process'
import {guide} from './src/guides.js'
import {accounts} from './src/accounts.js'
import {lookupDuration} from './src/baidu.js'
import {drivingParams,readDriving,transitParams,readTransit} from './src/transit.js'
import {existsSync} from 'node:fs'
let cities
if(existsSync('.env'))loadEnvFile()
const account=accounts(process.env.TRAVEL_DB||'data/travelline.sqlite',{publicOrigin:process.env.PUBLIC_ORIGIN})
const host=process.env.BIND_HOST||'127.0.0.1'
const {AMAP_WEB_KEY:key,AMAP_JS_KEY:js,AMAP_SECURITY_CODE:code,PORT=5173}=process.env
const types={'/':'text/html','/app.js':'text/javascript','/src/planner.js':'text/javascript','/style.css':'text/css','/export.js':'text/javascript'}
async function api(path,params){
  const r=await fetch('https://restapi.amap.com/'+path+'?'+new URLSearchParams({...params,key}),{signal:AbortSignal.timeout(6500)})
  const data=await r.json()
  if(data.status!='1') throw Object.assign(Error('amap'),{code:data.infocode})
  return data
}
types['/postcard.png']='image/png'
types['/src/guides.js']='text/javascript'
types['/refresh.css']='text/css'
types['/src/session.js']='text/javascript'
types['/account.css']='text/css'
types['/src/checkins.js']='text/javascript'
types['/src/images.js']='text/javascript'
types['/src/poster.js']='text/javascript'
types['/checkins.css']='text/css'
const server=createServer(async(req,res)=>{
  const {pathname:p,searchParams:q}=new URL(req.url,'http://localhost')
  const send=o=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(o))}
  try{
    if(p==='/healthz')return await account(req,res,p,send)
    if(Object.hasOwn(types,p)){
      res.setHeader('Content-Type',types[p]+(p.endsWith('.png')?'':'; charset=utf-8'))
      return res.end(await readFile(p==='/'?'index.html':p.slice(1)))
    }
    if(['/api/account','/api/session','/api/login','/api/register','/api/logout','/api/trips','/api/code','/api/bind','/api/profile','/api/password','/api/checkins'].includes(p))return await account(req,res,p,send)
    if(p==='/api/duration'){
      const name=q.get('name')?.trim()
      const loc=q.get('loc')?.split(',').map(Number)
      if(!name||name.length>150||loc?.length!==2||!loc.every(Number.isFinite)||Math.abs(loc[0])>180||Math.abs(loc[1])>90){
        res.statusCode=400
        return send({error:'地点参数无效'})
      }
      return send(await lookupDuration({name,loc}))
    }
    if(p==='/api/config') return send({js})
    if(p.startsWith('/_AMapService/')){
      q.set('jscode',code)
      const target=new URL('https://restapi.amap.com')
      target.pathname=p.slice('/_AMapService'.length)
      target.search=q.toString()
      const r=await fetch(target,{redirect:'error',signal:AbortSignal.timeout(8000)})
      res.setHeader('Content-Type',r.headers.get('content-type')||'application/json')
      res.statusCode=r.status
      return res.end(Buffer.from(await r.arrayBuffer()))
    }
    if(p==='/api/cities'){
      if(!cities){
        const data=await api('v3/config/district',{keywords:'中国',subdistrict:2})
        cities=data.districts[0].districts.flatMap(p=>['北京市','天津市','上海市','重庆市'].includes(p.name)?[p]:p.districts)
          .filter(x=>x.center && !x.name.includes('辖区')).map(x=>({name:x.name.replace(/市$/,''),center:x.center.split(',').map(Number),id:x.adcode}))
      }
      return send(cities)
    }
    if(p==='/api/search'){
      const data=await api('v5/place/text',{keywords:q.get('q'),region:q.get('city'),city_limit:true,show_fields:'photos',page_size:10})
      return send(data.pois.filter(x=>typeof x.location==='string'&&x.location.includes(',')).map(x=>{
        const p={name:x.name,poiId:x.id,loc:x.location.split(',').map(Number),city:x.citycode,address:[x.cityname,x.adname,x.address].join(''),type:x.type,photo:x.photos?.[0]?.url?.replace(/^http:/,'https:')}
        return {...p,guide:guide(p)}
      }))
    }
    if(p==='/api/point'){
      const data=await api('v3/geocode/regeo',{location:q.get('loc')})
      const a=data.regeocode
      return send({name:a.formatted_address,city:a.addressComponent.citycode})
    }
    if(p==='/api/driving'||p==='/api/transit'){
      res.setHeader('Cache-Control','no-store')
      const driving=p==='/api/driving'
      const mode=driving?'驾车':'公交'
      const args=driving?drivingParams(q):transitParams(q)
      if(!args){
        res.statusCode=400
        return send({error:driving?'地点坐标无效，请重新选择地点':'地点坐标、城市代码或出发时间无效，请重新选择地点和时间'})
      }
      try{
        const data=await api(driving?'v5/direction/driving':'v5/direction/transit/integrated',args)
        const trip=driving?readDriving(data):readTransit(data)
        if(trip)return send(trip)
        res.statusCode=422
        return send({error:'高德未返回有效的'+mode+'方案或总耗时，请调整时间或地点'})
      }catch(error){
        res.statusCode=502
        return send({error:'高德'+mode+'查询失败'+(/^\d{5}$/.test(error.code)?'（'+error.code+'）':'')+'，请稍后重试'})
      }
    }
    res.writeHead(404).end()
  }catch{res.writeHead(502).end()}
})
server.listen(Number(PORT),host,()=>console.log('TravelLine http://'+host+':'+PORT))
for(const signal of ['SIGINT','SIGTERM']){
  process.once(signal,()=>{
    server.close(()=>process.exit(0))
    setTimeout(()=>process.exit(1),15000).unref()
  })
}
