import {GBP_REPORTS,GBP_LABELS,format,totals,periodTotals,combineDaily,change,filterReviews,reviewSummary,stars,attention,dates,months,previousMonths,timezone} from './gbp-reporting.js';
import {createReportKit,dateSpan,shortDate} from './report-kit.js';
import {csvCell} from './ads-reporting.js';

export function createGbpUI({request,escape,getClient=()=>null,getIdentity=()=>'',kit=createReportKit({escape,csvCell})}) {
  const $=id=>document.getElementById(id),e=value=>escape(String(value??''));
  const state={discovery:null,loading:false,loadToken:0,runToken:0,busy:false,data:[],errors:[],rows:[],columns:[],visible:new Set(),page:0,pageSize:25,sort:null,search:'',cards:12,clientId:null,stale:false,writeBusy:false,selection:new Set(),restoredSelection:null,report:'overview'};
  const option=(value,label)=>`<option value="${e(value)}">${e(label)}</option>`;
  const field=(id,label,control)=>`<label for="${id}"><span>${label}</span>${control}</label>`;
  const select=(id,values)=>`<select id="${id}">${values.map(([value,label])=>option(value,label)).join('')}</select>`;
  const input=(id,type='text',extra='')=>`<input id="${id}" type="${type}" ${extra}>`;
  const selected=()=>[...state.selection];
  const report=()=>state.report;
  function setReport(value) {
    if(!GBP_REPORTS.some(([id])=>id===value))return;
    state.report=value;
    document.querySelectorAll('[data-gbp-report]').forEach(tab=>{
      const on=tab.dataset.gbpReport===value;
      tab.classList.toggle('is-active',on);tab.setAttribute('aria-selected',String(on));
    });
    modes();
  }
  function closePopovers(){document.querySelectorAll('#panelGbp .ws-pop[open]').forEach(pop=>{pop.open=false;});}
  // The report states its own dates, so the hint is only for a report still to run.
  function syncHint(){if(!$('gbpHint'))return;$('gbpHint').hidden=!!state.data.length&&!state.stale;$('gbpDataNote').textContent=selected().length?'':'Choose locations, then select Run.';}
  function periodNote() {
    const target=$('gbpPeriodNote');if(!target)return;
    try {
      if(report()==='keywords'){target.textContent='Complete calendar months only';return;}
      const range=dates({range:$('gbpRange').value,startDate:$('gbpStart').value,endDate:$('gbpEnd').value,comparison:$('gbpCompare').value,compareStart:$('gbpCompareStart').value,compareEnd:$('gbpCompareEnd').value,timeZone:timezone($('gbpTimezone').value.trim())});
      target.textContent=`${spanOf(range.current)}${range.previous?`, compared with ${spanOf(range.previous)}`:''} · ${$('gbpTimezone').value.trim()}`;
    }catch(error){target.textContent=error.message;}
  }
  function filterCount() {
    const badge=$('gbpFilterCount');if(!badge)return;
    const ids=['gbpCategory','gbpRegion','gbpLabel','gbpOpen','gbpThreshold','gbpKeywordText','gbpKeywordExclude','gbpKeywordType','gbpBrandTerms','gbpBrandFilter','gbpRating','gbpReplyFilter','gbpCommentFilter','gbpReviewText','gbpReviewAge','gbpContentType','gbpContentText','gbpContentState'];
    const applied=ids.filter(id=>$(id)&&!$(id).closest('[hidden]')&&$(id).value!=='').length;
    badge.textContent=applied||'';
  }
  function status(text,error=false){$('gbpStatus').textContent=text;$('gbpStatus').title=text;$('gbpStatus').classList.toggle('gbp-error',error);}
  function buttons(){ $('gbpRun').disabled=state.busy||state.loading||!selected().length;$('gbpRun').textContent=state.busy?'Loading…':state.stale?'Update':'Run';$('gbpCancel').hidden=!state.busy;$('gbpRefresh').disabled=state.loading||state.busy;$('gbpResult').setAttribute('aria-busy',String(state.busy)); }
  function invalidate(){const cancelled=state.busy;state.runToken++;state.busy=false;state.stale=state.data.length>0;buttons();if(cancelled){if($('gbpProgress'))$('gbpProgress').hidden=true;status('Stopped because the settings changed. Select Run again.');}else if(state.stale)status('Settings changed. Select Update to refresh the report.');syncHint();}
  function prefsKey(){return `gbpPreferences:${getIdentity()||'signed-out'}`;}
  async function prefs(){return (await chrome.storage.local.get(prefsKey()))[prefsKey()]||{};}
  async function savePrefs(change){const key=prefsKey();const previous=(await chrome.storage.local.get(key))[key]||{};await chrome.storage.local.set({[key]:{...previous,...change}});}
  function filterLocations(location) {
    const account=$('gbpAccount').value;
    const text=$('gbpLocationSearch').value.toLowerCase().trim(),category=$('gbpCategory').value.toLowerCase().trim(),region=$('gbpRegion').value.toLowerCase().trim(),label=$('gbpLabel').value.toLowerCase().trim(),open=$('gbpOpen').value;
    return (!account||location.accountNames.includes(account))&&(!text||`${location.title} ${location.storeCode||''}`.toLowerCase().includes(text))&&(!category||JSON.stringify(location.categories||{}).toLowerCase().includes(category))&&(!region||JSON.stringify(location.storefrontAddress||{}).toLowerCase().includes(region))&&(!label||(location.labels||[]).some(value=>value.toLowerCase().includes(label)))&&(!open||location.openInfo?.status===open);
  }
  const locationCode=location=>location.storeCode||location.name.split('/').pop();
  function renderSelection() {
    const all=state.discovery?.locations||[];
    const shown=all.filter(filterLocations).length;
    const chosen=all.filter(location=>state.selection.has(location.name));
    if($('gbpSelectionCount'))$('gbpSelectionCount').textContent=`${chosen.length} selected · ${shown} shown`;
    if($('gbpSelectionLabel'))$('gbpSelectionLabel').textContent=!chosen.length?'Choose locations':chosen.length===1?chosen[0].title:chosen.length===all.length?`All ${all.length}`:`${chosen.length} of ${all.length}`;
    const chips=$('gbpSelectedChips');if(!chips)return;
    const visible=chosen.slice(0,6);
    chips.innerHTML=chosen.length
      ?visible.map(location=>`<span class="gbp-chip" role="listitem">${e(location.title)} · ${e(locationCode(location))}<button type="button" class="gbp-chip-remove" data-gbp-deselect="${e(location.name)}" aria-label="Remove ${e(location.title)} from the selection">×</button></span>`).join('')
        +(chosen.length>visible.length?`<span class="gbp-chip gbp-chip-more" role="listitem">+${chosen.length-visible.length} more</span>`:'')
        +`<button type="button" id="gbpClearChips" class="gbp-chip-clear">Clear</button>`
      :'';
    chips.querySelectorAll('[data-gbp-deselect]').forEach(button=>{button.onclick=()=>toggleLocation(button.dataset.gbpDeselect,false);});
    if($('gbpClearChips'))$('gbpClearChips').onclick=()=>{fillLocations([]);invalidate();};
  }
  function toggleLocation(name,on) {
    if(on)state.selection.add(name);else state.selection.delete(name);
    const box=$('gbpLocations')?.querySelector(`input[data-gbp-location="${CSS.escape(name)}"]`);
    if(box&&box.checked!==on)box.checked=on;
    renderSelection();invalidate();buttons();
  }
  function fillLocations(ids=selected()) {
    const all=state.discovery?.locations||[];
    const known=new Set(all.map(location=>location.name));
    state.selection=new Set(ids.filter(name=>known.has(name)));
    const locations=all.filter(filterLocations);
    const list=$('gbpLocations');
    list.innerHTML=locations.length
      ?locations.map(location=>`<label class="gbp-location-row"><input type="checkbox" data-gbp-location="${e(location.name)}"${state.selection.has(location.name)?' checked':''}><span class="gbp-location-text"><span class="gbp-location-name">${e(location.title)}</span><span class="gbp-location-meta">${e(locationCode(location))}</span></span></label>`).join('')
      :'<p class="gbp-location-empty">No locations match the current search or filters.</p>';
    list.querySelectorAll('input[data-gbp-location]').forEach(box=>{box.onchange=()=>toggleLocation(box.dataset.gbpLocation,box.checked);});
    renderSelection();
    buttons();
  }
  const ENTER='cubic-bezier(.22, 1, .36, 1)';
  const calm=()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  function progress(done,total,current='',failed=0) {
    const wrap=$('gbpProgress');if(!wrap)return;
    wrap.hidden=!state.busy;
    const bar=wrap.querySelector('.gbp-progress-bar');
    bar.setAttribute('aria-valuenow',String(done));bar.setAttribute('aria-valuemax',String(total));
    $('gbpProgressFill').style.width=`${total?Math.round(done/total*100):0}%`;
    $('gbpProgressText').textContent=`${done} of ${total} locations${current?` · loading ${current}`:''}${failed?` · ${failed} failed`:''}`;
  }
  // Holds the MV3 service worker awake for the length of a run, so a long
  // paginated report is not cut off mid-request.
  function keepAlive() {
    let port=null;
    try{port=chrome.runtime.connect({name:'keepalive'});}catch{port=null;}
    return ()=>{try{port&&port.disconnect();}catch{}};
  }
  function runKey(){return `gbpLastRun:${getIdentity()||'signed-out'}`;}
  async function saveRun() {
    try {
      const payload={input:state.input,selectedCount:state.selectedCount,errors:state.errors,names:selected(),data:state.data,savedAt:Date.now()};
      if(JSON.stringify(payload).length>4000000)return;
      await chrome.storage.session.set({[runKey()]:payload});
    }catch{}
  }
  async function clearRun(){try{await chrome.storage.session.remove(runKey());}catch{}}
  async function restoreRun() {
    try {
      const saved=(await chrome.storage.session.get(runKey()))[runKey()];
      if(!saved?.data?.length||state.busy||state.data.length)return;
      state.data=saved.data;state.input=saved.input;state.selectedCount=saved.selectedCount;state.errors=saved.errors||[];state.restoredSelection=saved.names||[];
      setReport(saved.input.report);
      if(saved.input.timeZone)$('gbpTimezone').value=saved.input.timeZone;
      if(saved.input.range)$('gbpRange').value=saved.input.range;
      if(saved.input.comparison)$('gbpCompare').value=saved.input.comparison;
      if(saved.input.monthStart)$('gbpMonthStart').value=saved.input.monthStart;
      if(saved.input.monthEnd)$('gbpMonthEnd').value=saved.input.monthEnd;
      for(const [id,key] of [['gbpStart','startDate'],['gbpEnd','endDate'],['gbpCompareStart','compareStart'],['gbpCompareEnd','compareEnd'],['gbpMonthCompare','monthComparison']])if(saved.input[key])$(id).value=saved.input[key];
      modes();render();syncHint();
      if(state.restoredSelection.length)fillLocations(state.restoredSelection);
      state.loadedAt=saved.savedAt;status(loadedText());
    }catch{}
  }
  const loadedText=()=>`Loaded ${new Date(state.loadedAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}`;
  async function load(force=false) {
    if(state.loading||state.discovery&&!force)return;
    const token=++state.loadToken;state.loading=true;invalidate();status('Loading your locations…');buttons();
    try {
      const data=await request('gbpDiscover',{});if(token!==state.loadToken)return;
      state.discovery=data;
      $('gbpAccount').innerHTML=option('','All accounts')+data.accounts.map(account=>option(account.name,account.accountName||account.name)).join('');
      const saved=await prefs();if(token!==state.loadToken)return;
      $('gbpTimezone').value=saved.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
      const client=getClient();applyClient(client);
      status(data.warnings.length?data.warnings.join(' '):`${plural(data.locations.length,'location')} available`,!!data.warnings.length);
      periodNote();
      await restoreRun();if(token!==state.loadToken)return;
      // One location needs no choosing; several open the picker straight away.
      if(!state.selection.size&&!state.data.length) {
        if(data.locations.length===1)fillLocations([data.locations[0].name]);
        else if(data.locations.length&&!$('panelGbp').classList.contains('hidden'))$('gbpSetup').open=true;
      }
    }catch(error){if(token===state.loadToken){status('Locations could not be loaded.',true);if(!state.data.length)$('gbpReport').innerHTML=`<div class="rk"><div class="rk-empty"><b>Your locations could not be loaded</b>${e(error.message)}<button type="button" class="rk-link" data-gbp-reload>Try again</button></div></div>`;}}
    finally{if(token===state.loadToken){state.loading=false;buttons();}}
  }
  function modes() {
    const key=report(),keyword=key==='keywords',dated=['overview','performance','locations','reviews','content'].includes(key);
    $('gbpDailyControls').hidden=!dated;$('gbpMonthControls').hidden=!keyword;
    $('gbpCustomDates').hidden=$('gbpRange').value!=='custom';$('gbpCustomCompare').hidden=$('gbpCompare').value!=='custom';
    $('gbpReviewFilters').hidden=key!=='reviews';$('gbpKeywordFilters').hidden=!keyword;$('gbpContentFilters').hidden=key!=='content';
    $('gbpMetricFilters').hidden=!['overview','performance','locations'].includes(key);
    $('gbpGrain').hidden=key!=='performance';
  }
  function readInput() {
    const base={report:report(),range:$('gbpRange').value,startDate:$('gbpStart').value,endDate:$('gbpEnd').value,comparison:$('gbpCompare').value,compareStart:$('gbpCompareStart').value,compareEnd:$('gbpCompareEnd').value,timeZone:timezone($('gbpTimezone').value.trim()),monthStart:$('gbpMonthStart').value,monthEnd:$('gbpMonthEnd').value,monthComparison:$('gbpMonthCompare').value,optionalMetrics:[...document.querySelectorAll('#gbpOptionalMetrics input:checked')].map(el=>el.value)};
    if(base.report==='keywords'){const list=months(base.monthStart,base.monthEnd);previousMonths(list,base.monthComparison);const today=dates({...base,range:'this_month',comparison:'none'}).current.startDate.slice(0,7);if(base.monthEnd>=today)throw new Error('Select completed months for keyword reports.');}
    else if(['overview','performance','locations','reviews','content'].includes(base.report))dates(base);
    const threshold=$('gbpThreshold').value;if(threshold!==''&&(!Number.isFinite(Number(threshold))||Number(threshold)<0))throw new Error('Metric threshold must be zero or greater.');
    return base;
  }
  async function run() {
    let input;try{input=readInput();}catch(error){status(error.message,true);return;}
    const names=selected();if(!names.length)return;if(names.length>100){status('Choose up to 100 locations per run.',true);return;}
    const token=++state.runToken;state.busy=true;
    // The report on screen stays until the new one is complete, so stopping a run loses nothing.
    const loaded=[],errors=[];
    closePopovers();closeInspector(false);buttons();
    void savePrefs({timeZone:input.timeZone});
    let cursor=0,done=0;
    const locations=names.map(name=>state.discovery.locations.find(location=>location.name===name));
    const alive=keepAlive();
    status('Loading…');
    progress(0,locations.length,locations[0]?.title||'');
    async function worker() {
      while(cursor<locations.length&&token===state.runToken) {
        const location=locations[cursor++];
        try {const data=await request('gbpRunLocation',{...input,locationName:location.name,accountName:location.accountName});if(token!==state.runToken)return;loaded.push({...data,location});}
        catch(error){if(token!==state.runToken)return;errors.push({location:location.title,error:error.message});}
        done++;progress(done,locations.length,locations[cursor]?.title||'',errors.length);
      }
    }
    await Promise.all([worker(),worker()]).finally(alive);if(token!==state.runToken)return;
    state.data=loaded;state.errors=errors;state.rows=[];state.page=0;state.sort=null;state.search='';state.cards=12;state.stale=false;state.loadedAt=Date.now();
    state.busy=false;state.input=input;state.selectedCount=names.length;state.restoredSelection=null;buttons();$('gbpProgress').hidden=true;render();syncHint();void saveRun();
    const warnings=state.data.flatMap(item=>item.warnings||[]);
    status(!state.data.length?'No location could be loaded.':warnings.length?warnings.join(' '):loadedText(),!state.data.length||warnings.length>0);
  }
  /* ---------- report view ---------- */
  const COLOUR='#1fae5c';
  const STAR_COLOURS={5:'#1fae5c',4:'#178348',3:'#7d8f85',2:'#d9782f',1:'#dc3c3d'};
  const DAILY=['overview','performance','locations'];
  const number=value=>format(Number(value));
  const day=iso=>shortDate(String(iso||'').slice(0,10));
  const plural=(count,one,many=one+'s')=>`${format(count)} ${count===1?one:many}`;
  const spanOf=range=>dateSpan({start:range.startDate,end:range.endDate});
  function columns(list){return list.map(([key,label,type='text'])=>({key,label,type}));}
  function columnsLabel(){return `Columns ${state.visible.size}/${state.columns.length}`;}
  function syncColumns() {
    if($('gbpColumnsSummary'))$('gbpColumnsSummary').textContent=columnsLabel();
    document.querySelectorAll('[data-gbp-column]').forEach(control=>{control.checked=state.visible.has(control.dataset.gbpColumn);});
  }
  // Every column Google returned, kept beside the summary views.
  function tableTab(label='Full table') {
    return {key:'table',label,count:state.rows.length,open:mountTable,controls:'',html:`<div class="gbp-table-toolbar">`
      +`<input id="gbpTableSearch" type="search" placeholder="Find a row" aria-label="Find a row" value="${e(state.search)}">`
      +`<details class="gbp-columns"><summary id="gbpColumnsSummary">${columnsLabel()}</summary><div class="gbp-columns-panel"><div class="gbp-columns-list">${state.columns.map(col=>`<label><input type="checkbox" data-gbp-column="${e(col.key)}" ${state.visible.has(col.key)?'checked':''}> ${e(col.label)}</label>`).join('')}</div><div class="gbp-actions"><button id="gbpColumnsAll" class="rk-link" type="button">Show all</button><button id="gbpColumnsReset" class="rk-link" type="button">Reset</button></div></div></details>`
      +`<label for="gbpPageSize">Rows ${select('gbpPageSize',[['25','25'],['50','50'],['100','100']])}</label></div>`
      +`<div id="gbpTable"></div><div class="gbp-pager"><button id="gbpPrev" type="button" class="rk-link">Previous</button><span id="gbpPageLabel"></span><button id="gbpNext" type="button" class="rk-link">Next</button></div>`};
  }
  function mountTable() {
    if(!$('gbpTable'))return;
    document.querySelectorAll('[data-gbp-column]').forEach(control=>control.onchange=()=>{if(control.checked)state.visible.add(control.dataset.gbpColumn);else if(state.visible.size>1)state.visible.delete(control.dataset.gbpColumn);else control.checked=true;syncColumns();renderTable();});
    $('gbpColumnsAll').onclick=()=>{state.visible=new Set(state.columns.map(col=>col.key));syncColumns();renderTable();};
    $('gbpColumnsReset').onclick=()=>{state.visible=new Set(state.defaultVisible);syncColumns();renderTable();};
    $('gbpTableSearch').oninput=event=>{state.search=event.target.value;state.page=0;renderTable();};
    $('gbpPageSize').value=String(state.pageSize);$('gbpPageSize').onchange=event=>{state.pageSize=Number(event.target.value);state.page=0;renderTable();};
    $('gbpPrev').onclick=()=>{state.page--;renderTable();};$('gbpNext').onclick=()=>{state.page++;renderTable();};
    renderTable();
  }
  function setTable(list,hidden=[]) {
    state.columns=columns(list);
    state.visible=new Set(state.columns.filter(col=>!hidden.includes(col.key)).map(col=>col.key));
    state.defaultVisible=new Set(state.visible);
  }
  const metricColumn=metric=>({key:metric,label:GBP_LABELS[metric],format:number});
  const inspectAction=label=>({label,attribute:'data-gbp-inspect'});
  function attentionTab(items) {
    const insights=attention(items);
    if(!insights.length)return [];
    return [{key:'attention',label:'Needs attention',count:insights.length,controls:'',html:`<div class="gbp-finding-grid">${insights.map(item=>`<article class="gbp-finding${item.kind==='Performance'?' is-down':''}"><span class="gbp-finding-kind">${e(item.kind)}</span><h5>${e(item.location)}</h5><p>${e(item.text)}</p></article>`).join('')}</div>`}];
  }
  function dailySpec(input,items) {
    const key=input.report,compared=items.every(item=>item.previous);
    const daily=combineDaily(items),previous=compared?combineDaily(items,'previous'):[];
    const a=periodTotals({rows:daily,range:items[0].ranges.current}),b=compared?periodTotals({rows:previous,range:items[0].ranges.previous}):{};
    state.series={daily,previous};
    const short={search:'On Search',maps:'On Maps',mobile:'On mobile',desktop:'On desktop'};
    const tile=(metric,mini)=>({key:metric,mini,label:short[metric]||GBP_LABELS[metric],value:format(a[metric]),colour:COLOUR,delta:compared?kit.change(a[metric],b[metric]):null,was:compared?format(b[metric]):'',spark:daily.map(row=>row[metric])});
    const lead=['impressions','website','calls','directions'];
    const rest=['search','maps','mobile','desktop','bookings','menu'].filter(metric=>a[metric]!=null);
    const series=Object.fromEntries([...lead,...rest].map(metric=>[metric,{label:GBP_LABELS[metric],colour:COLOUR,format:number,values:daily.map(row=>row[metric]),prev:previous.length?daily.map((_,index)=>previous[index]?.[metric]??null):null}]));
    const locations=items.map(item=>({key:item.location.name,label:item.location.title,sub:item.location.storeCode||'',values:periodTotals(item.current),prev:item.previous?periodTotals(item.previous):null}));
    state.rows=key==='performance'?groupDaily(daily,$('gbpGrainSelect').value):items.map(item=>{const now=periodTotals(item.current),before=item.previous?periodTotals(item.previous):{};return {name:item.location.title,locationName:item.location.name,storeCode:item.location.storeCode||'',...now,previous:before,change:change(now.impressions,before.impressions??null)};});
    const metrics=Object.entries(GBP_LABELS).map(([metric,label])=>[metric,label,'number']);
    const extra=metrics.map(([metric])=>metric).filter(metric=>!lead.includes(metric));
    setTable(key==='performance'?[['date','Period'],...metrics]:[['name','Location'],['storeCode','Store code'],...metrics,...(input.comparison==='none'?[]:[['change','Impression change']])],extra);
    const actions=lead.slice(1).reduce((sum,metric)=>sum+(a[metric]||0),0),before=lead.slice(1).reduce((sum,metric)=>sum+(b[metric]||0),0);
    const moved=compared&&a.impressions!=null?kit.change(a.impressions,b.impressions,{digits:0}):null;
    const text=a.impressions==null?'Google has not returned every day in this range yet, so totals are incomplete.'
      :`Your ${items.length===1?'profile was':'profiles were'} seen ${plural(a.impressions,'time')}${moved?.direction&&moved.text!=='New'?`, ${moved.direction>0?'up':'down'} ${moved.text}`:''}, and people took ${plural(actions,'action')}${compared&&before&&before!==actions?` (${format(before)} before)`:''}.`;
    const highlights=compared?locations.map(row=>({row,size:(row.values.impressions||0)-(row.prev?.impressions||0)})).filter(item=>item.size).sort((x,y)=>Math.abs(y.size)-Math.abs(x.size)).slice(0,3).map(({row,size})=>({label:row.label,tab:'locations',row:row.key,delta:{text:plural(Math.abs(size),'impression'),direction:size>0?1:-1,tone:size>0?'good':'bad'}})):[];
    const seen=[['mobileSearch','Search on mobile','#1fae5c'],['desktopSearch','Search on desktop','#146b3b'],['mobileMaps','Maps on mobile','#4a8fe7'],['desktopMaps','Maps on desktop','#2b5c9c']];
    const table=tableTab(key==='performance'?`By ${{daily:'day',weekly:'week',monthly:'month',weekday:'weekday'}[$('gbpGrainSelect').value]}`:'Full table');
    const locationsTab={key:'locations',label:'Locations',heading:'Location',noun:'locations',primary:'impressions',count:locations.length,colour:COLOUR,columns:lead.map(metricColumn),rows:locations,action:inspectAction('View profile and edit')};
    return {
      context:`${spanOf(items[0].ranges.current)}${items[0].ranges.previous?`, compared with ${spanOf(items[0].ranges.previous)}`:''}`,
      insight:{text,tone:moved?.tone||'neutral'},highlights:locations.length>1?highlights:[],
      tiles:[...lead.map(metric=>tile(metric)),...rest.map(metric=>tile(metric,true))],
      chart:{axis:daily.map(row=>row.date),series,note:daily.some(row=>row.impressions==null)?'A gap means Google has not returned that day for every location.':''},
      split:{title:'Where people saw you',format:number,parts:seen.map(([metric,label,colour])=>({key:metric,label,colour,value:a[metric]||0,fixed:true}))},
      explorer:{tabs:key==='performance'?[table,locationsTab,...attentionTab(items)]:[locationsTab,...attentionTab(items),table]}
    };
  }
  function keywordSpec(input,items) {
    const brand=$('gbpBrandTerms').value.split(',').map(value=>value.trim().toLowerCase()).filter(Boolean),text=$('gbpKeywordText').value.toLowerCase(),exclude=$('gbpKeywordExclude').value.toLowerCase();
    const compared=input.monthComparison!=='none';
    state.rows=items.flatMap(item=>item.keywords.map(row=>{
      const index=item.months.indexOf(row.month),priorMonth=item.priorMonths?.[index];const prev=item.previousKeywords?.find(previous=>previous.month===priorMonth&&previous.keyword===row.keyword);
      const isBrand=brand.length?brand.some(term=>row.keyword.includes(term)):null;
      return {name:item.location.title,locationName:item.location.name,...row,exact:row.type==='exact'?Number(row.value):null,exactBefore:prev?.type==='exact'?Number(prev.value):null,impressions:row.type==='threshold'?`<${row.value}`:row.value??'Unavailable',brand:isBrand==null?'Unclassified':isBrand?'Brand':'Nonbrand',previous:prev?prev.type==='threshold'?`<${prev.value}`:prev.value:'Unavailable',change:row.type==='exact'&&prev?.type==='exact'?preciseChange(row.value,prev.value):'Unavailable'};
    })).filter(row=>(!text||row.keyword.includes(text))&&(!exclude||!row.keyword.includes(exclude))&&(!$('gbpKeywordType').value||row.type===$('gbpKeywordType').value)&&(!$('gbpBrandFilter').value||row.brand===$('gbpBrandFilter').value));
    setTable([['name','Location'],['month','Month'],['keyword','Search keyword'],['impressions','Impressions'],['brand','Classification'],...(compared?[['previous','Previous month value'],['change','Change']]:[])]);
    // One line per phrase. "Fewer than 15" is never counted as a number.
    const phrases=new Map();
    for(const row of state.rows) {
      const item=phrases.get(row.keyword)||{key:row.keyword,label:row.keyword,total:null,before:0,known:true,places:new Set(),limit:0,brand:row.brand};
      if(row.exact!=null)item.total=(item.total||0)+row.exact;else item.limit=Math.max(item.limit,Number(row.value)||0);
      if(row.exactBefore==null)item.known=false;else item.before+=row.exactBefore;
      item.places.add(row.name);phrases.set(row.keyword,item);
    }
    const rows=[...phrases.values()].map(item=>({key:item.key,label:item.label,facet:item.total==null?'few':'exact',values:{impressions:item.total,places:item.places.size},prev:compared&&item.known&&item.total!=null?{impressions:item.before,places:item.places.size}:null,
      sub:item.total==null?`Fewer than ${item.limit||15} searches a month`:'',facts:[['Your classification',item.brand==='Unclassified'?'':item.brand],['Found at',[...item.places].slice(0,4).join(', ')]]}));
    const exact=rows.filter(row=>row.facet==='exact').sort((x,y)=>y.values.impressions-x.values.impressions),few=rows.length-exact.length,sum=exact.reduce((total,row)=>total+row.values.impressions,0);
    const kinds=['Brand','Nonbrand'].map(kind=>exact.filter(row=>phrases.get(row.key).brand===kind).reduce((total,row)=>total+row.values.impressions,0));
    return {
      context:`${input.monthStart===input.monthEnd?input.monthStart:`${input.monthStart} to ${input.monthEnd}`}, complete calendar months`,
      insight:{text:exact.length?`“${exact[0].label}” showed your profile most, ${plural(exact[0].values.impressions,'time')}.`:rows.length?'Every search phrase was below the number Google reports exactly.':'No search phrases matched these filters.',tone:'neutral'},
      tiles:[{key:'phrases',label:'Search phrases',value:format(rows.length),colour:COLOUR},{key:'sum',label:'Counted impressions',value:format(sum),sub:'From exact values only',colour:COLOUR},{key:'few',label:'Too few to count',value:format(few),sub:'Google shows only a limit',colour:COLOUR}],
      split:kinds[0]+kinds[1]?{title:'Brand and nonbrand',note:'Uses your brand terms in Filters.',format:number,parts:[{key:'brand',label:'Brand',colour:'#1fae5c',value:kinds[0],fixed:true},{key:'nonbrand',label:'Nonbrand',colour:'#4a8fe7',value:kinds[1],fixed:true}]}:null,
      explorer:{tabs:[{key:'phrases',label:'Search phrases',heading:'Search phrase',noun:'phrases',primary:'impressions',count:rows.length,colour:COLOUR,rows,columns:[metricColumn('impressions'),{key:'places',label:'Locations',format:number,sum:false,bar:false,delta:{better:'none'}}],emptyTitle:'No matching phrases',emptyText:'Clear the keyword filters or choose an earlier month.'},tableTab()]}
    };
  }
  function reviewSpec(input,items) {
    const all=items.flatMap(item=>item.reviews.rows.map(row=>({...row,name:item.location.title,locationName:item.location.name,accountName:item.location.accountName})));
    const filter={rating:$('gbpRating').value,reply:$('gbpReplyFilter').value,comment:$('gbpCommentFilter').value,text:$('gbpReviewText').value,dateField:$('gbpReviewDate').value};
    const everything=$('gbpReviewScope').value==='all',range=everything?null:items[0].ranges.current;
    let list=filterReviews(all,filter,range,input.timeZone);
    const age=$('gbpReviewAge').value;if(age!=='')list=list.filter(row=>!row.reviewReply?.comment&&(Date.now()-new Date(row.createTime))/86400000>=Number(age));
    const a=reviewSummary(list),compared=input.comparison!=='none'&&!!range&&age==='';
    const b=compared?reviewSummary(filterReviews(all,filter,items[0].ranges.previous,input.timeZone)):null;
    let total=0,weighted=0,weight=0;
    for(const item of items){const n=item.reviews.totalReviewCount;if(n!=null)total+=n;if(n>0&&item.reviews.averageRating!=null){weighted+=n*item.reviews.averageRating;weight+=n;}}
    state.rows=list.map(row=>({...row,rating:stars(row),reviewer:row.reviewer?.displayName||'Anonymous',reply:row.reviewReply?.comment||'',created:row.createTime,updated:row.updateTime}));
    setTable([['name','Location'],['rating','Stars','number'],['reviewer','Reviewer'],['comment','Review'],['reply','Reply'],['created','Created'],['updated','Updated']],['updated']);
    const rows=state.rows.map((row,index)=>({key:String(index),label:row.comment||'Rating only, no comment',sub:`${row.reviewer} · ${row.name}`,facet:row.rating?String(row.rating):'',values:{rating:row.rating,reply:row.reply?'Replied':'No reply',created:String(row.created||'').slice(0,10)},prev:null,facts:[['Your reply',row.reply]]}));
    const cols=[{key:'rating',label:'Stars',format:value=>`${value} ★`,sum:false,bar:false},{key:'reply',label:'Reply',text:true},{key:'created',label:'Date',text:true}];
    const tab=(key,label,set,extra)=>({key,label,heading:'Review',noun:'reviews',primary:'created',count:set.length,columns:cols,rows:set,action:inspectAction('Read and reply'),emptyTitle:'No matching reviews',emptyText:'Choose a longer date range or clear the filters.',...extra});
    const waiting=rows.filter(row=>row.values.reply==='No reply'),urgent=waiting.filter(row=>row.values.rating&&row.values.rating<=2).length;
    const average=value=>value==null?'—':value.toFixed(1);
    return {
      context:everything?'Every review Google currently returns':`${spanOf(range)}${b?`, compared with ${spanOf(items[0].ranges.previous)}`:''}`,
      insight:!a.count?{text:'No reviews matched this period and these filters.',tone:'neutral'}:{text:`${plural(a.count,'review')} averaging ${average(a.rating)} stars.${waiting.length?` ${format(waiting.length)} still ${waiting.length===1?'needs':'need'} a reply${urgent?`, ${urgent===waiting.length?'all':format(urgent)} of them 1 or 2 stars`:''}.`:' Every one has a reply.'}`,tone:urgent?'bad':waiting.length?'neutral':'good'},
      tiles:[{key:'count',label:'Reviews',value:format(a.count),delta:b?kit.change(a.count,b.count):null,was:b?format(b.count):'',colour:COLOUR},{key:'rating',label:'Average rating',value:average(a.rating),delta:b?kit.change(a.rating,b.rating,{type:'absolute'}):null,was:b?average(b.rating):'',colour:COLOUR},{key:'waiting',label:'Without a reply',value:format(waiting.length),sub:a.count?`${Math.round(waiting.length/a.count*100)}% of reviews`:'',colour:COLOUR},{key:'all',label:'All-time rating',value:average(weight?weighted/weight:null),sub:`${format(total)} reviews on Google`,colour:COLOUR}],
      split:{title:'Star ratings',note:'Select a rating to read those reviews.',tab:'reviews',parts:[...a.distribution].reverse().map(row=>({key:String(row.star),label:`${row.star} star${row.star===1?'':'s'}`,value:row.count,colour:STAR_COLOURS[row.star]}))},
      explorer:{tabs:[tab('reviews','Reviews',rows),tab('waiting','Needs a reply',waiting,{emptyTitle:'Every review has a reply',emptyText:'Nothing is waiting in this period.'}),tableTab()]}
    };
  }
  function contentSpec(input,items) {
    const type=$('gbpContentType').value,needle=$('gbpContentText').value.toLowerCase();
    state.rows=items.flatMap(item=>[...(item.content.posts||[]).map(post=>({name:item.location.title,locationName:item.location.name,kind:'Post',type:post.topicType,state:post.state||'',text:post.summary||'',date:post.createTime,link:post.searchUrl||post.callToAction?.url||'',raw:post})),...(item.content.media||[]).map(media=>({name:item.location.title,locationName:item.location.name,kind:'Media',type:media.locationAssociation?.category||media.mediaFormat,state:'',text:media.description||'',date:media.createTime,link:media.googleUrl||media.sourceUrl||'',raw:media}))]).filter(row=>(!type||row.kind===type)&&(!needle||`${row.text} ${row.type}`.toLowerCase().includes(needle))&&(!$('gbpContentState').value||row.state.toLowerCase().includes($('gbpContentState').value.toLowerCase())));
    if($('gbpContentDates').checked){const range=dates(input).current;state.rows=state.rows.filter(row=>row.date&&row.date.slice(0,10)>=range.startDate&&row.date.slice(0,10)<=range.endDate);}
    state.rows.sort((x,y)=>String(y.date||'').localeCompare(String(x.date||'')));
    setTable([['name','Location'],['kind','Kind'],['type','Type'],['state','Status'],['text','Description'],['date','Created'],['link','URL']]);
    const posts=state.rows.filter(row=>row.kind==='Post'),media=state.rows.filter(row=>row.kind==='Media'),newest=state.rows[0]?.date,newestPost=posts[0]?.date;
    const age=newestPost?Math.floor((Date.now()-new Date(newestPost))/86400000):null;
    const cards=state.rows.slice(0,state.cards||12);
    const card=(row,index)=>{
      const image=row.kind==='Media'&&/^https:\/\//.test(row.link||'')?row.link:'';
      return `<button type="button" class="gbp-card" data-gbp-inspect="${index}">`
        +(image?`<img class="gbp-card-shot" src="${e(image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:'')
        +`<span class="gbp-card-body"><span class="gbp-card-top"><b>${e(row.kind==='Media'?'Photo':'Post')}</b>${e(words(row.type))}${row.state?` · ${e(words(row.state))}`:''}</span><span class="gbp-card-text">${e(row.text||'No description')}</span><span class="gbp-card-foot">${e(row.name)} · ${e(row.date?day(row.date):'no date')}</span></span></button>`;
    };
    return {
      context:`Posts and photos Google currently returns for ${plural(items.length,'location')}`,
      notices:items.flatMap(item=>item.content.capabilities.filter(cap=>!cap.ok).map(cap=>`${item.location.title}, ${cap.key}: ${cap.error}`)),
      insight:{text:!state.rows.length?'No posts or photos matched these filters.':age==null?'No posts yet. A regular update keeps the profile active.':age<=0?'Your latest post went up today.':`Your latest post went up ${plural(age,'day')} ago.`,tone:age==null||age>30?'bad':'good'},
      tiles:[{key:'posts',label:'Posts',value:format(posts.length),colour:COLOUR},{key:'media',label:'Photos and videos',value:format(media.length),colour:COLOUR},{key:'newest',label:'Most recent',value:newest?day(newest):'—',colour:COLOUR}],
      explorer:{tabs:[{key:'cards',label:'Newest first',count:state.rows.length,controls:'',html:cards.length?`<div class="gbp-content-grid">${cards.map(card).join('')}</div>${cards.length<state.rows.length?`<div class="rk-foot"><span>${cards.length} of ${format(state.rows.length)}</span><button type="button" class="rk-link" data-gbp-more-cards>Show more</button></div>`:''}`:'<div class="rk-empty"><b>Nothing to show</b>Clear the filters, or add a post from a location’s profile.</div>'},
        {key:'places',label:'Locations',heading:'Location',noun:'locations',primary:'posts',count:items.length,colour:COLOUR,columns:[{key:'posts',label:'Posts',format:number},{key:'media',label:'Photos',format:number}],rows:items.map(item=>({key:item.location.name,label:item.location.title,sub:item.location.storeCode||'',prev:null,values:{posts:(item.content.posts||[]).length,media:(item.content.media||[]).length}})),action:inspectAction('Add a post or photo')},tableTab()]}
    };
  }
  const words=value=>{const text=String(value||'').replace(/_/g,' ').toLowerCase();return text.charAt(0).toUpperCase()+text.slice(1);};
  function render() {
    const input=state.input,key=input.report;
    let items=[...state.data];
    if(DAILY.includes(key)&&$('gbpThreshold').value!=='') {
      const metric=$('gbpThresholdMetric').value,threshold=Number($('gbpThreshold').value),op=$('gbpThresholdOp').value;
      items=items.filter(item=>{const n=periodTotals(item.current)[metric];return n!=null&&(op==='gte'?n>=threshold:n<=threshold);});
    }
    const loaded=state.data.length,asked=state.selectedCount||loaded,complete=!state.errors.length&&loaded===asked,name=GBP_REPORTS.find(([id])=>id===key)?.[1]||'Report';
    // Partial coverage is stated before any figure, because the totals leave locations out.
    const reasons=new Map();for(const item of state.errors)reasons.set(item.error,[...(reasons.get(item.error)||[]),item.location]);
    $('gbpNotice').innerHTML=complete||!loaded&&reasons.size<2?'':`<details class="gbp-coverage is-partial"${loaded?'':' open'}><summary><strong>${loaded} of ${asked} locations loaded</strong><span>${loaded?'The totals leave out the rest.':'No figures to show.'}</span></summary>${[...reasons].map(([reason,places])=>`<p><strong>${e(places.slice(0,3).join(', '))}${places.length>3?` and ${places.length-3} more`:''}</strong><br>${e(reason)}</p>`).join('')}</details>`;
    if(!items.length) {
      const blocked=state.errors[0];
      $('gbpReport').innerHTML=`<div class="rk"><div class="rk-empty"><b>${blocked?`${e(name)} could not be loaded`:'No locations matched'}</b>${blocked?`${e(blocked.error)}<br>If this mentions a disabled API, enable it in the Google Cloud project that owns your sign-in. If your account changed, reconnect Google in Settings.`:'The metric filter left no locations. Change it in Filters and select Update.'}<button type="button" class="rk-link" data-gbp-retry>Try again</button></div></div>`;
      return;
    }
    state.page=0;
    const spec=DAILY.includes(key)?dailySpec(input,items):key==='keywords'?keywordSpec(input,items):key==='reviews'?reviewSpec(input,items):contentSpec(input,items);
    kit.render($('gbpReport'),{id:`gbp-${key}`,file:`business-profile-${key}`,...spec,context:`${items.length===1?items[0].location.title:plural(items.length,'location')} · ${spec.context}`});
    $('gbpReport').querySelectorAll('img.gbp-card-shot').forEach(image=>image.addEventListener('error',()=>image.remove(),{once:true}));
    mountTable();
  }
  function preciseChange(a,b){const n=BigInt(a),p=BigInt(b);if(!p)return n?'New · no baseline':'No change';const basis=(n-p)*10000n/p,absolute=basis<0n?-basis:basis;return `${basis>0n?'+':basis<0n?'-':''}${absolute/100n}.${String(absolute%100n).padStart(2,'0')}%`;}
  function groupDaily(rows,grain) {
    if(grain==='daily')return rows;
    const groups=new Map();
    for(const row of rows){let key=row.date;if(grain==='monthly')key=key.slice(0,7);else if(grain==='weekday')key=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(row.date+'T00:00:00Z').getUTCDay()];else {const d=new Date(row.date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);key=d.toISOString().slice(0,10);}if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
    return [...groups].map(([date,values])=>({date,...totals(values)}));
  }
  function renderTable() {
    if(!$('gbpTable'))return;
    const visible=state.columns.filter(col=>state.visible.has(col.key));
    let rows=state.rows.map((row,index)=>({...row,__index:index})).filter(row=>!state.search||state.columns.some(col=>String(row[col.key]??'').toLowerCase().includes(state.search.toLowerCase())));
    if(state.sort){const {key,direction}=state.sort;rows.sort((a,b)=>{if(a[key]==null)return b[key]==null?0:1;if(b[key]==null)return -1;return direction*(typeof a[key]==='number'?a[key]-b[key]:String(a[key]).localeCompare(String(b[key]),undefined,{numeric:true}));});}
    const pages=Math.max(1,Math.ceil(rows.length/state.pageSize));state.page=Math.max(0,Math.min(state.page,pages-1));const slice=rows.slice(state.page*state.pageSize,(state.page+1)*state.pageSize);
    $('gbpTable').innerHTML=`<div class="gbp-table-wrap"><table><thead><tr>${visible.map(col=>`<th scope="col" aria-sort="${state.sort?.key===col.key?(state.sort.direction===1?'ascending':'descending'):'none'}"><button type="button" data-gbp-sort="${e(col.key)}">${e(col.label)} ${state.sort?.key===col.key?(state.sort.direction===1?'↑':'↓'):''}</button></th>`).join('')}<th scope="col">Details</th></tr></thead><tbody>${slice.map(row=>`<tr>${visible.map(col=>`<td class="${col.type==='number'?'gbp-number':''}">${e(col.type==='number'?format(row[col.key]):row[col.key]??'—')}</td>`).join('')}<td>${row.locationName?`<button class="gbp-detail-button" type="button" data-gbp-detail="${row.__index}">Open</button>`:'—'}</td></tr>`).join('')||`<tr><td colspan="${visible.length+1}">No matching rows.</td></tr>`}</tbody></table></div>`;
    $('gbpPageLabel').textContent=`${rows.length} rows · ${state.page+1}/${pages}`;$('gbpPrev').disabled=state.page===0;$('gbpNext').disabled=state.page===pages-1;
    document.querySelectorAll('[data-gbp-sort]').forEach(button=>button.onclick=()=>{state.sort={key:button.dataset.gbpSort,direction:state.sort?.key===button.dataset.gbpSort?-state.sort.direction:1};renderTable();});
    document.querySelectorAll('[data-gbp-detail]').forEach(button=>button.onclick=()=>inspect(state.rows[Number(button.dataset.gbpDetail)]));
  }
  const scroller=()=>$('panelGbp')?.closest('.content');
  function closeInspector(restore=true) {
    const target=$('gbpInspector');if(!target||state.writeBusy)return;
    const open=!target.hidden;
    target.hidden=true;target.innerHTML='';$('gbpResult').hidden=false;
    if(!open||!restore)return;
    scroller()?.scrollTo({top:state.returnTo?.top||0});
    if(state.returnTo?.focus?.isConnected)state.returnTo.focus.focus({preventScroll:true});
  }
  function inspect(row) {
    const item=state.data.find(item=>item.location.name===row.locationName),target=$('gbpInspector');if(!item)return;
    const location=item.audit?.profile||item.location;
    let html=`<div class="gbp-inspector-head"><button id="gbpCloseInspector" type="button" class="rk-link">← Back to report</button><h4>${e(location.title)}</h4></div>`;
    if(location.metadata?.mapsUri){try{const uri=new URL(location.metadata.mapsUri);if(uri.protocol==='https:')html+=`<p><a href="${e(uri.href)}" target="_blank" rel="noopener noreferrer">Open business listing in Google Maps ↗</a></p>`;}catch{}}
    if(row.reviewId){html+=`<p>${e(row.reviewer)} · ${row.rating??'No rating'} ★ · ${e(day(row.created))}</p><blockquote>${e(row.comment||'No written comment')}</blockquote>${row.reply?`<h5>Your reply</h5><blockquote>${e(row.reply)}</blockquote>`:''}<button id="gbpReply" type="button" class="btn-top">${row.reply?'Edit reply':'Write a reply'}</button>`;}
    else {
      html+=`<dl class="gbp-profile-list"><dt>Category</dt><dd>${e(location.categories?.primaryCategory?.displayName||'Unavailable')}</dd><dt>Website</dt><dd>${e(location.websiteUri||'Not supplied')}</dd><dt>Phone</dt><dd>${e(location.phoneNumbers?.primaryPhone||'Not supplied')}</dd><dt>Hours</dt><dd>${e(location.regularHours?.periods?.map(period=>`${period.openDay} ${period.openTime?.hours||0}:${String(period.openTime?.minutes||0).padStart(2,'0')} → ${period.closeDay} ${period.closeTime?.hours||0}:${String(period.closeTime?.minutes||0).padStart(2,'0')}`).join(' · ')||'Not supplied')}</dd><dt>Address / service area</dt><dd>${e(location.storefrontAddress?Object.values(location.storefrontAddress).flat().join(', '):JSON.stringify(location.serviceArea||{}))}</dd></dl>`;
      if(item.audit){
        const changed=(item.audit.googleChanges?.diffMask||'').split(',').filter(Boolean),get=(object,path)=>path.split('.').reduce((value,key)=>value?.[key],object),describe=value=>value==null?'Not supplied':typeof value==='object'?JSON.stringify(value):String(value);
        const standing=item.audit.verification;
        html+=`<ul class="gbp-checklist">${item.audit.checks.map(check=>`<li>${check.applicable?(check.present?'✓':'○'):'—'} ${e(check.label)} <small>${check.applicable?'':'Not applicable'}</small></li>`).join('')}</ul><h4>Merchant standing</h4><p>${e(standing?standing.hasVoiceOfMerchant?'Good standing':standing.verify?'Verification required':standing.waitForVoiceOfMerchant?'Under review':standing.resolveOwnershipConflict?'Ownership conflict':standing.complyWithGuidelines?.recommendationReason||'Action required':'Status unavailable')}</p><h4>Google changes</h4>${changed.length?`<div class="gbp-table-wrap"><table><thead><tr><th>Field</th><th>Current profile</th><th>Google version</th></tr></thead><tbody>${changed.map(path=>`<tr><td>${e(path)}</td><td>${e(describe(get(location,path)))}</td><td>${e(describe(get(item.audit.googleChanges.location,path)))}</td></tr>`).join('')}</tbody></table></div>`:'<p>No changed fields returned.</p>'}<details><summary>Attributes and access diagnostics</summary><pre>${e(JSON.stringify({attributes:item.audit.attributes,actionLinks:item.audit.actionLinks,capabilities:item.audit.capabilities},null,2))}</pre></details>`;
      }
      if(row.raw)html+=`<details><summary>Content details</summary><pre>${e(JSON.stringify(row.raw,null,2))}</pre></details>`;
      html+='<div class="gbp-actions"><button id="gbpNewPost" class="btn-top" type="button">Draft post</button><button id="gbpEditProfile" class="btn-top" type="button">Edit profile field</button><button id="gbpAddPhoto" class="btn-top" type="button">Add photo by URL</button></div>';
    }
    html+='<div id="gbpDraft"></div>';
    state.returnTo={top:scroller()?.scrollTop||0,focus:document.activeElement};
    target.innerHTML=html;target.hidden=false;$('gbpResult').hidden=true;
    if(typeof target.animate==='function'&&!calm())target.animate([{opacity:0,transform:'translateY(16px)'},{opacity:1,transform:'none'}],{duration:240,easing:ENTER,fill:'backwards'});
    $('gbpCloseInspector').onclick=()=>closeInspector();
    $('gbpReply')?.addEventListener('click',()=>draft(item,'reply',row));$('gbpNewPost')?.addEventListener('click',()=>draft(item,'post'));$('gbpEditProfile')?.addEventListener('click',()=>draft(item,'profile'));
    $('gbpAddPhoto')?.addEventListener('click',()=>draft(item,'media'));
    scroller()?.scrollTo({top:0});$('gbpCloseInspector').focus({preventScroll:true});
  }
  function draft(item,action,row={}) {
    if(state.writeBusy)return;
    const target=$('gbpDraft'),location=item.audit?.profile||item.location;
    target.innerHTML=`<h4>${action==='reply'?'Reply draft':action==='post'?'New update post':'Profile field edit'}</h4><p class="gbp-caption">Review the exact location and content before submitting. This changes your public business profile.</p>${action==='profile'?field('gbpEditField','Field',select('gbpEditField',[['websiteUri','Website URL'],['phoneNumbers.primaryPhone','Primary phone'],['profile.description','Description']])):''}${field('gbpDraftText',action==='reply'?'Reply':action==='post'?'Post text':'New value',`<textarea id="gbpDraftText" rows="5" maxlength="${action==='reply'?4096:action==='post'?1500:750}">${e(action==='reply'?row.reply||'':'')}</textarea>`)}${action==='post'?field('gbpPostUrl','Optional Learn more URL',input('gbpPostUrl','url'))+field('gbpPostLanguage','Language code',input('gbpPostLanguage','text','value="en" maxlength="10"')):''}<button id="gbpPreviewWrite" class="btn-top" type="button">Preview change</button><div id="gbpWritePreview"></div>`;
    if(action==='profile'){
      const update=()=>{$('gbpDraftText').value=$('gbpEditField').value==='websiteUri'?location.websiteUri||'':$('gbpEditField').value==='profile.description'?location.profile?.description||'':location.phoneNumbers?.primaryPhone||'';};$('gbpEditField').onchange=()=>{update();$('gbpWritePreview').innerHTML='';};update();
    }
    target.querySelectorAll('input,textarea').forEach(el=>el.addEventListener('input',()=>{$('gbpWritePreview').innerHTML='';}));
    if(action==='media'){
      target.querySelector('h4').textContent='Photo by public URL';
      const label=$('gbpDraftText').closest('label').querySelector('span');label.textContent='Public HTTPS image URL';
      $('gbpDraftText').rows=2;
      $('gbpDraftText').maxLength=2048;
      const field=document.createElement('label');field.className='gbp-field';field.innerHTML=`<span>Photo category</span>${select('gbpPhotoCategory',[['ADDITIONAL','Additional'],['EXTERIOR','Exterior'],['INTERIOR','Interior']])}`;
      target.insertBefore(field,$('gbpPreviewWrite'));
      $('gbpPhotoCategory').onchange=()=>{$('gbpWritePreview').innerHTML='';};
    }
    $('gbpPreviewWrite').onclick=()=>{
      const value=$('gbpDraftText').value.trim();if(!value){status('Enter the proposed content first.',true);return;}
      const payload={action,locationName:item.location.name,accountName:item.location.accountName,confirmed:true};
      payload.expectedEmail=getIdentity().split(':').slice(1).join(':');
      if(action==='reply')Object.assign(payload,{reviewId:row.reviewId,comment:value});
      if(action==='post')Object.assign(payload,{summary:value,url:$('gbpPostUrl').value.trim(),languageCode:$('gbpPostLanguage').value.trim()});
      if(action==='profile')Object.assign(payload,{field:$('gbpEditField').value,value});
      if(action==='media')Object.assign(payload,{sourceUrl:value,category:$('gbpPhotoCategory').value});
      const identity=getIdentity();
      $('gbpWritePreview').innerHTML=`<div class="gbp-write-preview"><strong>${e(item.location.title)} · ${e(action)}</strong><p>${action==='profile'?e(payload.field):action==='reply'?`Review by ${e(row.reviewer)} (${row.rating}★)`:e(payload.languageCode)}</p><blockquote>${e(value)}</blockquote>${payload.url?`<p>${e(payload.url)}</p>`:''}<label class="gbp-consent"><input id="gbpWriteConsent" type="checkbox"> I am authorized to publish this change for this location.</label><button id="gbpSubmitWrite" class="btn-top" type="button" disabled>Submit ${action==='reply'?'reply':action==='post'?'post':'profile change'}</button><p id="gbpWriteStatus" role="status"></p></div>`;
      $('gbpWriteConsent').onchange=event=>{$('gbpSubmitWrite').disabled=!event.target.checked;};
      if(action==='media')$('gbpSubmitWrite').textContent='Submit photo';
      $('gbpSubmitWrite').onclick=async()=>{
        if(state.writeBusy||identity!==getIdentity()||!$('gbpWriteConsent').checked)return;
        state.writeBusy=true;const submit=$('gbpSubmitWrite'),note=$('gbpWriteStatus');submit.disabled=true;
        target.querySelectorAll('input,textarea,select,button').forEach(el=>el.disabled=true);note.textContent='Submitting…';
        try {
          const accepted=await request('gbpWrite',payload);if(identity!==getIdentity())return;note.textContent='Google accepted the change. It can take a few minutes to appear on the profile.';state.stale=true;status('Google accepted the change. Run the report again to refresh results.');
          if(action==='profile'){if(item.audit)item.audit.profile=accepted;Object.assign(item.location,accepted);}
          if(action==='reply'){row.reply=value;row.reviewReply={comment:value};const original=item.reviews?.rows.find(review=>review.reviewId===row.reviewId);if(original)original.reviewReply={comment:value};render();}
        }catch(error){note.textContent=error.message;}
        finally{state.writeBusy=false;const close=$('gbpCloseInspector');if(close)close.disabled=false;}
      };
    };
  }
  function reset(){state.loadToken++;state.runToken++;state.discovery=null;state.loading=false;state.busy=false;state.data=[];state.rows=[];state.series=null;state.errors=[];state.selection.clear();state.restoredSelection=null;void clearRun();if(!$('gbpAccount'))return;setReport('overview');$('gbpAccount').innerHTML=option('','Reconnect Google to load');$('gbpLocations').innerHTML='';$('gbpSelectedChips').innerHTML='';$('gbpProgress').hidden=true;renderSelection();state.writeBusy=false;clearReport();status('Connect Google to load your locations.');buttons();}
  function clearReport(){$('gbpNotice').innerHTML='';$('gbpReport').innerHTML='';closeInspector(false);syncHint();}
  function applyClient(client){if(!$('gbpMappingNote'))return;
    // Another client's figures must not stay on screen.
    const cleared=state.data.length>0;
    const matches=!client?.gbpGoogleIdentity||client.gbpGoogleIdentity===getIdentity(),mapped=matches?client?.gbpLocationNames||[]:[],same=mapped.length===state.selection.size&&mapped.every(name=>state.selection.has(name));
    if(state.data.length&&(client?.id||null)!==state.clientId&&!same){state.runToken++;state.busy=false;state.data=[];state.rows=[];state.errors=[];state.stale=false;void clearRun();clearReport();}
    state.clientId=client?.id||null;
    // Same locations: the report on screen is still the right one.
    if(!same||!state.data.length)invalidate();
    fillLocations(mapped);
    if(cleared&&!state.data.length){
      const count=selected().length;status('');
      $('gbpReport').innerHTML=`<div class="rk"><div class="rk-empty"><b>${client?`${e(client.name)} is selected`:'No client selected'}</b>${count?`${plural(count,'location')} ready. Select Run to load the report.`:'Choose locations, then select Run.'}</div></div>`;
      syncHint();
    }$('gbpMappingNote').textContent=client?matches?`${client.name}: ${client.gbpLocationNames?.length||0} saved`:`${client.name} is saved with another Google account`:'Choose a client to save this selection.';}
  function mount() {
    const panel=$('panelGbp');if(!panel)return;
    panel.innerHTML=`<header class="ws-head">
      <h3>Business Profile</h3>
      <div class="ws-meta"><span id="gbpStatus" role="status" aria-live="polite">Loading your locations…</span></div>
      <div class="ws-actions">
        <button id="gbpCancel" class="ws-icon" type="button" hidden>Stop</button>
        <button id="gbpRefresh" class="ws-icon" type="button" title="Reload accounts and locations" aria-label="Reload accounts and locations"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 12h16M4 17h9"></path><path d="M17 15v5M14.5 17.5h5"></path></svg></button>
      </div>
    </header>
    <div class="ws-bar" role="group" aria-label="Business Profile settings">
      <div id="gbpRail" class="ws-rail" role="tablist" aria-label="Report">${GBP_REPORTS.map(([id,label])=>`<button type="button" role="tab" id="gbpTab-${id}" data-gbp-report="${e(id)}" aria-selected="${id==='overview'}" class="${id==='overview'?'is-active':''}">${e({keywords:'Keywords',content:'Posts & photos'}[id]||label)}</button>`).join('')}</div>
      <details class="ws-pop" id="gbpSetup">
        <summary class="ws-pill is-wide"><span>Locations</span><span class="ws-value" id="gbpSelectionLabel">Choose locations</span></summary>
        <div class="ws-pop__body">
          <div class="ws-fields">${field('gbpLocationSearch','Find a location',input('gbpLocationSearch','search','placeholder="Name or store code"'))}${field('gbpAccount','Account or group',select('gbpAccount',[['','All accounts']]))}</div>
          <div class="gbp-pick-head"><span id="gbpSelectionCount">0 selected</span><button id="gbpSelectAll" class="ws-link" type="button">Select all shown</button><button id="gbpSelectNone" class="ws-link" type="button">Clear</button></div>
          <div id="gbpLocations" class="gbp-location-list" role="group" aria-label="Locations"></div>
          <div id="gbpSelectedChips" class="gbp-chips" role="list" aria-label="Selected locations" aria-live="polite"></div>
          <div class="gbp-pick-foot"><span id="gbpMappingNote"></span><button id="gbpSaveMapping" class="ws-link" type="button">Save for this client</button></div>
        </div>
      </details>
      <span id="gbpDailyControls" class="gbp-inline">
        <label class="ws-pill" title="Date range">${select('gbpRange',[['30','Last 30 days'],['7','Last 7 days'],['90','Last 90 days'],['yesterday','Yesterday'],['this_month','This month, so far'],['last_month','Last month'],['year_to_date','Year to date'],['custom','Custom dates']])}</label>
        <label class="ws-pill"><span>Compare</span>${select('gbpCompare',[['none','Off'],['previous_period','Previous period'],['previous_year','Previous year'],['custom','Custom dates']])}</label>
      </span>
      <span id="gbpMonthControls" class="gbp-inline" hidden>
        <label class="ws-pill"><span>From</span>${input('gbpMonthStart','month')}</label>
        <label class="ws-pill"><span>To</span>${input('gbpMonthEnd','month')}</label>
        <label class="ws-pill"><span>Compare</span>${select('gbpMonthCompare',[['none','Off'],['previous','Months before'],['year','Previous year']])}</label>
      </span>
      <details class="ws-pop gbp-filters" id="gbpFilters">
        <summary class="ws-pill"><span class="ws-value">Filters</span><span id="gbpFilterCount" class="ws-count"></span></summary>
        <div class="ws-pop__body gbp-filter-groups">
          <div id="gbpGrain" class="ws-fields" hidden>${field('gbpGrainSelect','Group the table by',select('gbpGrainSelect',[['daily','Day'],['weekly','Week, starting Monday'],['monthly','Month'],['weekday','Weekday']]))}</div>
          <div id="gbpKeywordFilters" class="ws-fields" hidden>${field('gbpKeywordText','Keyword contains',input('gbpKeywordText'))}${field('gbpKeywordExclude','Keyword excludes',input('gbpKeywordExclude'))}${field('gbpKeywordType','Value type',select('gbpKeywordType',[['','Any'],['exact','Exact count'],['threshold','Too few to count']]))}${field('gbpBrandTerms','Your brand terms, separated by commas',input('gbpBrandTerms'))}${field('gbpBrandFilter','Brand or nonbrand',select('gbpBrandFilter',[['','All'],['Brand','Brand'],['Nonbrand','Nonbrand']]))}</div>
          <div id="gbpReviewFilters" class="ws-fields" hidden>${field('gbpReviewScope','Review dates',select('gbpReviewScope',[['period','Selected period'],['all','All reviews']]))}${field('gbpReviewDate','Date field',select('gbpReviewDate',[['created','Created'],['updated','Updated']]))}${field('gbpRating','Stars',select('gbpRating',[['','Any'],...Array.from({length:5},(_,i)=>[String(i+1),`${i+1} stars`])]))}${field('gbpReplyFilter','Reply',select('gbpReplyFilter',[['','Any'],['unreplied','No reply'],['replied','Replied']]))}${field('gbpCommentFilter','Written comment',select('gbpCommentFilter',[['','Any'],['with','With comment'],['without','Without comment']]))}${field('gbpReviewText','Review contains',input('gbpReviewText'))}${field('gbpReviewAge','Waiting for a reply, at least (days)',input('gbpReviewAge','number','min="0"'))}</div>
          <div id="gbpContentFilters" class="ws-fields" hidden>${field('gbpContentType','Kind',select('gbpContentType',[['','All'],['Post','Posts'],['Media','Photos and videos']]))}${field('gbpContentText','Text or type contains',input('gbpContentText'))}${field('gbpContentState','Status contains',input('gbpContentState'))}<label class="gbp-check"><input id="gbpContentDates" type="checkbox"> <span>Only created in the selected dates</span></label></div>
          <div id="gbpMetricFilters"><div class="ws-fields">${field('gbpThresholdMetric','Only locations where',select('gbpThresholdMetric',Object.entries(GBP_LABELS)))}${field('gbpThresholdOp','Is',select('gbpThresholdOp',[['gte','At least'],['lte','At most']]))}${field('gbpThreshold','Value',input('gbpThreshold','number','min="0" placeholder="Any"'))}</div><div id="gbpOptionalMetrics" class="gbp-checks"><label class="gbp-check"><input type="checkbox" value="BUSINESS_BOOKINGS"> <span>Include bookings</span></label><label class="gbp-check"><input type="checkbox" value="BUSINESS_FOOD_MENU_CLICKS"> <span>Include menu interactions</span></label></div></div>
          <h5>Narrow the location list</h5>
          <div class="ws-fields">${field('gbpCategory','Category contains',input('gbpCategory'))}${field('gbpRegion','Address contains',input('gbpRegion'))}${field('gbpLabel','Label contains',input('gbpLabel'))}${field('gbpOpen','Open status',select('gbpOpen',[['','Any'],['OPEN','Open'],['CLOSED_TEMPORARILY','Temporarily closed'],['CLOSED_PERMANENTLY','Permanently closed']]))}${field('gbpTimezone','Report timezone',input('gbpTimezone','text','placeholder="Asia/Kolkata"'))}</div>
        </div>
      </details>
      <button id="gbpRun" class="ws-run" type="button" disabled>Run</button>
      <div id="gbpCustomDates" class="ws-dates" hidden><div class="ws-fields">${field('gbpStart','Report from',input('gbpStart','date'))}${field('gbpEnd','Report to',input('gbpEnd','date'))}</div></div>
      <div id="gbpCustomCompare" class="ws-dates" hidden><div class="ws-fields">${field('gbpCompareStart','Compare from',input('gbpCompareStart','date'))}${field('gbpCompareEnd','Compare to',input('gbpCompareEnd','date'))}</div></div>
    </div>
    <div id="gbpProgress" class="gbp-progress" hidden><div class="gbp-progress-bar" role="progressbar" aria-label="Report progress" aria-valuemin="0" aria-valuenow="0" aria-valuemax="0"><span id="gbpProgressFill"></span></div><p id="gbpProgressText"></p></div>
    <div id="gbpHint" class="ws-line"><span id="gbpPeriodNote"></span><span id="gbpDataNote"></span></div>
    <div id="gbpResult"><div id="gbpNotice"></div><div id="gbpReport"></div></div>
    <section id="gbpInspector" class="gbp-inspector" aria-label="Location details and actions" hidden></section>`;
    $('gbpTimezone').value=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
    const d=new Date();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-1);$('gbpMonthStart').value=$('gbpMonthEnd').value=d.toISOString().slice(0,7);
    $('gbpRefresh').onclick=()=>load(true);$('gbpRun').onclick=run;$('gbpCancel').onclick=()=>{state.runToken++;state.busy=false;buttons();$('gbpProgress').hidden=true;status('Stopped.');};
    $('gbpSelectAll').onclick=()=>{fillLocations([...new Set([...selected(),...(state.discovery?.locations||[]).filter(filterLocations).map(location=>location.name)])]);invalidate();};$('gbpSelectNone').onclick=()=>{fillLocations([]);invalidate();};
    // These only narrow the list of locations on offer. The selection, and so the
    // report, is untouched: a running report carries on.
    const listOnly=['gbpAccount','gbpLocationSearch','gbpCategory','gbpRegion','gbpLabel','gbpOpen'];
    let listTimer=0;
    for(const id of listOnly)$(id).addEventListener(id==='gbpLocationSearch'?'input':'change',()=>{clearTimeout(listTimer);listTimer=setTimeout(()=>{fillLocations();filterCount();},id==='gbpLocationSearch'?120:0);});
    panel.querySelectorAll('input,select').forEach(el=>{if(!listOnly.includes(el.id))el.addEventListener('change',()=>{invalidate();modes();renderSelection();periodNote();filterCount();});});
    panel.querySelectorAll('[data-gbp-report]').forEach(tab=>{tab.onclick=()=>{setReport(tab.dataset.gbpReport);invalidate();periodNote();filterCount();};});
    panel.addEventListener('click',event=>{
      const target=event.target.closest('button');if(!target)return;
      const key=target.dataset.gbpInspect;
      if(key!==undefined)inspect(key.startsWith('locations/')?{locationName:key}:state.rows[Number(key)]);
      else if(target.dataset.gbpMoreCards!==undefined){state.cards+=24;render();}
      else if(target.dataset.gbpRetry!==undefined)void run();
      else if(target.dataset.gbpReload!==undefined)void load(true);
    });
    $('gbpSaveMapping').onclick=async()=>{const client=getClient();if(!client){status('Select a saved client before mapping locations.',true);return;}const event=new CustomEvent('gbp-map-client',{detail:{clientId:client.id,names:selected()}});document.dispatchEvent(event);};
    setReport('overview');buttons();applyClient(getClient());periodNote();filterCount();
  }
  return {mount,load,run,reset,applyClient,selected,state};
}
