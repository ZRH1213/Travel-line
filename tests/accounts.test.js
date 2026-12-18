import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {accounts} from '../src/accounts.js'
import {defaults} from '../src/planner.js'
import sharp from 'sharp'
import {verification} from '../src/mail.js'

test('注册、重复注册、登录、攻略隔离、并发冲突、退出及重新登录',async t=>{
  const inbox=new Map()
  const handle=accounts(':memory:',{sendCode:async(email,code)=>inbox.set(email,code)})
  const server=createServer((req,res)=>handle(req,res,req.url,x=>res.end(JSON.stringify(x))))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const call=async(path,body,cookie='',status=200)=>{
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
      method:body?'POST':'GET',headers:{'Content-Type':'application/json',cookie},body:JSON.stringify(body)})
    const data=await r.json()
    assert.equal(r.status,status,JSON.stringify(data))
    return {...data,cookie:r.headers.get('set-cookie')||''}
  }
  const guest=await call('account')
  assert.equal(guest.user,null)
  const a={username:'路人A',password:randomUUID(),email:'a@example.org'}
  await call('register',a,'',400)
  await call('code',{email:a.email})
  await call('code',{email:a.email},'',429)
  a.code=inbox.get(a.email)
  assert.match(a.code,/^\d{6}$/)
  await call('register',{...a,code:'bad'},'',400)
  const {cookie}=await call('register',a)
  assert.match(cookie,/HttpOnly/)
  assert.match(cookie,/Max-Age=604800/)
  assert.match(cookie,/SameSite=Strict/)
  await call('register',a,'',409)
  await call('register',{...a,username:'游客'},'',400)
  const {user}=await call('account',undefined,cookie)
  assert.equal((await call('session',undefined,cookie)).user.id,user.id)
  const trip={name:'杭州一日游',id:randomUUID(),base:defaults,hours:{},start:'2027-03-14',end:'2027-03-14',spots:[],transport:'transit'}
  const stop={name:'景点',loc:[120,30],duration:60}
  trip.spots=[stop]
  trip.result={unplaced:[],days:[{date:trip.start,stops:[stop],events:[]}]}
  const data={userId:user.id,revision:user.revision,trips:[trip]}
  await call('trips',data,'',401)
  await call('trips',data,cookie)
  await call('trips',data,cookie,409)
  const email='b@example.org'
  await call('code',{email})
  const b=await call('register',{username:'小王',password:randomUUID(),email,code:inbox.get(email)})
  assert.deepEqual((await call('account',undefined,b.cookie)).trips,[])
  await call('trips',data,b.cookie,401)
  const image='data:image/jpeg;base64,'+(await sharp({create:{width:100,height:100,channels:3,background:'#348abc'}}).jpeg().toBuffer()).toString('base64')
  const photo={tripId:trip.id,userId:user.id,date:trip.start,spot:'120,30',image,operation:'add'}
  await call('checkins',{...photo,spot:'0,0'},cookie,400)
  await call('checkins',{...photo,image:'oops'},cookie,400)
  const uploaded=await call('checkins',photo,cookie)
  const load={...photo,operation:'list'}
  await call('checkins',load,b.cookie,401)
  const secondUser=(await call('account',undefined,b.cookie)).user
  await call('checkins',{...load,userId:secondUser.id},b.cookie,404)
  await call('checkins',{...load,date:'2027-03-15'},cookie,404)
  assert.equal((await call('checkins',load,cookie)).photos[0].id,uploaded.id)
  await call('checkins',{...photo,id:uploaded.id,operation:'remove'},cookie)
  assert.deepEqual((await call('checkins',load,cookie)).photos,[])
  for(let i=0;i<3;i++)await call('checkins',photo,cookie)
  await call('checkins',photo,cookie,409)
  await call('logout',{},cookie)
  assert.equal((await call('account',undefined,cookie)).user,null)
  assert.equal((await call('session',undefined,cookie)).user,null)
  await call('login',{...a,password:randomUUID()},'',401)
  const signed=await call('login',a)
  assert.deepEqual((await call('account',undefined,signed.cookie)).trips,[trip])
  const profile={userId:user.id,username:'小明',avatar:image}
  await call('profile',{...profile,username:'小王'},signed.cookie,409)
  await call('profile',profile,signed.cookie)
  const other=await call('login',{username:a.email,password:a.password})
  const changed=(await call('account',undefined,other.cookie)).user
  assert.equal(changed.username,'小明')
  assert.ok(changed.avatar.startsWith('data:image/jpeg'))
  const update={userId:user.id,password:a.password,next:randomUUID()}
  await call('password',{...update,password:randomUUID()},signed.cookie,401)
  const rotated=await call('password',update,signed.cookie)
  assert.equal((await call('account',undefined,other.cookie)).user,null)
  assert.equal((await call('account',undefined,rotated.cookie)).user.id,user.id)
  await call('login',{username:'小明',password:a.password},'',401)
  await call('login',{username:'小明',password:update.next})
})

test('验证码限制用途、有效期和错误次数',async()=>{
  let now=1e9,received
  const codes=verification(async(_,code)=>received=code,()=>now)
  const email='a@example.org'
  await codes.issue(email,'register','ip')
  assert.throws(()=>codes.check(email,received,'bind:1'))
  for(let i=0;i<5;i++)assert.throws(()=>codes.check(email,'bad','register'))
  assert.throws(()=>codes.check(email,received,'register'))
  await assert.rejects(codes.issue(email,'register','ip'))
  now+=60001
  await codes.issue(email,'register','ip')
  now+=300001
  assert.throws(()=>codes.check(email,received,'register'))
})
