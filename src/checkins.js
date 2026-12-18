import {request} from './session.js'
import {compress} from './images.js'
import {poster} from './poster.js'
import {clock} from './planner.js'

async function guest(tripId,date,operation,photo){
  const db=await new Promise((resolve,reject)=>{
    const open=indexedDB.open('travelline-guest-album',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('days')
    open.onsuccess=()=>resolve(open.result)
    open.onerror=()=>reject(Error('浏览器未允许本地相册存储'))
  })
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('days',operation==='list'?'readonly':'readwrite')
      const store=tx.objectStore('days'),key=[tripId,date]
      const read=store.get(key)
      let items=[]
      read.onsuccess=()=>{
        items=read.result||[]
        if(operation==='add'){
          if(items.filter(p=>p.spot===photo.spot).length>=3){tx.abort();return}
          items.push(photo)
        }
        if(operation==='remove')items=items.filter(p=>p.id!==photo.id)
        if(operation!=='list')store.put(items,key)
      }
      tx.oncomplete=()=>resolve(items)
      tx.onabort=()=>reject(Error('无法保存照片，请检查浏览器存储空间或刷新后重试'))
    })
  }finally{db.close()}
}

export async function openAlbum(trip,index,account,popup){
  const day=trip.result.days[index]
  const spots=day.stops.map(p=>String(p.loc))
  const userId=account.user?.id,tripId=trip.id,date=day.date
  popup('旅行打卡','<div id="album"><p>正在读取当天照片…</p></div>')
  const modal=document.querySelector('#modal')
  const root=modal.querySelector('#album')
  const query=async(operation,data={})=>request('checkins',{operation,userId,tripId,date,...data})
  let photos=[],local=[],busy=false,preview
  function clearPreview(){
    if(preview)URL.revokeObjectURL(preview)
    preview=null
  }
  modal.addEventListener('close',clearPreview,{once:true})
  function message(text){
    const status=root.querySelector('[role=status]')
    if(status)status.textContent=text
  }
  function lock(value){
    busy=value
    root.querySelectorAll('button,input').forEach(el=>el.disabled=value)
  }
  function editor(){
    clearPreview()
    root.innerHTML='<div class="diaryTop"><b></b><small></small></div><div class="places"></div>'+
      '<p role="status" aria-live="polite"></p><button class="primary" id="compose">生成打卡图</button>'
    root.querySelector('b').textContent='第 '+(index+1)+' 天　'+date
    root.querySelector('small').textContent='每处最多 3 张，显示在横版路线图的景点编号上方 · '+(userId?'照片保存到当前账号':'游客照片仅保存在此浏览器')
    const candidates=local.filter(p=>!photos.some(item=>item.spot===p.spot))
    if(candidates.length){
      const button=document.createElement('button')
      button.className='soft'
      button.id='importPhotos'
      button.textContent='导入本机的 '+candidates.length+' 张游客打卡照片'
      root.querySelector('.diaryTop').after(button)
      button.onclick=async()=>{
        if(busy||!confirm('把这些景点的游客照片上传到当前账号？本机副本将保留。'))return
        lock(true)
        let error=''
        try{
          for(const [i,p] of candidates.entries()){
            message('正在导入 '+(i+1)+' / '+candidates.length)
            photos.push(await query('add',{spot:p.spot,image:p.src}))
          }
        }catch(e){error=e.message}
        finally{editor();lock(false);message(error||'本机照片已导入')}
      }
    }
    day.stops.forEach((stop,i)=>{
      const spot=spots[i],items=photos.filter(p=>p.spot===spot)
      const block=document.createElement('div')
      block.className='stamp'
      block.innerHTML='<div class="stampHead"><span class="num">'+(i+1)+'</span><div><strong></strong><small></small></div><em></em></div><div class="shots"></div>'
      block.querySelector('strong').textContent=stop.name
      block.querySelector('small').textContent=trip.result.version?clock(stop.start)+' – '+clock(stop.end):''
      block.querySelector('em').textContent=items.length?'已打卡 · '+items.length+'/3':'待打卡'
      const shots=block.querySelector('.shots')
      for(const photo of items){
        const frame=document.createElement('div')
        const img=new Image()
        img.src=photo.src;img.alt=stop.name
        const remove=document.createElement('button')
        remove.textContent='×'
        remove.setAttribute('aria-label','移除'+stop.name+'照片')
        remove.onclick=async()=>{
          if(busy||!confirm('移除这张打卡照片？'))return
          lock(true)
          try{
            if(userId)await query('remove',{spot,id:photo.id})
            else await guest(tripId,date,'remove',photo)
            photos=photos.filter(x=>x!==photo)
            editor()
          }catch(e){message(e.message)}finally{lock(false)}
        }
        frame.append(img,remove);shots.append(frame)
      }
      if(items.length<3){
        const label=document.createElement('label')
        label.innerHTML='<span>＋</span>添加照片<input type="file" accept="image/*" multiple>'
        const input=label.querySelector('input')
        input.setAttribute('aria-label','上传'+stop.name+'照片')
        input.onchange=async()=>{
          if(busy||!input.files.length)return
          const files=Array.from(input.files)
          input.value=''
          if(files.length+items.length>3){message('此景点还可添加 '+(3-items.length)+' 张照片');return}
          lock(true)
          let error=''
          try{
            for(const [n,file] of files.entries()){
              message('正在保存照片 '+(n+1)+' / '+files.length)
              const image=await compress(file)
              if(userId)photos.push(await query('add',{spot,image}))
              else{
                const photo={id:crypto.randomUUID(),spot,src:image}
                await guest(tripId,date,'add',photo)
                photos.push(photo)
              }
            }
          }catch(e){error=e.message}
          finally{editor();lock(false);message(error)}
        }
        shots.append(label)
      }
      root.querySelector('.places').append(block)
    })
    root.querySelector('#compose').onclick=async()=>{
      if(!photos.length){message('至少添加一张打卡照片');return}
      lock(true)
      message('正在排版旅行手记…')
      try{
        const blob=await poster(trip,index,photos)
        if(!root.isConnected||!modal.open)return
        preview=URL.createObjectURL(blob)
        root.innerHTML='<div class="posterView"><img alt="当日旅行打卡图"></div><div class="albumActions"><button class="soft">继续编辑</button><a class="primary">下载打卡图</a></div>'
        root.querySelector('img').src=preview
        root.querySelector('button').onclick=editor
        const a=root.querySelector('a')
        a.href=preview;a.download=trip.name+'-'+date+'-旅行打卡.png'
        modal.scrollTop=0
      }catch(e){message(e.message)}
      finally{lock(false)}
    }
  }
  try{
    await account.settled()
    const list=userId?(await query('list')).photos:await guest(tripId,date,'list')
    photos=list.filter(x=>spots.includes(x.spot))
    if(userId)local=(await guest(tripId,date,'list').catch(()=>[])).filter(x=>spots.includes(x.spot))
    editor()
  }catch(e){root.textContent=e.message}
}
