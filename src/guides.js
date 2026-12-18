// Manually checked Trip.com sightseeing ranges in minutes. Match the city and venue together.
const entries=`断桥残雪 0571 30 60 hangzhou/lingering-snow-on-broken-bridge-75762/
平湖秋月 0571 60 120 hangzhou/autumn-moon-on-the-calm-lake-75761
灵隐寺 0571 60 180 hangzhou/lingyin-temple-75771/
花港观鱼 0571 60 120 hangzhou/viewing-fish-at-flower-harbor-75766
雷峰塔 0571 90 150 hangzhou/leifeng-tower-75764
故宫博物院 010 240 360 beijing/the-palace-museum-75595
颐和园 010 240 360 beijing/summer-palace-75597
天坛公园 010 120 180 beijing/temple-of-heaven-75599
外滩 021 60 180 shanghai/the-bund-75611
豫园 021 120 180 shanghai/yu-garden-75615
成都大熊猫繁育研究基地 028 180 300 chengdu/chengdu-research-base-of-giant-panda-breeding-76342
拙政园 0512 120 180 suzhou/humble-administrator-s-garden-82473
广州塔 020 120 240 guangzhou/canton-tower-90706/
洪崖洞民俗风貌区 023 60 180 chongqing/hongya-cave-10558957
黄鹤楼 027 120 180 wuhan/yellow-crane-tower-77593`.split('\n').map(line=>line.split(' '))
export function guide(p){
  const name=p.name.replace(/^西湖风景名胜区[-·]?/,'').replace(/[（(].*$/,'')
  const hit=entries.find(([n,c])=>n===name && c===p.city)
  if(!hit)return null
  const [,,lo,hi,path]=hit
  return {minutes:(+lo + +hi)/2,label:lo+'–'+hi+' 分钟',url:'https://www.trip.com/travel-guide/attraction/'+path}
}
