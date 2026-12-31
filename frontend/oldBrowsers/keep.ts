import { FOLDER, LAST_OLD, LOWEST } from "./versions";

/**
 * Two small scripts inside the pages themselves, for browsers up to LAST_OLD only. Newer ones leave at the first line.
 * Written in old JavaScript: they must run where nothing else does.
 *
 * A phone keeps every CSS and JavaScript file for a year. One that opened dYna before there was a second version for old
 * browsers keeps the first one, and never asks again. KEPT looks at what the phone keeps and brings the right files once.
 */
const START = `var m=/Chrome\\/(\\d+)/.exec(navigator.userAgent),v=m?+m[1]:0;if(!v||v>${LAST_OLD})return;`;

export const KEPT = `(function(w,d){${START}
if(v<${LOWEST}){var s=d.createElement("script");s.src="/${FOLDER}/please-update.js?"+Date.now();d.head.appendChild(s);return}
if(!w.fetch)return;
var K="dyna-files",T="dyna-files-tries",ALL="dyna-files-all",R="/_next/static/";
function get(o,k){try{return w[o].getItem(k)}catch(e){return null}}
function set(o,k,x){try{w[o].setItem(k,x);return true}catch(e){return false}}
w.dynaFilesBusy=true;
var all=get("sessionStorage",ALL)==="1";if(all)set("sessionStorage",ALL,"");
function end(){w.dynaFilesBusy=false}
fetch("/${FOLDER}/list.json",{cache:"no-store"}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(list){
if(!all&&get("localStorage",K)===list.id)return end();
var names=Object.keys(list.files),left=names.length,wrong=0,failed=0,next=0;
function right(name,r){return r.text().then(function(t){return t.slice(0,60).indexOf(list.files[name])>=0})}
function one(){
if(next>=names.length)return;
var name=names[next++],url=R+encodeURI(name);
fetch(url,{cache:"only-if-cached",mode:"same-origin"}).then(function(r){return r.ok?!all&&right(name,r):true},function(){return true}).then(function(ok){
if(ok)return;
return fetch(url,{cache:"reload"}).then(function(r){return right(name,r)}).then(function(good){if(good)wrong++;else failed++})
}).catch(function(){failed++}).then(function(){left--;if(left===0)done();else one()})}
function done(){
if(!failed)set("localStorage",K,list.id);
var tries=all?0:+(get("sessionStorage",T)||0);
if(wrong&&tries<2&&set("sessionStorage",T,String(tries+1)))w.location.reload();else end()}
for(var i=0;i<6;i++)one()
}).catch(end)
})(window,document);`;

/** The opening of the app never holds an old phone: it looks right without the CSS, and it ends also when the scripts do not run. */
export const OPENING = `(function(w,d){${START}
var main=d.querySelector(".app-open");if(!main)return;
var light=d.documentElement.getAttribute("data-theme")==="light",ink=light?"#191919":"#f0efec",page=light?"#ffffff":"#0b0b0b",soft=light?"#5f5e5a":"#a3a29d";
if(getComputedStyle(main).display!=="flex"){var s=d.createElement("style");s.textContent="body{margin:0}.app-open{position:fixed;top:0;left:0;right:0;bottom:0;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:sans-serif;background:"+page+";color:"+ink+"}.app-open h1{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}.app-open p{margin:16px 0 0;font-size:47px;line-height:1}";d.head.appendChild(s)}
if(v<${LOWEST})return;
var asked=Date.now(),loaded=0;
if(d.readyState==="complete")loaded=asked;else w.addEventListener("load",function(){loaded=Date.now()});
var timer=setInterval(function(){
if(w.location.pathname!=="/start"){clearInterval(timer);return}
var now=Date.now();
if((w.dynaFilesBusy||!loaded||now-loaded<10000)&&now-asked<60000)return;
clearInterval(timer);
var alive=false,k;for(k in main)if(k.indexOf("__react")===0)alive=true;
if(alive){w.location.replace("/new");return}
function anew(){try{w.sessionStorage.setItem("dyna-files-all","1");w.location.reload();return true}catch(e){return false}}
/* a kept file can also be damaged: bring all of them once, then say it */
try{if(!w.sessionStorage.getItem("dyna-anew")){w.sessionStorage.setItem("dyna-anew","1");if(anew())return}}catch(e){}
var box=d.createElement("div");box.setAttribute("role","alert");
box.style.cssText="position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483646;overflow:auto;padding:72px 24px 40px;background:"+page+";color:"+ink+";font:16px/1.5 sans-serif;text-align:center";
box.innerHTML='<p style="margin:0 0 10px;font-size:22px;font-weight:bold">dYna could not open</p><p style="margin:0 0 10px">Check your internet, then try again.</p><p style="margin:0 0 10px;color:'+soft+'">Internet dekhen, phir dobara try karen.</p><p style="margin:26px 0"><button type="button" style="padding:13px 34px;border:0;border-radius:25px;background:'+ink+';color:'+page+';font:bold 16px sans-serif">Try again</button></p><p style="margin:0;font-size:13px;color:'+soft+'">Browser '+(/Chrome\\/([\\d.]+)/.exec(navigator.userAgent)||[])[1]+'</p>';
box.querySelector("button").onclick=function(){if(!anew())w.location.reload()};
d.body.appendChild(box)},500)
})(window,document);`;
