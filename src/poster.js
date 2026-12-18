const ink='#143e39',sage='#52796f',leaf='#008575',sky='#e1f5ee',paper='#f9fbf6'
const width=1920,height=1080
const chart={x:64,y:182,w:1792,h:818}

// Project to a north-up schematic, then reserve the full space above each pin.
// A smaller grid is used for dense groups rather than omitting a photo or label.
export function layout(places){
  const xs=places.map(p=>p.loc[0]),ys=places.map(p=>-p.loc[1])
  const ratio=(v,vs)=>{
    const min=Math.min(...vs),range=Math.max(...vs)-min
    return range?(v-min)/range:0.5
  }
  const w=chart.w-80,h=chart.h-54
  const cols=Math.ceil(Math.sqrt(places.length*w*370/(h*456)))
  const rows=Math.ceil(places.length/cols)
  const minScale=Math.min(1,w/cols/456,h/rows/370)
  for(let scale=1.02;;scale=Math.max(minScale,scale-0.06)){
    const grid=scale<=minScale
    const cw=456*scale,ch=370*scale
    const left=chart.x+40+cw/2,top=chart.y+27+ch/2
    const coords=places.map((_,i)=>({
      i,
      x:left+ratio(xs[i],xs)*(w-cw),
      y:top+ratio(ys[i],ys)*(h-ch)
    }))
    // Give outer points first choice, then nudge crowded interior points.
    const radius=p=>(p.x-width/2)**2+(p.y-chart.y-chart.h/2)**2
    coords.sort((a,b)=>radius(b)-radius(a))
    const pins=[]
    const candidates=[]
    const nx=grid?cols:36,ny=grid?rows:20
    for(let row=0;row<ny;row++)for(let col=0;col<nx;col++){
      candidates.push({x:left+(nx===1 ? 0.5 : col/(nx-1))*(w-cw),y:top+(ny===1 ? 0.5 : row/(ny-1))*(h-ch)})
    }
    for(const pt of coords){
      const options=grid?candidates:[pt,...candidates]
      let best,score=Infinity
      for(const pos of options){
        const d=(pt.x-pos.x)**2+(pt.y-pos.y)**2
        if(d>=score||pins.some(p=>Math.abs(pos.x-p.x)<cw-.01&&Math.abs(pos.y-p.y)<ch-.01))continue
        best=pos;score=d
      }
      if(!best)break
      pins.push({...best,i:pt.i})
    }
    if(pins.length===places.length)return pins.sort((a,b)=>a.i-b.i).map(p=>({...p,y:p.y+83*scale,scale}))
  }
}

// Route the connecting strokes around the photo and caption rectangles.
// Touching the padded edges is fine, crossing their interiors is not.
function crosses(a,b,r){
  let lo=0,hi=1
  for(const axis of ['x','y']){
    const offset=a[axis]-r[axis],d=b[axis]-a[axis]
    const half=(axis==='x'?r.w:r.h)/2-.01
    if(!d){
      if(Math.abs(offset)>=half)return false
      continue
    }
    const mid=-offset/d,span=half/Math.abs(d)
    lo=Math.max(lo,mid-span)
    hi=Math.min(hi,mid+span)
    if(hi<=lo)return false
  }
  return true
}

export function connector(pins,start,end){
  const walls=[]
  for(const p of pins){
    const s=p.scale
    const rect=(y,w,h)=>walls.push({x:p.x,y:p.y+y*s,w:w*s,h:h*s})
    if(p===start||p===end){
      if(p.pics.length)rect(-137,448,264)
      if(p.i)rect(70,p.label+20,70)
    }else if(p.pics.length)rect(-82,448,376)
    else if(p.i)rect(29,Math.max(104,p.label+20),154)
    else rect(0,104,104)
  }
  const clear=(a,b)=>walls.every(r=>!crosses(a,b,r))
  if(clear(start,end))return [start,end]
  const nodes=[start,end]
  for(const r of walls)for(const dx of [-.5,.5])for(const dy of [-.5,.5]){
    nodes.push({x:r.x+dx*r.w,y:r.y+dy*r.h})
  }
  // Shortest visible path through the padded corners, with a small bend cost.
  const distance=new Map([[start,0]]),prev=new Map(),open=new Set(nodes)
  while(open.size){
    let a,score=Infinity
    for(const p of open)if(distance.get(p)<score){a=p;score=distance.get(p)}
    if(!a)break
    if(a===end){
      const path=[end]
      while(prev.has(a)){a=prev.get(a);path.unshift(a)}
      return path
    }
    open.delete(a)
    for(const b of open){
      const cost=score+Math.hypot(b.x-a.x,b.y-a.y)+12
      if(cost<(distance.get(b)??Infinity)&&clear(a,b)){
        distance.set(b,cost);prev.set(b,a)
      }
    }
  }
  return [start,end]
}

function box(c,x,y,w,h,r,color){
  c.fillStyle=color
  c.beginPath()
  c.roundRect(x,y,w,h,r)
  c.fill()
}
function text(c,str,x,y,size,color,weight=600,max=1600,align='left'){
  c.fillStyle=color
  c.textAlign=align
  c.font=weight+' '+size+'px "Microsoft YaHei",sans-serif'
  c.fillText(str,x,y,max)
}

async function tile(c,photo,x,y,w,h){
  const image=new Image()
  image.src=photo.src
  await image.decode()
  const scale=Math.max(w/image.width,h/image.height)
  const sw=w/scale,sh=h/scale
  c.save()
  c.beginPath()
  c.roundRect(x,y,w,h,12)
  c.clip()
  c.drawImage(image,(image.width-sw)/2,(image.height-sh)/2,sw,sh,x,y,w,h)
  c.restore()
}

async function gallery(c,pics){
  c.save()
  c.shadowColor='#11483830';c.shadowBlur=22;c.shadowOffsetY=8
  box(c,-212,-260,424,246,23,'white')
  c.restore()
  if(pics.length===1)await tile(c,pics[0],-202,-250,404,226)
  if(pics.length===2){
    await tile(c,pics[0],-202,-250,199,226)
    await tile(c,pics[1],3,-250,199,226)
  }
  if(pics.length===3){
    await tile(c,pics[0],-202,-250,256,226)
    await tile(c,pics[1],60,-250,142,110)
    await tile(c,pics[2],60,-134,142,110)
  }
}

export async function poster(trip,index,photos){
  const day=trip.result.days[index]
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  const c=canvas.getContext('2d')
  box(c,0,0,width,height,0,paper)
  text(c,'TravelLine   /   旅行手记',64,68,32,leaf,700)
  text(c,day.date,1856,68,31,sage,600,320,'right')
  text(c,trip.name,64,148,64,ink,700,1700)
  const {x,y,w,h}=chart
  box(c,x,y,w,h,40,sky)
  c.save()
  c.clip()
  c.strokeStyle='#cfece4';c.lineWidth=1
  c.beginPath()
  for(let i=x;i<x+w;i+=48){c.moveTo(i,y);c.lineTo(i,y+h)}
  for(let j=y;j<y+h;j+=48){c.moveTo(x,j);c.lineTo(x+w,j)}
  c.stroke()
  c.restore()

  const places=[trip.home,...day.stops]
  const pins=layout(places)
  c.font='700 30px "Microsoft YaHei",sans-serif'
  for(const p of pins){
    p.pics=p.i?photos.filter(photo=>photo.spot===String(places[p.i].loc)):[]
    p.label=Math.min(424,c.measureText(places[p.i].name).width+40)
  }
  c.lineJoin='round'
  c.beginPath()
  c.moveTo(pins[0].x,pins[0].y)
  for(let i=0;i<(pins.length===2?1:pins.length);i++){
    const points=connector(pins,pins[i],pins[(i+1)%pins.length])
    for(const p of points.slice(1))c.lineTo(p.x,p.y)
  }
  c.strokeStyle='white';c.lineWidth=17;c.stroke()
  c.strokeStyle=leaf;c.lineWidth=8;c.setLineDash([20,11]);c.stroke();c.setLineDash([])
  for(const [i,pin] of pins.entries()){
    c.save()
    c.translate(pin.x,pin.y)
    c.scale(pin.scale,pin.scale)
    if(i){
      const {pics,label}=pin
      if(pics.length)await gallery(c,pics)
      const name=places[i].name
      box(c,-label/2,44,label,52,17,'white')
      text(c,name,0,81,30,ink,700,label-32,'center')
    }
    box(c,-39,-39,78,78,39,'white')
    box(c,-34,-34,68,68,34,i?leaf:'#df7634')
    text(c,i||'宿',0,12,34,'white',700,58,'center')
    c.restore()
  }
  text(c,'路线示意  ·  按序号游览后返回住宿',64,1051,26,sage,500)
  text(c,'北 ↑',1856,1051,26,sage,600,120,'right')
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('图片生成失败，请重试')),'image/png'))
}
