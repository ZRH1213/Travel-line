import test from 'node:test'
import assert from 'node:assert/strict'
import {parseDuration,queryDuration} from '../src/baidu.js'
import {suggest} from '../src/planner.js'

test('百度建议时长换算，区分小时、分钟和天',()=>{
  for(const [raw,expected] of [['0.5-1天',360],['1-2小时',90],['2小时30分钟',150],['半小时',30],['45分钟至1小时',53],['1小时半',90],['1.5~2.5小时',120]]){
    assert.equal(parseDuration(raw).minutes,expected)
  }
  for(const raw of ['8:00-16:00','春秋季','全天开放','0分钟','3-1小时',null,'','3', '10天'])assert.equal(parseDuration(raw),null)
})
test('先用高德的国测局坐标匹配附近景区，再使用百度 UID 查询详情',async()=>{
  const p={name:'雷峰塔',city:'0571',loc:[120.1487,30.2313]}
  const api=async(path,q)=>{
    if(path==='around'){
      assert.equal(q.location,'30.2313,120.1487')
      assert.equal(q.coord_type,2)
      return [
        {name:'雷峰塔',uid:'far',location:{lat:31,lng:120}},
        {name:'雷峰塔停车场',uid:'other',location:{lat:30.2313,lng:120.1487}},
        {name:'雷峰塔景区',uid:'correct',location:{lat:30.2315,lng:120.149}}]
    }
    assert.equal(path,'detail')
    assert.equal(q.uid,'correct')
    return [{name:'雷峰塔景区',uid:'correct',detail_info:{sug_time:'1-2小时',best_time:'春季'}}]
  }
  const {guide}=await queryDuration(p,api)
  assert.equal(suggest({...p,guide}).duration,90)
  assert.equal(suggest({...p,guide}).source,'百度地图')
  assert.equal(suggest(p).duration,120)
  assert.ok((await queryDuration(p,async()=>[])).reason)
})
