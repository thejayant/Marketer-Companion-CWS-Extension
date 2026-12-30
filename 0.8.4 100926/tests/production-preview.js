// Full popup.js initialization/navigation smoke test with Chrome API stubs.
import {api,account,customerId,setPreset} from './ads-fixture.js';
import {gbpApi,gbpWrites} from './gbp-fixture.js';
import {gate,net} from './reporting-fixture.js';
import {createCallAudio} from '../call-audio.js';
const listeners=[];
// Stands in for the offscreen document.
const callAudio=createCallAudio({load:async call=>{const reply=await chrome.runtime.sendMessage({type:'callrailRecording',accountId:call.accountId,callId:call.id});if(!reply.ok)throw new Error(reply.error);return reply.data.url;},announce:state=>listeners.forEach(listener=>listener({type:'callAudioState',state}))});
// chrome.storage.session survives a reload in the real extension while the browser
// session lasts, so back it with sessionStorage here to exercise restore paths.
const persist=()=>{try{window.sessionStorage.setItem('preview:session',JSON.stringify(stores.session));}catch{}};
const stores={local:{},session:(()=>{try{return JSON.parse(window.sessionStorage.getItem('preview:session')||'{}');}catch{return {};}})()};
const store=name=>({get:async(keys,callback)=>{const value=!keys?{...stores[name]}:typeof keys==='string'?{[keys]:stores[name][keys]}:Array.isArray(keys)?Object.fromEntries(keys.map(key=>[key,stores[name][key]])):{...keys,...stores[name]};callback?.(value);return value;},set:async(values,callback)=>{Object.assign(stores[name],values);if(name==='session')persist();callback?.();},remove:async(keys,callback)=>{for(const key of [].concat(keys))delete stores[name][key];if(name==='session')persist();callback?.();}});
let managerId='',google=new URLSearchParams(location.search).get('google')||'one';
window.chrome={runtime:{id:'preview',getManifest:()=>({version:'0.8.4',version_name:'0.8.4 - reporting preview'}),getURL:path=>'/'+path,onMessage:{addListener:listener=>listeners.push(listener)},sendMessage:async msg=>{
  if(msg.target==='call-audio')return callAudio.command(msg);
  if(msg.type==='callAudioOpen')return {ok:true};
  const answered=await gate(msg);if(answered)return answered;
  if(msg.type==='gbpDiscover')return {ok:true,data:await gbpApi.discover()};
  if(msg.type==='gbpRunLocation')return {ok:true,data:await gbpApi.run(msg)};
  if(msg.type==='gbpWrite')return {ok:true,data:await gbpApi.write(msg)};
  if(msg.type==='googleAdsListCustomers')return {ok:true,data:{customers:[{customerId,descriptiveName:account.descriptiveName,currencyCode:account.currencyCode,timeZone:account.timeZone,manager:false}],warning:''}};
  if(msg.type==='googleAdsGetOptions')return {ok:true,data:await api.options(msg)};
  if(msg.type==='googleAdsRunPreset'){setPreset(msg.preset);const data=await api.run(msg);window.preview.last=data;return {ok:true,data};}
  if(msg.type==='googleAdsSetConfig')managerId=msg.loginCustomerId.replace(/\D/g,'');
  if(msg.type==='googleAdsGetConfig'||msg.type==='googleAdsSetConfig')return {ok:true,data:{loginCustomerId:managerId}};
  const second='agency@example.com';
  if(msg.type==='authSelectAccount')google='second';
  if(msg.type==='useChromeGoogleAccount'||msg.type==='connectGoogle')google=google==='none'?'one':'two';
  if(msg.type==='logout')google='none';
  if(msg.type==='authRemoveAccount')google='one';
  if(['getAccount','useChromeGoogleAccount','connectGoogle'].includes(msg.type))return google==='none'?{ok:true,webAvailable:true}:{ok:true,webAvailable:true,account:google==='second'?{email:second,provider:'web'}:{email:'preview@example.com',provider:'chrome'}};
  if(msg.type==='authListAccounts')return {ok:true,data:google==='none'?{accounts:[],activeEmail:''}:{provider:google==='second'?'web':'chrome',chromeAccount:{email:'preview@example.com'},accounts:google==='one'?[]:[{email:second,active:google==='second'}],activeEmail:google==='second'?second:'preview@example.com'}};
  if(msg.type==='consumeAuthEvent')return {ok:true,data:null};
  return {ok:true,data:[],accounts:[]};
}},storage:{local:store('local'),session:store('session'),onChanged:{addListener:()=>{}}},tabs:{query:async()=>[{id:1,windowId:1,url:'https://example.com'}],create:async()=>{}},sidePanel:{open:async()=>{}},scripting:{executeScript:async({func,args=[]})=>func?[{result:await func(...args)}]:[]}};
if(!new URLSearchParams(location.search).has('nokey'))stores.session.callrailApiKey??='preview-key';
const query=new URLSearchParams(location.search);
if(query.has('latency'))net.latency=Number(query.get('latency'));
window.preview={last:null,gbpWrites,net,stores};
// The page scans read this document, so give them some markup to find.
document.head.insertAdjacentHTML('beforeend',`<script type="application/ld+json">${JSON.stringify([{'@context':'https://schema.org','@type':'Organization',name:'Acme',url:'https://example.com'},{'@context':'https://schema.org','@type':'Product',name:'Sample product',offers:{'@type':'Offer',price:'19.00',priceCurrency:'USD'}}])}<\/script>`);
await import('../popup.js');
