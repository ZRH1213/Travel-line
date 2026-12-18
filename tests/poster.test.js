import assert from 'node:assert/strict'
import test from 'node:test'
import {layout,connector} from '../src/poster.js'

test('横版打卡图在密集点位下仍为每处编号、照片和名称留出空间',()=>{
  for(const count of [2,3,4,7,12,24]){
    const pins=layout(Array.from({length:count},(_,i)=>({loc:[120+(i===0?1:0),30]})))
    assert.equal(pins.length,count)
    for(const [i,p] of pins.entries()){
      const s=p.scale
      assert.equal(p.i,i)
      assert.ok(p.x-212*s>64&&p.x+212*s<1856)
      assert.ok(p.y-260*s>182&&p.y+96*s<1000)
      for(const q of pins.slice(i+1))assert.ok(Math.abs(p.x-q.x)>=424*s||Math.abs(p.y-q.y)>=356*s)
    }
  }
})

test('上下相邻时，路线绕开下方景点的照片',()=>{
  const top={i:1,x:500,y:480,scale:1,pics:[{}],label:150}
  const bottom={...top,i:2,y:870}
  const path=connector([top,bottom],top,bottom)
  assert.equal(path[0],top)
  assert.equal(path.at(-1),bottom)
  assert.ok(path.some(p=>Math.abs(p.x-bottom.x)>212))
})
