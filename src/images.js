export async function compress(file,avatar=false){
  if(!file||file.size>24*1024*1024||!/^image\/(png|jpe?g|webp|avif|heic|heif)$/i.test(file.type))
    throw Error('请选择不超过 24 MB 的照片，建议使用 JPG、PNG 或 WebP')
  let bitmap
  try{
    bitmap=await createImageBitmap(file,{imageOrientation:'from-image'})
    const w=bitmap.width,h=bitmap.height
    const sw=avatar?Math.min(w,h):w,sh=avatar?sw:h
    const scale=Math.min(1,(avatar?360:1500)/Math.max(sw,sh))
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(sw*scale))
    canvas.height=Math.max(1,Math.round(sh*scale))
    const c=canvas.getContext('2d')
    c.fillStyle='white'
    c.fillRect(0,0,canvas.width,canvas.height)
    c.drawImage(bitmap,(w-sw)/2,(h-sh)/2,sw,sh,0,0,canvas.width,canvas.height)
    let quality=0.9,data
    do{data=canvas.toDataURL('image/jpeg',quality);quality-=0.1}while(data.length>3200000&&quality>0.4)
    return data
  }catch{throw Error('浏览器无法读取这张照片，请换用 JPG 或 PNG')}
  finally{bitmap?.close()}
}
