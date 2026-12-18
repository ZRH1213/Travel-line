import test from 'node:test'
import assert from 'node:assert/strict'
import {accounts} from '../src/accounts.js'

async function invoke(handle,host,origin,path='/api/account'){
  const req={method:'GET',headers:{host,origin}}
  const headers={}
  const res={statusCode:200,setHeader:(name,value)=>{headers[name]=value}}
  let body
  await handle(req,res,path,data=>{body=data})
  return {status:res.statusCode,body,headers}
}

test('默认只允许本机账号请求，健康检查无需登录且不返回账号',async()=>{
  const handle=accounts(':memory:')
  assert.equal((await invoke(handle,'localhost:5173','http://localhost:5173')).status,200)
  assert.equal((await invoke(handle,'other.example','https://other.example')).status,403)
  assert.equal((await invoke(handle,'127.0.0.1:5173','http://localhost:5173')).status,403)
  const health=await invoke(handle,'127.0.0.1:5173',undefined,'/healthz')
  assert.deepEqual(health.body,{ok:true})
  assert.equal(health.headers['Cache-Control'],'no-store')
})

test('指定反代域名时校验 Host 和 Origin，允许容器内部健康检查',async()=>{
  const handle=accounts(':memory:',{publicOrigin:'https://travel.example.com/'})
  const site='travel.example.com'
  assert.equal((await invoke(handle,site,'https://'+site)).status,200)
  assert.equal((await invoke(handle,site,undefined)).status,200)
  assert.equal((await invoke(handle,site,'http://'+site)).status,403)
  assert.equal((await invoke(handle,site,'https://other.example')).status,403)
  assert.equal((await invoke(handle,'other.example','https://'+site)).status,403)
  assert.equal((await invoke(handle,'127.0.0.1:5173',undefined,'/healthz')).status,200)
  assert.throws(()=>accounts(':memory:',{publicOrigin:'https://example.com/app'}),/PUBLIC_ORIGIN/)
})
