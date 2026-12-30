// Local UI fixture. Uses the production UI/API modules with synthetic responses.
// This file is excluded from the extension package.
import { createAdsApi } from '../ads-api.js';
import { getReport, shiftDate } from '../ads-reporting.js';
export const customerId='1234567890';
export const account={id:customerId,descriptiveName:'Acme Studio',currencyCode:'USD',timeZone:'America/New_York',status:'ENABLED',manager:false};
let preset='account_overview';
const campaigns=Array.from({length:32},(_,i)=>({campaign:{id:String(1001+i),name:`${i%2?'Search':'Brand'} · Campaign ${i+1}`,status:'ENABLED',advertisingChannelType:['SEARCH','SEARCH','PERFORMANCE_MAX','DISPLAY'][i%4]}}));
export const api=createAdsApi({getConfig:async()=>({}),request:async(path,options)=>{
  const body=JSON.parse(options.body || '{}'); const query=body.query || '';
  if(query.endsWith(' FROM customer')) return {results:[{customer:account}]};
  if(!query.includes('segments.date BETWEEN')) {
    if(query.includes(' FROM campaign ')) return {results:campaigns};
    if(query.includes(' FROM ad_group ')) return {results:campaigns.map((row,i)=>({campaign:row.campaign,adGroup:{id:String(2001+i),name:`Ad group ${i+1}`,status:'ENABLED'}}))};
    if(query.includes(' FROM conversion_action ')) return {results:[{conversionAction:{id:'3001',name:'Purchase',status:'ENABLED',category:'PURCHASE'}},{conversionAction:{id:'3002',name:'Lead form',status:'ENABLED',category:'LEAD'}}]};
    return {results:[{geoTargetConstant:{id:'2840',name:'United States'}},{geoTargetConstant:{id:'2356',name:'India'}}]};
  }
  if(query.includes('metrics.search_impression_share')) return {results:campaigns.map(row=>({campaign:row.campaign,metrics:{searchImpressionShare:.65,searchBudgetLostImpressionShare:.2,searchRankLostImpressionShare:.15,searchTopImpressionShare:.4,searchAbsoluteTopImpressionShare:.12}}))};
  const wobble=(i,date)=>1+Math.sin(Date.parse(date)/86400000*(1+i%3)*.9+i)*.35+((Date.parse(date)/86400000)%400)/400*(i%3===0?-.4:.6);
  const dates=query.match(/BETWEEN '([^']+)' AND '([^']+)'/);
  const definition=getReport(preset); const rows=[];
  for(let date=dates[1],day=0;date<=dates[2];date=shiftDate(date,1),day++) {
    for(let i=0;i<32;i++) {
      const row={campaign:{...campaigns[i].campaign,advertisingChannelType:definition.channels?.[0] || campaigns[i].campaign.advertisingChannelType},adGroup:{id:String(2001+i),name:`Ad group ${i+1}`,status:'ENABLED'},segments:{date},metrics:{}};
      for(const d of definition.dimensions) {
        const known={'segments.device':['MOBILE','DESKTOP','TABLET'],'segments.adNetworkType':['SEARCH','CONTENT','YOUTUBE_WATCH'],'segments.dayOfWeek':['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']}[d.key];
        const parts=d.key.split('.'); let object=row;
        for(const part of parts.slice(0,-1)) object=object[part] ||= {};
        if(object[parts.at(-1)]!==undefined) continue;
        object[parts.at(-1)]=d.type==='id'?String(5001+i):d.type==='number'?i%24:d.type==='moneyMicros'?50000000:d.type==='url'?`https://example.com/products/${i+1}`:known?known[i%known.length]:`${d.label} ${i+1}`;
      }
      row.segments.date=date;
      if(definition.filters.includes('country')) row.geographicView.countryCriterionId='2840';
      const w=wobble(i,date),converts=i%4!==3,conv=converts?Math.round(w*(2+i%5)*10)/10:0;
      const values={impressions:Math.round((500+i*20)*w),clicks:Math.round((20+i)*w),interactions:Math.round((20+i)*w),costMicros:Math.round((12+i%9*4)*w*1e6),conversions:conv,conversionsValue:conv*(60+i),allConversions:conv*1.2,allConversionsValue:conv*(65+i)};
      for(const field of definition.metrics){const key=field.replace(/_([a-z])/g,(_,c)=>c.toUpperCase());row.metrics[key]=values[key]||0;}
      const ids=query.match(/campaign.id IN \(([^)]+)\)/);
      if(ids&&!ids[1].split(', ').includes(row.campaign.id)) continue;
      rows.push(row);
    }
  }
  const offset=Number(body.pageToken||0);
  return {results:rows.slice(offset,offset+250),...(offset+250<rows.length?{nextPageToken:String(offset+250)}:{})};
}});

export function setPreset(value){preset=value;}
