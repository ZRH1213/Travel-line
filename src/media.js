import sharp from 'sharp'
import {randomUUID} from 'node:crypto'
import {reject} from './mail.js'

export async function jpeg(value,avatar=false){
  if(typeof value!=='string'||!value.startsWith('data:image/jpeg;base64,')||value.length>3500000)reject(400,'请上传有效的照片')
  try{
    const bytes=Buffer.from(value.slice(23),'base64')
    if(bytes[0]!==255||bytes[1]!==216)throw Error()
    const image=sharp(bytes,{limitInputPixels:5000000,failOn:'error'}).rotate()
    return await (avatar?image.resize(240,240,{fit:'cover'}):image.resize(1440,1440,{fit:'inside',withoutEnlargement:true})).jpeg({quality:87}).toBuffer()
  }catch{reject(400,'照片无法读取，请更换图片')}
}
export const uri=bytes=>bytes?'data:image/jpeg;base64,'+Buffer.from(bytes).toString('base64'):null

export function media(db){
  db.exec('CREATE TABLE IF NOT EXISTS checkins ('+
    'id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,trip_id TEXT NOT NULL,day TEXT NOT NULL,spot TEXT NOT NULL,'+
    'photo BLOB NOT NULL, created_at INTEGER NOT NULL,'+
    'FOREIGN KEY(user_id,trip_id) REFERENCES trips(user_id,trip_id) ON DELETE CASCADE);'+
    'CREATE INDEX IF NOT EXISTS photo_lookup ON checkins(user_id,trip_id,day,spot)')
  return async function handle(body,current){
    const {userId,tripId,date,spot,operation}=body
    function check(){
      if(!userId||current()?.id!==userId)reject(401,'请重新登录')
      if(typeof tripId!=='string'||typeof date!=='string')reject(400,'缺少行程或日期')
      const trip=db.prepare('SELECT content FROM trips WHERE user_id=? AND trip_id=?').get(userId,tripId)
      const day=trip&&JSON.parse(trip.content).result?.days.find(x=>x.date===date)
      if(!day)reject(404,'请先保存当天路线')
      if(operation!=='list'&&!day.stops.some(p=>String(p.loc)===spot))reject(400,'未找到当天的打卡景点')
    }
    check()
    const args=[userId,tripId,date]
    if(operation==='list'){
      const rows=db.prepare('SELECT id,spot,photo FROM checkins WHERE user_id=? AND trip_id=? AND day=? ORDER BY created_at,rowid').all(...args)
      return {photos:rows.map(p=>({id:p.id,spot:p.spot,src:uri(p.photo)}))}
    }
    if(operation==='remove'&&typeof body.id==='string'){
      db.prepare('DELETE FROM checkins WHERE user_id=? AND trip_id=? AND day=? AND spot=? AND id=?').run(...args,spot,body.id)
      return {ok:true}
    }
    if(operation!=='add')reject(400,'未知操作')
    const bytes=await jpeg(body.image)
    check()
    if(db.prepare('SELECT count(*) AS n FROM checkins WHERE user_id=? AND trip_id=? AND day=? AND spot=?').get(...args,spot).n>=3)reject(409,'每个景点最多上传 3 张照片')
    const id=randomUUID()
    db.prepare('INSERT INTO checkins VALUES(?,?,?,?,?,?,?)').run(id,...args,spot,bytes,Date.now())
    return {id,spot,src:uri(bytes)}
  }
}
