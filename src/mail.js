import nodemailer from 'nodemailer'
import {randomInt,randomBytes,createHmac,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'

export function reject(status,message){throw Object.assign(new Error(message),{status})}
export function address(value){
  const email=typeof value==='string'?value.trim().toLowerCase():''
  if(!/^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)||email.length>254)reject(400,'请输入有效的邮箱地址')
  return email
}
export function qqTransport(){
  let file={}
  try{file=parseEnv(readFileSync('.env','utf8'))}catch{}
  const user=(file.QQ_MAIL_USER||process.env.QQ_MAIL_USER||'').trim()
  const pass=(file.QQ_MAIL_AUTH_CODE||process.env.QQ_MAIL_AUTH_CODE||'').replace(/\s/g,'')
  if(!user||!pass)reject(503,'发信邮箱未配置，请在服务器设置 QQ 邮箱和 SMTP 授权码')
  const smtp=nodemailer.createTransport({service:'QQ',auth:{user,pass},connectionTimeout:7000,
    greetingTimeout:7000,socketTimeout:12000,disableFileAccess:true,disableUrlAccess:true})
  return {user,smtp}
}
export async function deliver(email,code,purpose){
  const {user,smtp}=qqTransport()
  try{
    const operation=purpose==='register'?'注册':'绑定邮箱'
    await smtp.sendMail({
      from:{name:'TravelLine',address:user},to:email,
      subject:'TravelLine '+operation+'验证码',
      text:'你好！\n\n你正在为 TravelLine '+operation+'，验证码为 '+code+'，5 分钟内有效。请勿将验证码告诉他人。\n\n如果不是你本人操作，请忽略本邮件。'
    })
  }catch(e){
    reject(503,e.code==='EAUTH'?'QQ 邮箱认证失败，请检查 SMTP 授权码':'验证码发送失败，请检查邮箱地址或稍后重试')
  }finally{smtp.close()}
}

export function verification(send=deliver,clock=Date.now){
  const secret=randomBytes(32), codes=new Map(),recent=new Map()
  const mac=(key,code)=>createHmac('sha256',secret).update(key+':'+code).digest()
  return {
    async issue(email,purpose,ip){
      const now=clock()
      for(const [mail,item] of codes)if(item.expiry<=now)codes.delete(mail)
      const previous=codes.get(email)
      const attempts=(recent.get(ip)||[]).filter(t=>now-t<3600000)
      if(previous?.sending||previous?.issued>now-60000)reject(429,'请等待 60 秒再发送')
      if(attempts.length>=15)reject(429,'本小时发送次数过多，请稍后重试')
      recent.set(ip,[...attempts,now])
      const code=String(randomInt(1000000)).padStart(6,'0')
      const entry={purpose,issued:now,expiry:now+300000,hash:mac(email,code),tries:5,sending:true}
      codes.set(email,entry)
      try{await send(email,code,purpose);entry.sending=false}
      catch(e){codes.delete(email);throw e}
    },
    check(email,code,purpose){
      const entry=codes.get(email)
      if(!entry||entry.sending||entry.tries<=0||entry.purpose!==purpose||clock()>=entry.expiry)reject(400,'验证码未发送或已失效，请重新获取')
      if(typeof code!=='string'||!/^\d{6}$/.test(code)||!timingSafeEqual(entry.hash,mac(email,code))){
        entry.tries--
        reject(400,entry.tries?'验证码错误':'尝试次数过多，请重新获取验证码')
      }
      codes.delete(email)
    }
  }
}
