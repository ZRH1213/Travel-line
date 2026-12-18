import {defaults,dates,iso,validate,suggest,plan,clock,planVersion,visibleNotices,travelMode} from './src/planner.js'
import {download} from './export.js'
import {session} from './src/session.js'
import {openAlbum} from './src/checkins.js'
const $=s=>document.querySelector(s), panel=$('#panel'),foot=$('#foot'),modal=$('#modal'),results=$('#results')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const btn=(action,text,cls='')=>'<button class="'+cls+'" data-action="'+action+'">'+text+'</button>'
const row=(...items)=>'<div class="row">'+items.join('')+'</div>'
function fresh(name='新的旅行'){
  const d=new Date(),start=iso(d)
  d.setDate(d.getDate()+1)
  return {id:crypto.randomUUID(),name,start,end:iso(d),base:{...defaults},custom:false,hours:{},spots:[],home:null,transport:'driving'}
}
const account=await session().catch(e=>{
  panel.innerHTML='<p>账号服务暂不可用，请检查本地服务后刷新页面。</p><button onclick="location.reload()">重新连接</button>'
  throw e
})
const trips=account.initial.length?account.initial:[fresh()]
let t=trips[0],day=0,map,markers=[],hits=[],busy=false,editing=!t.result,draft,month,focusDate
let searchMode=t.home?'spot':'home'
const save=()=>account.save(trips)
const destination=()=>t.destination||{name:'杭州',center:[120.15,30.25],id:'330100'}
const photo=p=>'<div class="thumb" data-loc="'+esc(p.loc)+'">'+(p.photo?'<img alt="" src="'+esc(p.photo)+'" onerror="this.remove()">':'')+'</div>'
const advice=p=>p.guide?(p.guide.provider==='百度地图'?'百度推荐 ':'推荐 ')+p.guide.label:'预估 '+p.recommended+' 分钟'
const checking=new WeakMap()
const checked=new WeakSet()
function refreshTimes(trip){
  let chain=Promise.resolve()
  for(const p of trip.spots){
    if(checking.has(p)){chain=Promise.all([chain,checking.get(p)]);continue}
    if(checked.has(p)||p.guide?.provider==='百度地图')continue
    const task=chain.then(async()=>{
      if(!trip.spots.includes(p))return
      const data=await api('duration',{name:p.name,loc:p.loc}).catch(()=>({reason:'百度地图暂不可用'}))
      if(!trip.spots.includes(p))return
      if(data.guide){
        const preserve=trip.result||p.source==='自定义'
        p.guide=data.guide
        p.recommended=data.guide.minutes
        if(!preserve){
          p.duration=p.recommended
          p.source='百度地图'
        }
        delete p.lookupNote
      }else p.lookupNote=data.reason
      checked.add(p)
      if(t===trip && !busy && editing)render()
      else save()
    }).finally(()=>checking.delete(p))
    checking.set(p,task)
    chain=task
  }
  return chain
}
for(const trip of trips){
  trip.id??=crypto.randomUUID()
  trip.spots=trip.spots.map(p=>{
    const updated=suggest(p)
    if(trip.result||p.source==='自定义')Object.assign(updated,{duration:p.duration,source:p.source})
    return updated
  })
}
const range=()=>dates(t.start,t.end)
const fmt=s=>s.slice(5).replace('-',' 月 ')+' 日'
const field=(id,a,b='')=>btn(id,a+'<em>'+b+'</em>','field')
function popup(title,body){
  modal.innerHTML=row('<h2>'+title+'</h2>',btn('close','✕'))+body
  if(!modal.open)modal.showModal()
}
const transportLabels={driving:'驾车',transit:'公共交通'}
function transportPicker(){
  const selected=travelMode(t)
  const controls=Object.entries(transportLabels).map(([mode,label])=>
    '<button data-action="transport:'+mode+'" aria-pressed="'+(mode===selected)+'">'+label+'</button>').join('')
  return '<div class="row transport"><h3 id="transportTitle">通勤方式</h3>'+
    '<div role="group" aria-labelledby="transportTitle">'+controls+'</div></div>'
}
function timeline(d){
  return d.events.map(e=>{
    const stop=d.stops[e.number-1]
    let detail=''
    if(e.travel){
      const driving=e.mode==='驾车'
      const lines=e.lines||[]
      const summary=driving?(e.distanceMeters?(e.distanceMeters/1000).toFixed(2)+' 公里':'驾车详情'):lines.map(x=>x.split('(')[0]).join(' → ')
      detail='<details><summary>高德推荐 · '+esc(summary||'方案详情')+'</summary>'+
        esc(e.from+' → '+e.to)+(lines.length?'<br>'+esc(lines.join(' → ')):'')+
        (driving?'<br>按查询时的驾车方案计算，实际耗时随路况变化。':'')+
        '<br>高德总耗时 '+e.seconds+' 秒，向上取整到分钟</details>'
    }else if(stop?.adjustedFrom&&e.start===stop.start){
      detail='<small>游玩时长由 '+stop.adjustedFrom+' 调整为 '+stop.duration+' 分钟（不含休息）</small>'
    }else if(e.at)detail='<small>'+esc(e.at)+'附近</small>'
    return '<div class="event '+(e.travel?'muted':'')+'"><time>'+clock(e.start)+(e.end?' – '+clock(e.end):'')+'</time>'+
      (e.number?'<span class="num">'+e.number+'</span>':'')+'<div>'+esc(e.name)+detail+'</div></div>'
  }).join('')||'<p>当天未安排景点</p>'
}
function render(){
  $('#city').textContent=destination().name+' ﹀'
  save()
  const d=!editing && t.result?.days[day]
  let html=row('<h1>'+esc(t.name)+'</h1>',btn(d?'edit':'rename',d?'修改行程':'编辑'))
  if(!d){
    html='<div class="hero">'+html+field('date',fmt(t.start)+' → '+fmt(t.end),range().length+' 天')+'</div>'
      +field('time',t.custom?'按日设置作息':t.base.start+' 出发　—　'+t.base.end+' 返回','时间设置')
      +transportPicker()
      +row('<h3>住宿地点</h3>',btn('findHome',t.home?'更换':'设置'))
      +field('findHome','<span class="hotel">宿</span>'+esc(t.home?.name||'搜索或在地图上选择住宿'))
      +row('<h3>想去的景点　'+t.spots.length+'</h3>',btn('find','＋ 添加景点'))
      +t.spots.map((p,i)=>'<div class="item">'+photo(p)+'<b>'+(i+1)+'　'+esc(p.name)+'<small>'+esc(advice(p))+'</small></b>'+btn('duration:'+i,p.duration+' 分钟')+btn('remove:'+i,'✕')+'</div>').join('')
    foot.innerHTML=btn('plan','✦　智能规划路线','primary')
  }else{
    const legacy=t.result.version!==planVersion
    if(!legacy)html+=transportPicker()
    html+='<div class="tabs">'+t.result.days.map((x,i)=>btn('day:'+i,'第 '+(i+1)+' 天 · '+x.date.slice(5),i===day?'active':'soft')).join('')+'</div>'
    if(legacy){
      html+='<p class="warning">旧版路线需重新规划。默认采用驾车，可在「修改行程」中选择公共交通。重新规划后景点日期可能变化。</p>'+
        d.stops.map((p,i)=>'<div class="event"><span class="num">'+(i+1)+'</span>'+esc(p.name)+'</div>').join('')
    }else{
      if(t.result.unplaced.length)html+='<p class="warning">在当前时间和休息安排下未排入行程的景点为 '+esc(t.result.unplaced.map(x=>x.name).join('、'))+'</p>'
      html+=visibleNotices(d).map(s=>'<p class="warning">'+esc(s)+'</p>').join('')+timeline(d)
    }
    foot.innerHTML=(d.stops.length?btn('checkin','旅行打卡','soft'):'')+(legacy?btn('plan','重新规划','primary'):btn('download','下载当天路线图','primary'))
  }
  panel.innerHTML=html
  panel.querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'})
  draw()
}
function change(){
  cancel()
  delete t.result
  editing=true
  modal.close()
  results.hidden=true
  render()
}
async function api(path,args={}){
  const r=await fetch('/api/'+path+'?'+new URLSearchParams(args))
  if(!r.ok)throw Error('高德请求失败，请稍后重试')
  return r.json()
}
function showHits(list){
  hits=list.map(suggest)
  results.hidden=false
  results.innerHTML=row('<b>'+(list.length?(searchMode==='home'?'选择住宿':'选择景点'):'未找到，请更换关键词')+'</b>',btn('hide','✕'))+hits.map((p,i)=>'<div class="hit">'+photo(p)+'<div><b>'+esc(p.name)+'</b><small>'+esc(p.address||'')+'</small>'+row(searchMode==='home'?btn('home:'+i,'设为住宿','soft'):btn('add:'+i,'设为景点','soft'))+'</div></div>').join('')
  results.scrollTop=0
}
let request=0,timer,cityList=[]
const keyword=$('#keyword')
function cancel(){
  request++
  clearTimeout(timer)
  results.hidden=true
}
function selectMode(mode,focus=false){
  cancel()
  searchMode=mode
  keyword.value=''
  keyword.placeholder=mode==='home'?'输入住宿名称':'输入景点名称'
  keyword.setAttribute('aria-label',mode==='home'?'搜索住宿':'搜索景点')
  $('#hint').textContent=mode==='home'?'搜索或点击地图，选择住宿地点':'搜索或点击地图，添加想去的景点'
  if(focus)keyword.focus()
}
async function search(){
  cancel()
  const token=request,q=keyword.value.trim()
  if(busy||!q)return
  results.hidden=false
  results.innerHTML='搜索中…'
  try{
    const data=await api('search',{q,city:destination().id})
    if(token===request)showHits(data)
  }catch(err){if(token===request)results.innerHTML=err.message+btn('hide','关闭')}
}
$('#search').onsubmit=e=>{e.preventDefault();search()}
keyword.oninput=e=>{cancel();if(!e.isComposing)timer=setTimeout(search,330)}
keyword.onkeydown=e=>{if(e.key==='Escape')cancel()}
const hot='北京 上海 杭州 成都 广州 重庆 西安 苏州 南京 深圳 厦门 武汉'.split(' ')
const compare=new Intl.Collator('zh-CN-u-co-pinyin').compare
const initials='ABCDEFGHJKLMNOPQRSTWXYZ'
function initial(name){
  if(name.startsWith('重庆'))return 'C'
  const i=Array.from('阿八擦搭蛾发噶哈击喀拉妈拿哦啪期然撒塌挖西压匝').findLastIndex(x=>compare(name,x)>=0)
  return initials[Math.max(0,i)]
}
async function cities(){
  cancel()
  popup('选择目的地','<input id="cityQuery" placeholder="输入城市名或首字母，如 BJ"><p class="muted">切换目的地会保留原行程，沿用日期和作息。</p><div id="choices">加载城市中…</div>')
  const input=$('#cityQuery'),out=$('#choices')
  input.focus()
  try{
    if(!cityList.length)cityList=(await api('cities')).sort((a,b)=>compare(a.name,b.name))
    const button=c=>btn('choose:'+c.id,esc(c.name),destination().id===c.id?'active':'soft')
    input.oninput=()=>{
      const q=input.value.trim().toUpperCase()
      let html=q?'':'<h3>热门城市</h3><div class="cities">'+hot.map(n=>cityList.find(c=>c.name===n)).filter(Boolean).map(button).join('')+'</div>'
      const groups={}
      for(const c of cityList){
        const short=initial(c.name)+Array.from(c.name.slice(1),initial).join('')
        if(q&&!c.name.includes(q)&&!short.startsWith(q))continue
        ;(groups[initial(c.name)]??=[]).push(c)
      }
      out.innerHTML=html+'<div class="letters">'+Object.keys(groups).map(k=>btn('letter:'+k,k)).join('')+'</div><div id="directory">'+(Object.entries(groups).map(([k,list])=>'<strong id="letter'+k+'">'+k+'</strong><div class="cities">'+list.map(button).join('')+'</div>').join('')||'暂无匹配城市')+'</div>'
    }
    input.oninput()
  }catch{out.textContent='城市加载失败，请重新打开重试'}
}
function draw(){
  if(!map)return
  map.remove(markers)
  markers=[]
  const list=editing?t.spots:t.result.days[day].stops
  const points=[t.home,...list]
  points.forEach((p,i)=>{
    if(!p)return
    const marker=new AMap.Marker({position:p.loc,offset:new AMap.Pixel(-18,-18),content:'<div class="pin '+(i?'':'home')+'">'+(i||'宿')+'</div><div class="tag">'+esc(p.name)+'</div>'})
    marker.on('click',()=>{cancel();showHits([p])})
    markers.push(marker)
  })
  if(!editing && list.length)markers.push(new AMap.Polyline({path:[...points,t.home].map(p=>p.loc),strokeColor:'#3163f5',strokeWeight:5,showDir:true,isOutline:true,outlineColor:'#fff'}))
  if(markers.length){map.add(markers);map.setFitView(markers,true,[100,70,85,70],16)}
  else map.setZoomAndCenter(12,destination().center,true)
}
async function init(){
  const {js}=await api('config')
  window._AMapSecurityConfig={serviceHost:location.origin+'/_AMapService'}
  const s=document.createElement('script')
  s.src='https://webapi.amap.com/maps?v=2.0&key='+encodeURIComponent(js)
  await new Promise((ok,fail)=>{s.onload=ok;s.onerror=fail;document.head.append(s)})
  map=new AMap.Map('map',{center:[120.14,30.25],zoom:13,features:['bg','road','building','point'],showIndoorMap:false})
  map.on('click',async e=>{
    if(busy)return
    cancel()
    const token=request,loc=[e.lnglat.getLng(),e.lnglat.getLat()]
    const p=await api('point',{loc}).catch(()=>({name:'地图选点 '+loc.map(x=>x.toFixed(4)).join(',')}))
    if(token===request)showHits([{...p,loc}])
  })
  let resizeTimer
  new ResizeObserver(()=>{
    clearTimeout(resizeTimer)
    resizeTimer=setTimeout(()=>{map.resize?.();draw()},250)
  }).observe($('#map'))
  draw()
}
function calendar(){
  const [y,m]=[month.getFullYear(),month.getMonth()]
  let grid='一二三四五六日'.split('').map(x=>'<small>'+x+'</small>').join('')+'<span></span>'.repeat((month.getDay()+6)%7)
  for(let i=1;i<=new Date(y,m+1,0).getDate();i++){
    const date=iso(new Date(y,m,i))
    grid+=btn('pick:'+date,i,date===draft.start||date===draft.end?'active':date>draft.start && date<draft.end?'sel':'')
  }
  popup('选择出行日期',row(btn('prev','〈'),y+' 年 '+(m+1)+' 月',btn('next','〉'))+'<div class="grid">'+grid+'</div><p>'+draft.start+' 至 '+(draft.end||'请选择结束日')+'</p>'+btn('dates','确认日期','primary'))
}
function hours(){
  const h=draft.custom?draft.hours[focusDate]??={...draft.base}:draft.base
  popup('时间设置','<div class="tabs">'+btn('uniform','统一设置',!draft.custom?'active':'soft')+btn('custom','分日设置',draft.custom?'active':'soft')+'</div>'+(draft.custom?'<select id="dateSelect">'+range().map(x=>'<option '+(x===focusDate?'selected':'')+'>'+x+'</option>').join('')+'</select>':'')+
    [['出发 / 返回','start','end'],['午休','lunch','lunchEnd'],['晚休','dinner','dinnerEnd']].map(([label,a,b])=>row(label,[a,b].map(k=>'<input aria-label="'+k+'" data-time="'+k+'" type="time" value="'+h[k]+'">').join(''))).join('')+'<p class="muted">返回指到达住宿。午休和晚休就地休息。为按时返回，系统可延长自动推荐的游玩时长，手动设置的时长保持不变。</p>'+btn('hours','保存时间','primary'))
  modal.onchange=e=>{
    if(e.target.id==='dateSelect'){focusDate=e.target.value;hours()}
    if(e.target.dataset.time)h[e.target.dataset.time]=e.target.value
  }
}

// 驾车接口不接收未来出发时刻。在单次规划中复用同方向的结果，公交仍按日期和时间查询。
function routeQuery(mode='driving'){
  const driving=mode==='driving',label=driving?'驾车':'公交'
  const cache=new Map()
  return async(a,b,date,time)=>{
    const args={a:a.loc,b:b.loc,fromId:a.poiId||'',toId:b.poiId||''}
    if(!driving)Object.assign(args,{c:a.city,d:b.city,date,time})
    const url='/api/'+mode+'?'+new URLSearchParams(args)
    if(cache.has(url))return cache.get(url)
    for(const delay of [450,1250]){
      await new Promise(resolve=>setTimeout(resolve,delay))
      const response=await fetch(url).catch(()=>null)
      if(delay===450&&(!response||response.status>=500))continue
      const data=await response?.json().catch(()=>null)
      if(!response?.ok||data?.provider!=='高德地图'||data.mode!==label||(!driving&&!Array.isArray(data.lines))||!Number.isSafeInteger(data.seconds)||data.seconds<=0||data.duration!==Math.ceil(data.seconds/60))
        throw Error(data?.error||'未取得高德'+label+'耗时，请检查网络和服务版本')
      cache.set(url,data)
      return data
    }
  }
}

async function generate(mode=travelMode(t)){
  cancel()
  if(!t.home||!t.spots.length)return alert('请先选好住宿和景点')
  busy=true
  results.hidden=true
  panel.querySelectorAll('.transport button').forEach(button=>button.disabled=true)
  try{
    foot.textContent='正在核对景点游玩时长…'
    await refreshTimes(t)
    const result=await plan(t,routeQuery(mode),(n,count)=>foot.textContent='正在规划第 '+n+' 天的'+transportLabels[mode]+'路线，已安排 '+count+' 个景点…')
    // Commit the mode and its matching schedule together, only after all legs succeed.
    Object.assign(t,{transport:mode,result})
    if(editing)day=0
    editing=false
    panel.scrollTop=0
  }catch(e){
    popup('未生成新路线','<p>'+esc(e.message)+'</p><p class="muted">未使用估算通勤时间。请检查后重新规划。</p>'+btn('close','知道了','primary'))
  }finally{busy=false;render()}
}
function switchTrip(i){
  cancel()
  keyword.value=''
  t=trips.splice(i,1)[0]
  trips.unshift(t)
  selectMode(t.home?'spot':'home')
  day=0
  editing=!t.result
  modal.close()
  results.hidden=true
  render()
  refreshTimes(t)
}
document.addEventListener('click',async e=>{
  if(document.body.classList.contains('auth-locked'))return
  const action=e.target.closest('[data-action]')?.dataset.action
  if(!action||busy)return
  const [id,v]=action.split(':')
  switch(id){
    case 'transport':
      if(!Object.hasOwn(transportLabels,v)||travelMode(t)===v)break
      if(editing){
        t.transport=v
        change()
      }else await generate(v)
      panel.querySelector('.transport [aria-pressed="true"]')?.focus({preventScroll:true})
      break
    case 'login':case 'register':
      account.account(id,{popup,trips,imported:()=>switchTrip(trips.length-1)})
      break
    case 'close':modal.close();break
    case 'cities':cities();break
    case 'letter':$('#directory').scrollTop+=$('#letter'+v).getBoundingClientRect().top-$('#directory').getBoundingClientRect().top;break
    case 'choose':{
      const c=cityList.find(x=>x.id===v)
      if(c.name===destination().name){modal.close();draw();break}
      const next={...t,destination:c,home:null,spots:[],result:null}
      if(t.home||t.spots.length){
        next.id=crypto.randomUUID()
        next.transport='driving'
        next.name=c.name+'之旅'
        trips.push(next)
        switchTrip(trips.length-1)
      }else{Object.assign(t,next);switchTrip(0)}
      break
    }
    case 'hide':cancel();break
    case 'fit':draw();break
    case 'in':map?.zoomIn();break
    case 'out':map?.zoomOut();break
    case 'findHome':case 'find':
      selectMode(id==='findHome'?'home':'spot',true)
      break
    case 'home':case 'add':{
      if((id==='home')!==(searchMode==='home'))break
      const p=hits[v]
      if(!p)break
      if([...(id==='add'?[t.home]:[]),...t.spots].some(x=>x && String(x.loc)===String(p.loc)))return alert('此地点已经添加')
      if(id==='home')t.home=p
      else t.spots.push(suggest(p))
      change()
      if(id==='home')selectMode('spot',true)
      if(id==='add')refreshTimes(t)
      break
    }
    case 'remove':t.spots.splice(v,1);change();break
    case 'duration':{
      const p=t.spots[v]
      if(checking.has(p)){
        popup('游玩时长','<p id="waitingDuration">正在查询百度地图…</p>')
        await checking.get(p)
        if(!modal.open||!$('#waitingDuration')||t.spots[v]!==p)break
      }
      const detail=p.guide?.provider==='百度地图'
        ?'<small>百度地图 · '+esc(p.guide.place)+(p.guide.dayUnit?' · 1 天按 8 小时游览换算':'')+'，区间取中间值。</small>'
        :'<small>'+esc(p.lookupNote||'未获取到百度建议')+'，'+(p.guide?.url?.startsWith('https://www.trip.com/')?'<a href="'+esc(p.guide.url)+'" target="_blank" rel="noopener">参考 Trip.com 区间</a>':'按景点名称和类型估算')+'</small>'
      popup('游玩时长','<div class="durationInfo"><p>'+esc(p.name)+' · '+esc(advice(p))+'</p>'+detail+
        btn('resetTime:'+v,'采用 '+p.recommended+' 分钟','soft')+
        '<label for="duration">计划游玩时长（分钟）</label><input id="duration" type="number" min="1" max="1440" value="'+p.duration+'"></div>'+btn('setDuration:'+v,'保存','primary'))
      break
    }
    case 'resetTime':$('#duration').value=t.spots[v].recommended;break
    case 'setDuration':{
      const n=Number($('#duration').value)
      if(!Number.isInteger(n)||n<1||n>1440)return alert('请输入 1 到 1440 的整数')
      Object.assign(t.spots[v],{duration:n,source:'自定义'})
      change();break
    }
    case 'rename':case 'new':
      popup(id==='new'?'新建行程':'编辑名称','<input id="title" placeholder="行程名称" maxlength="40" value="'+(id==='new'?'':esc(t.name))+'">'+btn('title:'+id,'保存','primary'))
      $('#title').focus();break
    case 'title':{
      const name=$('#title').value.trim()
      if(!name)return alert('请输入行程名称')
      if(v==='new'){trips.push(fresh(name));switchTrip(trips.length-1)}
      else{t.name=name;modal.close();render()}
      break
    }
    case 'list':popup('我的行程',trips.map((p,i)=>field('open:'+i,esc(p.name),p.start)).join('')+'<small>'+(account.user?'行程自动保存到当前账号':'游客行程仅保存在本浏览器')+'</small>');break
    case 'open':switchTrip(+v);break
    case 'edit':editing=true;render();break
    case 'date':draft={start:t.start,end:t.end};month=new Date(t.start.slice(0,7)+'-01T12:00');calendar();break
    case 'prev':case 'next':month.setMonth(month.getMonth()+(id==='next'?1:-1));calendar();break
    case 'pick':
      if(draft.end||v<draft.start)draft={start:v,end:''}
      else draft.end=v
      calendar();break
    case 'dates':
      if(!draft.end)return alert('请再选一次结束日期，单日游可点同一天')
      Object.assign(t,draft);change();break
    case 'time':draft=structuredClone(t);focusDate=t.start;hours();break
    case 'uniform':case 'custom':draft.custom=id==='custom';hours();break
    case 'hours':
      for(const d of range()){
        const msg=validate(draft.custom && draft.hours[d]||draft.base)
        if(msg)return alert(d+' '+msg)
      }
      Object.assign(t,{base:draft.base,hours:draft.hours,custom:draft.custom})
      change();break
    case 'plan':await generate();break
    case 'day':day=+v;render();break
    case 'download':download(t,day);break
    case 'checkin':await openAlbum(t,day,account,popup);break
  }
})
selectMode(searchMode)
render()
refreshTimes(t)
async function fillPhotos(trip){
  for(const p of trip.spots){
    if(trip!==t||busy)return
    if(p.photo || !p.city)continue
    try{
      const data=await api('search',{q:p.name,city:p.city})
      const match=data.find(x=>x.name.includes(p.name)&&x.photo)
      if(match){
        p.photo=match.photo
        save()
        for(const el of panel.querySelectorAll('.thumb')){
          if(el.dataset.loc===String(p.loc))el.outerHTML=photo(p)
        }
      }
    }catch{}
    await new Promise(resolve=>setTimeout(resolve,420))
  }
}
fillPhotos(t)
init().catch(()=>$('#hint').textContent='地图加载失败，可继续搜索地点并规划')
