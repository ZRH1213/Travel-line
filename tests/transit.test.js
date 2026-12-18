import test from 'node:test'
import assert from 'node:assert/strict'
import {drivingParams,readDriving,transitParams,readTransit} from '../src/transit.js'

test('驾车使用策略 32，支持单独的起终点 ID，不传公交日期和城市',()=>{
  const q=new URLSearchParams({a:'120.12345678,30',b:'120.2,30.3',date:'2026-12-11',time:'07:00',fromId:'B0FFHZODXQ'})
  assert.deepEqual(drivingParams(q),{origin:'120.123457,30.000000',destination:'120.200000,30.300000',strategy:32,show_fields:'cost',origin_id:'B0FFHZODXQ'})
  q.set('toId','B023B02842')
  assert.equal(drivingParams(q).destination_id,'B023B02842')
  q.set('a','invalid')
  assert.equal(drivingParams(q),undefined)
})

test('只使用首条驾车推荐总耗时，不能拿其他方案、分段或公交补齐',()=>{
  const path={distance:'8024',cost:{duration:'1201'},steps:[{cost:{duration:'5'}}]}
  const data={status:'1',route:{paths:[path,{cost:{duration:'999'}}],transits:[{cost:{duration:'600'}}]}}
  assert.deepEqual(readDriving(data),{provider:'高德地图',mode:'驾车',seconds:1201,duration:21,distanceMeters:8024})
  for(const bad of ['0',0,-1,null,undefined,[],true,'oops']){
    path.cost.duration=bad
    assert.equal(readDriving(data),undefined)
  }
  assert.equal(readDriving({status:'1',route:{paths:[]}}),undefined)
})

test('高德请求按行程日期与实际出发时间查询，地点 ID 成对传入',()=>{
  const q=new URLSearchParams({a:'120.12345678,30',b:'120.2,30.3',c:'0571',d:'0571',date:'2026-12-11',time:'07:00',fromId:'B0FFHZODXQ'})
  const args=transitParams(q)
  assert.equal(args.origin,'120.123457,30.000000')
  assert.equal(args.time,'07-00')
  assert.equal(args.date,'2026-12-11')
  assert.equal(args.strategy,0)
  assert.ok(!args.originpoi)
  q.set('toId','B023B02842')
  const pair=transitParams(q)
  assert.equal(pair.originpoi,'B0FFHZODXQ')
  assert.equal(pair.destinationpoi,'B023B02842')
  q.delete('c')
  assert.equal(transitParams(q),undefined)
})

test('只读高德首条推荐方案总秒数，保留换乘信息，缺少有效值不估算',()=>{
  const sample={status:'1',route:{transits:[{cost:{duration:'4329'},segments:[
    {bus:{buslines:[{name:'地铁1号线'}]}},{bus:{buslines:[{name:'7路'}]}},{walking:{distance:'873'}}
  ]},{cost:{duration:'3600'}}]}}
  assert.deepEqual(readTransit(sample),{mode:'公交',provider:'高德地图',duration:73,seconds:4329,lines:['地铁1号线','7路']})
  for(const duration of [0,'0','-600',null,[],[60],true,'',undefined,'NaN','3.5']){
    sample.route.transits[0].cost.duration=duration
    assert.equal(readTransit(sample),undefined)
  }
  assert.equal(readTransit({status:'1',route:{transits:[]}}),undefined)
  assert.equal(readTransit({status:'0'}),undefined)
})
