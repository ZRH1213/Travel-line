import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { validate } from './planner.js'
import { verification,address } from './mail.js'
import { media,jpeg,uri } from './media.js'

const derive=promisify(scrypt)
const digest=s=>createHash('sha256').update(s).digest('hex')
const hash=(password,salt)=>derive(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024})
const lifetime=7*86400
function fail(status,message){throw Object.assign(new Error(message),{status})}

async function json(req){
  if(req.headers['content-type']?.split(';')[0]!=='application/json')fail(415,'需要 JSON 数据')
  let size=0
  const parts=[]
  for await(const chunk of req){
    size+=chunk.length
    if(size>5*1024*1024)fail(413,'攻略数据超过 5 MB，未保存')
    parts.push(chunk)
  }
  try{
    const body=JSON.parse(Buffer.concat(parts).toString('utf8'))
    if(body && typeof body==='object' && !Array.isArray(body))return body
  }catch{}
  fail(400,'无效请求')
}

function validTrip(t){
  const date=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))
  const place=p=>typeof p?.name==='string'&&Array.isArray(p.loc)&&p.loc.length===2&&p.loc.every(Number.isFinite)
  return typeof t?.id==='string' && /^[\w-]{1,80}$/.test(t.id) && typeof t.name==='string' && !!t.name.trim()
    && date(t.start)&&date(t.end)&&t.end>=t.start && t.base && !validate(t.base)
    && t.hours && Object.values(t.hours).every(h=>h&&!validate(h))
    && (!t.home||place(t.home)) && Array.isArray(t.spots)
    && t.spots.every(p=>place(p)&&Number.isInteger(p.duration)&&p.duration>0&&p.duration<=1440)
    && (!t.result || (Array.isArray(t.result.unplaced)&&Array.isArray(t.result.days)&&t.result.days.length
      && t.result.days.every(day=>Array.isArray(day.events)&&Array.isArray(day.stops))))
}

export function accounts(file,{sendCode,publicOrigin=''}={}){
  const site=publicOrigin?new URL(publicOrigin):null
  if(site && (!['http:','https:'].includes(site.protocol)||site.pathname!=='/'||site.search||site.hash||site.username||site.password)){
    throw Error('PUBLIC_ORIGIN 只允许包含协议、主机和端口')
  }
  const useSecure=site?.protocol==='https:'||process.env.COOKIE_SECURE==='1'
  mkdirSync(dirname(file),{recursive:true})
  const db=new DatabaseSync(file)
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      salt TEXT NOT NULL, password_hash BLOB NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions(
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trips(
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      trip_id TEXT NOT NULL, position INTEGER NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL,
      updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,trip_id)
    );
  `)
  const run=(sql,...args)=>db.prepare(sql).run(...args)
  const get=(sql,...args)=>db.prepare(sql).get(...args)
  const columns=db.prepare('PRAGMA table_info(users)').all().map(c=>c.name)
  if(!columns.includes('email'))db.exec('ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE')
  if(!columns.includes('avatar'))db.exec('ALTER TABLE users ADD COLUMN avatar BLOB')
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email) WHERE email IS NOT NULL')
  const codes=verification(sendCode)
  const photos=media(db)
  const attempts=new Map()
  let active=0
  return async function handle(req,res,path,send){
    res.setHeader('Cache-Control','no-store')
    const token=digest(req.headers.cookie?.match(/(?:^|;\s*)tl_sid=([a-f0-9]{64})(?:;|$)/)?.[1]||'')
    const cookie=(id,ttl)=>res.setHeader('Set-Cookie','tl_sid='+id+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+ttl+(useSecure?'; Secure':''))
    const now=Date.now()
    try{
      if(path==='/healthz'){
        get('SELECT id FROM users LIMIT 1')
        return send({ok:true})
      }
      const host=(req.headers.host||'').toLowerCase()
      const allowed=site ? host===site.host : /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
      const origin=site?.origin||'http://'+host
      if(!allowed||(req.headers.origin&&req.headers.origin!==origin))fail(403,'请求来源无效')
      const current=()=>get('SELECT u.id,u.username,u.email,u.revision FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?',token,Date.now())
      if(path==='/api/session'&&req.method==='GET'){
        const u=current()
        return send({user:u?{id:u.id}:null})
      }
      if(path==='/api/account'&&req.method==='GET'){
        const user=current()
        if(!user)return send({user:null})
        user.avatar=uri(get('SELECT avatar FROM users WHERE id=?',user.id).avatar)
        const trips=db.prepare('SELECT content FROM trips WHERE user_id=? ORDER BY position').all(user.id).map(r=>JSON.parse(r.content))
        return send({user,trips})
      }
      if(req.method!=='POST')fail(405,'不支持此请求方式')
      const body=await json(req)
      const owner=()=>{
        const u=current()
        if(!u||u.id!==body.userId)fail(401,'登录已失效或账号已更换')
        return u
      }
      const username=typeof body.username==='string'?body.username.trim().normalize('NFKC'):''
      const validName=()=>{
        if(!/^[\p{L}\p{N}_-]{2,32}$/u.test(username))fail(400,'用户名需为 2–32 位中英文、数字、下划线或短横线')
      }
      if(path==='/api/checkins')return send(await photos(body,current))
      if(path==='/api/code'||path==='/api/bind'){
        const email=address(body.email)
        const binding=path==='/api/bind'||body.binding===true
        const u=binding?owner():null
        if(u?.email)fail(409,'此账号已绑定邮箱')
        if(get('SELECT id FROM users WHERE email=?',email))fail(409,'该邮箱已被使用')
        const purpose=binding?'bind:'+u.id:'register'
        if(path==='/api/code')await codes.issue(email,purpose,req.socket.remoteAddress)
        else{
          codes.check(email,body.code,purpose)
          run('UPDATE users SET email=? WHERE id=?',email,u.id)
        }
        return send({ok:true,email})
      }
      if(path==='/api/profile'){
        const u=owner()
        validName()
        const avatar=body.avatar?await jpeg(body.avatar,true):null
        owner()
        const result=run('UPDATE OR IGNORE users SET username=?,avatar=CASE WHEN ? THEN avatar ELSE ? END WHERE id=?',username,body.avatar===undefined?1:0,avatar,u.id)
        if(!result.changes)fail(409,'用户名已被使用')
        return send({username,avatar:uri(get('SELECT avatar FROM users WHERE id=?',u.id).avatar)})
      }
      if(path==='/api/logout'){
        run('DELETE FROM sessions WHERE token_hash=?',token)
        cookie('',0)
        return send({ok:true})
      }
      if(path==='/api/trips'){
        const {trips,revision,userId}=body
        const user=current()
        if(!user||user.id!==userId)fail(401,'登录已失效或账号已更换')
        if(!Array.isArray(trips)||!trips.length||!trips.every(validTrip)||new Set(trips.map(t=>t.id)).size!==trips.length)fail(400,'行程格式错误，保存失败')
        db.exec('BEGIN IMMEDIATE')
        try{
          if(!Number.isSafeInteger(revision)||!run('UPDATE users SET revision=revision+1 WHERE id=? AND revision=?',user.id,revision).changes)fail(409,'其他页面已修改攻略，请刷新后重试')
          const upsert=db.prepare(`INSERT INTO trips VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,trip_id)
            DO UPDATE SET position=excluded.position,title=excluded.title,content=excluded.content,updated_at=excluded.updated_at
            WHERE trips.content<>excluded.content OR trips.position<>excluded.position`)
          trips.forEach((t,i)=>upsert.run(user.id,t.id,i,t.name,JSON.stringify(t),now))
          db.exec('COMMIT')
        }catch(e){db.exec('ROLLBACK');throw e}
        return send({revision:revision+1})
      }
      if(!['/api/register','/api/login','/api/password'].includes(path))fail(404,'接口不存在')
      const changing=path==='/api/password'
      const register=path==='/api/register'
      const email=register?address(body.email):null
      const byEmail=!register&&!changing&&username.includes('@')
      if(!changing&&!byEmail)validName()
      const password=body.password
      if(typeof password!=='string'||password.length<8||password.length>128)fail(400,'密码长度需为 8–128 位')
      const ip=path+':'+req.socket.remoteAddress
      const recent=(attempts.get(ip)||[]).filter(x=>x>now-60000)
      if(recent.length>=12||active>=4)fail(429,'尝试过于频繁，请稍后重试')
      attempts.set(ip,[...recent,now])
      const record=changing?get('SELECT * FROM users WHERE id=?',owner().id)
        :byEmail?get('SELECT * FROM users WHERE email=?',address(username)):get('SELECT * FROM users WHERE username=?',username)
      if(register&&record)fail(409,'此用户名已注册')
      const salt=record?.salt||randomBytes(16).toString('hex')
      let key
      active++
      try{key=await hash(password,salt)}finally{active--}
      let id=record?.id
      if(register){
        codes.check(email,body.code,'register')
        const result=run('INSERT OR IGNORE INTO users(username,salt,password_hash,created_at,email) VALUES(?,?,?,?,?)',username,salt,key,now,email)
        if(!result.changes)fail(409,'此用户名或邮箱已注册')
        id=result.lastInsertRowid
      }else if(!record||!timingSafeEqual(record.password_hash,key)||get('SELECT salt FROM users WHERE id=?',id)?.salt!==salt)fail(401,changing?'原密码错误':'用户名或密码错误')
      if(changing){
        if(typeof body.next!=='string'||body.next.length<8||body.next.length>128||body.next===password)fail(400,'新密码需为 8–128 位且不能与原密码相同')
        const newSalt=randomBytes(16).toString('hex')
        const newHash=await hash(body.next,newSalt)
        owner()
        run('UPDATE users SET salt=?,password_hash=? WHERE id=?',newSalt,newHash,id)
        run('DELETE FROM sessions WHERE user_id=?',id)
      }
      const session=randomBytes(32).toString('hex')
      run('DELETE FROM sessions WHERE expires_at<=? OR token_hash=?',now,token)
      run('INSERT INTO sessions VALUES(?,?,?)',digest(session),id,now+lifetime*1000)
      cookie(session,lifetime)
      return send({ok:true})
    }catch(e){
      res.statusCode=e.status||500
      send({error:e.status?e.message:'账号服务暂不可用'})
    }
  }
}
