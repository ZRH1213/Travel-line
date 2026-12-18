import {compress} from './images.js'
export async function request(path,body){
  const options=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}
  const r=await fetch('/api/'+path,{...options,credentials:'same-origin',signal:AbortSignal.timeout(35000),cache:'no-store'})
  const data=await r.json()
  if(!r.ok){
    if(r.status===401&&!['login','register'].includes(path)&&data.error!=='原密码错误')
      window.dispatchEvent(new Event('session-expired'))
    throw Error(data.error||'请求失败，请稍后重试')
  }
  return data
}

export async function session(){
  const gate=document.querySelector('#authGate')
  let state
  try{state=await request('account')}
  catch(e){
    gate.innerHTML='<div class="loginCard"><p class="loginBrand">TravelLine</p><h1>暂时无法连接</h1><p>请检查网络或本地服务后重试。</p><button class="primary" onclick="location.reload()">重新连接</button></div>'
    throw e
  }
  const {user}=state
  let locked=!user
  const profile=document.querySelector('#profile')
  const status=document.querySelector('#sync')
  function paint(){
    profile.textContent=user?.username||'登录'
    if(user?.avatar){
      const img=new Image()
      img.src=user.avatar
      img.alt=''
      profile.prepend(img)
    }
  }
  paint()
  profile.title=user?'账号与攻略':'登录或注册'
  let saved=JSON.stringify(state.trips),pending,saving,failed=false
  function mark(message,error=false){
    status.hidden=!message
    status.textContent=message
    status.classList.toggle('failure',error)
  }
  async function flush(){
    while(pending && pending!==saved){
      const copy=pending
      mark('正在保存…')
      try{
        const response=await request('trips',{userId:user.id,revision:user.revision,trips:JSON.parse(copy)})
        user.revision=response.revision
        saved=copy
        failed=false
        mark('已保存')
      }catch(e){
        failed=true
        mark(e.message+' · 重试',true)
        break
      }
    }
  }
  function save(trips){
    if(locked)return
    if(!user){
      localStorage.setItem('travel-v1',JSON.stringify(trips))
      return
    }
    pending=JSON.stringify(trips)
    if(!saving)saving=flush().finally(()=>{saving=null})
  }
  status.onclick=()=>{if(failed&&!saving)saving=flush().finally(()=>{saving=null})}
  window.addEventListener('beforeunload',e=>{
    if(user&&pending&&pending!==saved){e.preventDefault();e.returnValue=true}
  })
  async function settled(){
    await saving
    if(pending&&pending!==saved)throw Error('当前修改尚未保存，请先重试保存。')
  }
  const mailFields='<label>邮箱<input type="email" name="email" required autocomplete="email" placeholder="接收验证码的邮箱"></label>'+
    '<div class="codeRow"><input aria-label="邮箱验证码" name="code" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6}" maxlength="6" placeholder="6 位验证码"><button type="button" class="soft" id="sendCode">获取验证码</button></div>'
  function wireCode(form,binding=false){
    const button=form.querySelector('#sendCode')
    button.onclick=async()=>{
      const email=form.elements.email
      if(!email.reportValidity())return
      const msg=form.querySelector('.error')
      button.disabled=true
      button.textContent='发送中…'
      msg.textContent=''
      try{
        await request('code',{email:email.value,binding,userId:user?.id})
        msg.classList.add('ok')
        msg.textContent='验证码已发送，5 分钟内有效'
        form.elements.code.focus()
        let secs=60
        button.textContent=secs+' 秒'
        const timer=setInterval(()=>{
          if(--secs===0||!button.isConnected){
            clearInterval(timer)
            button.disabled=false
            button.textContent='重新获取'
          }else button.textContent=secs+' 秒'
        },1000)
      }catch(e){
        msg.classList.remove('ok')
        msg.textContent=e.message
        button.disabled=false
        button.textContent='重新获取'
      }
    }
  }
  const message='<p class="error" role="status"></p>'
  function formAction(form,action){
    form.onsubmit=async e=>{
      e.preventDefault()
      const submit=form.querySelector('.primary')
      const msg=form.querySelector('.error')
      msg.classList.remove('ok')
      msg.textContent=''
      submit.disabled=true
      try{await action(Object.fromEntries(new FormData(form)))}
      catch(e){msg.textContent=e.message}
      finally{submit.disabled=false}
    }
  }
  function account(mode,options){
    const {popup,trips,imported}=options
    const back=()=>account('profile',options)
    if(user&&!locked){
      if(mode==='password'||mode==='bind'){
        const bind=mode==='bind'
        popup(bind?'绑定邮箱':'修改密码','<form id="auth">'+(bind?mailFields:
          '<label>当前密码<input type="password" name="password" autocomplete="current-password" required></label>'+
          '<label>新密码<input type="password" name="next" autocomplete="new-password" minlength="8" maxlength="128" required></label>'+
          '<label>确认新密码<input type="password" name="confirm" autocomplete="new-password" required></label><small>修改后，其他设备将退出登录。</small>')+
          message+'<button class="primary">确认'+(bind?'绑定':'修改')+'</button><button type="button" id="back">返回个人中心</button></form>')
        const form=document.querySelector('#auth')
        form.querySelector('#back').onclick=back
        if(bind)wireCode(form,true)
        formAction(form,async data=>{
          if(!bind&&data.next!==data.confirm)throw Error('两次输入的新密码不一致')
          await settled()
          const result=await request(mode,{...data,userId:user.id})
          if(bind)user.email=result.email
          account('profile',options)
          const msg=document.querySelector('#account .error')
          msg.classList.add('ok')
          msg.textContent=bind?'邮箱已绑定':'密码已修改，其他设备已退出'
        })
        return
      }
      const local=JSON.parse(localStorage.getItem('travel-v1')||'[]')
      const extra=local.filter(p=>!trips.some(t=>p.id&&t.id===p.id))
      popup('个人中心','<div id="account"><form id="profileForm">'+
        '<div class="avatarRow"><div id="face"></div><div><label class="uploadFace">上传头像<input id="faceFile" type="file" accept="image/*"></label><button id="clearFace" type="button">移除</button><small>图片将居中裁剪为正方形</small></div></div>'+
        '<label>用户名<input name="username" autocomplete="username" required minlength="2" maxlength="32"></label>'+
        '<div class="accountRow"><span id="mailAddress"></span><button type="button" id="security">修改密码</button></div>'+
        message+'<button class="primary">保存资料</button></form>'+
        '<small>已保存 '+trips.length+' 份行程</small>'+
        (extra.length?'<button class="soft" id="import">导入本浏览器的 '+extra.length+' 份游客行程</button>':'')+
        '<button id="logout">退出登录</button></div>')
      const box=document.querySelector('#account')
      const form=box.querySelector('form')
      const msg=box.querySelector('.error')
      const face=box.querySelector('#face')
      let avatar
      function preview(src){
        face.textContent=user.username[0]
        if(src){const img=new Image();img.src=src;img.alt='头像';face.replaceChildren(img)}
      }
      preview(user.avatar)
      form.elements.username.value=user.username
      const mail=box.querySelector('#mailAddress')
      if(user.email)mail.textContent=user.email
      else{
        mail.innerHTML='<button type="button">绑定邮箱</button>'
        mail.firstChild.onclick=()=>account('bind',options)
      }
      box.querySelector('#security').onclick=()=>account('password',options)
      box.querySelector('#faceFile').onchange=async e=>{
        if(!e.target.files.length)return
        const submit=form.querySelector('.primary')
        submit.disabled=true
        msg.textContent=''
        try{avatar=await compress(e.target.files[0],true);preview(avatar)}
        catch(error){msg.classList.remove('ok');msg.textContent=error.message}
        finally{submit.disabled=false;e.target.value=''}
      }
      box.querySelector('#clearFace').onclick=()=>{avatar=null;preview(null)}
      formAction(form,async({username})=>{
        const result=await request('profile',{userId:user.id,username,avatar})
        Object.assign(user,result)
        form.elements.username.value=user.username
        avatar=undefined
        preview(user.avatar);paint()
        msg.classList.add('ok')
        msg.textContent='个人资料已保存'
      })
      const importBtn=box.querySelector('#import')
      if(importBtn)importBtn.onclick=()=>{
        for(const p of extra)p.id??=crypto.randomUUID()
        localStorage.setItem('travel-v1',JSON.stringify(local))
        trips.push(...extra)
        imported()
      }
      box.querySelector('#logout').onclick=async()=>{
        try{
          await settled()
          await request('logout',{})
          location.reload()
        }catch(e){msg.classList.remove('ok');msg.textContent=e.message}
      }
      return
    }
    const register=mode==='register'
    popup(register?'注册账号':'登录 TravelLine',
      '<form id="auth"><label>'+(register?'用户名':'用户名或邮箱')+'<input name="username" autocomplete="username" required minlength="2" maxlength="'+(register?32:254)+'" placeholder="'+(register?'2–32 位中英文、数字、_ 或 -':'输入用户名或已绑定的邮箱')+'"></label>'+
      (register?mailFields:'')+
      '<label>密码<input type="password" name="password" required minlength="8" maxlength="128" autocomplete="'+(register?'new-password':'current-password')+'" placeholder="至少 8 位"></label>'+
      (register?'<label>确认密码<input type="password" name="confirm" required autocomplete="new-password" placeholder="再次输入密码"></label>':'')+
      message+'<button class="primary">'+(register?'注册并登录':'登录')+'</button>'+
      '<button type="button" data-action="'+(register?'login':'register')+'">'+(register?'已有账号，去登录':'还没有账号？立即注册')+'</button>'+
      '<small>登录状态保留 7 天，到期后需要重新登录。</small></form>')
    const form=document.querySelector('#auth')
    form.elements.username.focus()
    if(register)wireCode(form)
    formAction(form,async({username,password,confirm,email,code})=>{
      if(register&&confirm!==password)throw Error('两次输入的密码不一致')
      await request(register?'register':'login',{username,password,email,code})
      location.reload()
    })
  }
  function loginPage(mode='login'){
    locked=true
    document.querySelector('#modal')?.close()
    document.body.classList.add('auth-locked')
    gate.hidden=false
    account(mode,{
      trips:[],imported:()=>{},
      popup(title,body){
        gate.innerHTML='<div class="loginCard"><p class="loginBrand">TravelLine · 随心出发</p><h1>'+title+'</h1><p class="loginLead">收藏想去的地方，让每段旅程都有迹可循</p>'+body+'</div>'
      }
    })
  }
  document.addEventListener('click',e=>{
    if(!locked)return
    const action=e.target.closest('[data-action]')?.dataset.action
    if(['login','register'].includes(action))loginPage(action)
  })
  window.addEventListener('session-expired',()=>{if(!locked)loginPage()})
  let checking
  async function checkSession(){
    if(locked||checking||document.visibilityState==='hidden')return
    checking=request('session').then(data=>{
      if(data.user?.id!==user.id)loginPage()
    }).catch(()=>{}).finally(()=>{checking=null})
    await checking
  }
  if(!user){
    loginPage()
    // Do not start the feature page until the next load has a verified session.
    await new Promise(()=>{})
  }
  gate.hidden=true
  gate.replaceChildren()
  document.body.classList.remove('auth-locked')
  document.addEventListener('visibilitychange',checkSession)
  window.addEventListener('pageshow',checkSession)
  setInterval(checkSession,60000)
  return {user,initial:state.trips,save,account,settled}
}
