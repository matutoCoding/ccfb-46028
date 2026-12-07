(function(){const t=document.createElement("link").relList;if(t&&t.supports&&t.supports("modulepreload"))return;for(const n of document.querySelectorAll('link[rel="modulepreload"]'))i(n);new MutationObserver(n=>{for(const s of n)if(s.type==="childList")for(const o of s.addedNodes)o.tagName==="LINK"&&o.rel==="modulepreload"&&i(o)}).observe(document,{childList:!0,subtree:!0});function a(n){const s={};return n.integrity&&(s.integrity=n.integrity),n.referrerPolicy&&(s.referrerPolicy=n.referrerPolicy),n.crossOrigin==="use-credentials"?s.credentials="include":n.crossOrigin==="anonymous"?s.credentials="omit":s.credentials="same-origin",s}function i(n){if(n.ep)return;n.ep=!0;const s=a(n);fetch(n.href,s)}})();const Qt=[{id:"gas-ng-12t",name:"天然气 12T",calorificValue:36,relativeDensity:.62,pressure:2e3,nozzleDischarge:.88,stoichAir:9.6,laminarSpeedBase:.38,yellowProne:.38,note:"甲烷为主，华白数约 50.7，额定压力 2.0 kPa"},{id:"gas-lpg-20y",name:"液化石油气 20Y",calorificValue:96,relativeDensity:1.82,pressure:2800,nozzleDischarge:.86,stoichAir:26.4,laminarSpeedBase:.44,yellowProne:.82,note:"丙烷/丁烷混合气，额定压力 2.8 kPa，黄焰倾向高"}],te=[{id:"burner-std-130",name:"标准双环炉头 130mm",outerDiameter:130,nozzleDiameter:1.32,ratedLoad:4.2,note:"家用主灶通用结构，黄铜火盖",rings:[{id:"ring-outer",name:"外环",radius:52,portDiameter:1.5,portSpacing:5.2,tilt:12,portCount:0,enabled:!0},{id:"ring-inner",name:"内环",radius:22,portDiameter:1.3,portSpacing:4.4,tilt:0,portCount:0,enabled:!0}]},{id:"burner-power-150",name:"大火力三环炉头 150mm",outerDiameter:150,nozzleDiameter:1.55,ratedLoad:5,note:"爆炒灶，三环独立供气质流强化",rings:[{id:"ring-outer",name:"外环",radius:62,portDiameter:1.6,portSpacing:5,tilt:15,portCount:0,enabled:!0},{id:"ring-mid",name:"中环",radius:38,portDiameter:1.4,portSpacing:4.6,tilt:6,portCount:0,enabled:!0},{id:"ring-inner",name:"内环",radius:16,portDiameter:1.2,portSpacing:4,tilt:0,portCount:0,enabled:!0}]},{id:"burner-mini-90",name:"小型单环炉头 90mm",outerDiameter:90,nozzleDiameter:.95,ratedLoad:2.2,note:"奶锅/保温灶，单环小火",rings:[{id:"ring-main",name:"主火环",radius:34,portDiameter:1.25,portSpacing:4.2,tilt:8,portCount:0,enabled:!0}]}],xe="gas-stove-flame-sim",we=1,W="burners",j="gases",rt="experiments";let pt=null;function Bt(){return pt||(pt=new Promise((e,t)=>{const a=indexedDB.open(xe,we);a.onupgradeneeded=()=>{const i=a.result;if(i.objectStoreNames.contains(W)||i.createObjectStore(W,{keyPath:"id"}),i.objectStoreNames.contains(j)||i.createObjectStore(j,{keyPath:"id"}),!i.objectStoreNames.contains(rt)){const n=i.createObjectStore(rt,{keyPath:"id"});n.createIndex("createdAt","createdAt"),n.createIndex("burnerId","params.burnerId")}},a.onsuccess=()=>e(a.result),a.onerror=()=>t(a.error)}),pt)}function B(e,t,a){return Bt().then(i=>new Promise((n,s)=>{const o=i.transaction(e,t),c=a(o.objectStore(e));c.onsuccess=()=>n(c.result),c.onerror=()=>s(c.error)}))}function Wt(e,t){return Bt().then(a=>new Promise((i,n)=>{const s=a.transaction(e,"readwrite"),o=s.objectStore(e);for(const c of t)o.put(c);s.oncomplete=()=>i(),s.onerror=()=>n(s.error)}))}async function Se(){const e=await Bt();await new Promise((t,a)=>{const i=e.transaction([W,j],"readwrite"),n=i.objectStore(W),s=i.objectStore(j),o=n.count(),c=s.count();i.oncomplete=()=>{const d=[];o.result===0&&d.push(Wt(W,te)),c.result===0&&d.push(Wt(j,Qt)),Promise.all(d).then(()=>t(),a)},i.onerror=()=>a(i.error)})}const st={list:async()=>{const e=await B(W,"readonly",a=>a.getAll()),t=te.map(a=>a.id);return e.sort((a,i)=>xt(t,a.id)-xt(t,i.id))},get:e=>B(W,"readonly",t=>t.get(e)),save:e=>B(W,"readwrite",t=>t.put(e)).then(()=>e),remove:e=>B(W,"readwrite",t=>t.delete(e))},ot={list:async()=>{const e=await B(j,"readonly",a=>a.getAll()),t=Qt.map(a=>a.id);return e.sort((a,i)=>xt(t,a.id)-xt(t,i.id))},get:e=>B(j,"readonly",t=>t.get(e)),save:e=>B(j,"readwrite",t=>t.put(e)).then(()=>e),remove:e=>B(j,"readwrite",t=>t.delete(e))};function xt(e,t){const a=e.indexOf(t);return a===-1?Number.MAX_SAFE_INTEGER:a}const V={list:async()=>(await B(rt,"readonly",t=>t.getAll())).sort((t,a)=>a.createdAt-t.createdAt),get:e=>B(rt,"readonly",t=>t.get(e)),save:e=>B(rt,"readwrite",t=>t.put(e)).then(()=>e),remove:e=>B(rt,"readwrite",t=>t.delete(e)),export:async(e=!0)=>{const t=await V.list(),a=e?t:t.map(({photo:i,...n})=>i?{...n,photo:{dataUrl:"",note:i.note}}:n);return JSON.stringify({exportedAt:new Date().toISOString(),records:a},null,2)}},N=(e,t,a)=>Math.min(a,Math.max(t,e)),bt=e=>e/1e3;function ee(e){let t=2166136261;for(let a=0;a<e.length;a++)t^=e.charCodeAt(a),t=Math.imul(t,16777619)>>>0;return t>>>0}function at(e){if(e===null||typeof e!="object")return JSON.stringify(e);if(Array.isArray(e))return`[${e.map(at).join(",")}]`;const t=e;return`{${Object.keys(t).sort().map(i=>`${JSON.stringify(i)}:${at(t[i])}`).join(",")}}`}const $e=1.293,re=60,Me=273.15+15,Dt=.75,Lt=9,Ee=.4,et=64,jt={"normal-blue":0,yellow:1,lift:2,flashback:3};function J(e){return e.portCount>0?Math.max(1,Math.round(e.portCount)):e.portSpacing>0?Math.max(1,Math.round(2*Math.PI*e.radius/e.portSpacing)):Math.max(6,Math.round(2*Math.PI*e.radius/Math.max(2,e.portDiameter*2.2)))}function St(e){return J(e)*(Math.PI*e.portDiameter*e.portDiameter)/4}function Fe(e){return e.layout.rings.filter(t=>t.enabled&&J(t)>0)}function Ae(e,t){const a=1-.35*N(Math.abs(t-.9)/.9,0,1),i=1+.0016*re;return e.laminarSpeedBase*a*i}function Pe(e,t){switch(e){case"flashback":return{r:.95,g:.25,b:.12,label:"回火（火焰缩回火孔内部）"};case"lift":return{r:.55,g:.62,b:1,label:"离焰（火焰根部脱离火孔，趋于吹脱）"};case"yellow":return{r:1,g:.72,b:.18,label:"黄焰（不完全燃烧，碳烟炽光）"};case"normal-blue":return t<.7?{r:.2,g:.45,b:1,label:"正常蓝焰（富燃，内锥清晰）"}:{r:.35,g:.7,b:1,label:"正常蓝焰（充分预混）"}}}function zt(e,t,a){const i=ee(at(a)),n=Fe(a),s=N(a.primaryAirRatio,.2,1.6),o=Math.PI*bt(e.nozzleDiameter)**2/4,c=$e*t.relativeDensity,d=t.nozzleDischarge*o*Math.sqrt(2*a.supplyPressure/c)*3600,l=d*t.calorificValue/3.6,f=d*t.stoichAir*s*Ee,u=1+re/Me,y=(d+f)*u,m=n.map(St),p=m.reduce((F,I)=>F+I,0),h=Ae(t,s),w=n.map((F,I)=>{const fe=J(F),ge=p>0?m[I]/p:0,be=y*ge/3600,qt=m[I]*1e-6,Pt=qt>0?be/qt:0,ut=h>0?Pt/h:1/0;let mt="normal-blue";Pt>0&&ut<Dt?mt="flashback":ut>Lt?mt="lift":t.yellowProne/.45*(N(.78-s,0,.58)/.35)*N(F.portDiameter/1.4,.4,2.4)>1&&(mt="yellow");const ye=F.tilt*Math.PI/180,ve=h>0?F.portDiameter*ut/(2*Math.cos(ye)):0;return{ringId:F.id,ringName:F.name,portCount:fe,totalArea:m[I],exitVelocity:Pt,laminarSpeed:h,velocityRatio:ut,regime:mt,innerConeHeight:ve}}),P=w.map(F=>F.velocityRatio),z=w.reduce((F,I)=>Math.max(F,I.exitVelocity),0),q=P.reduce((F,I)=>Math.max(F,I),0),x=P.filter(F=>F>0).reduce((F,I)=>Math.min(F,I),1/0),R=q/Lt,S=Number.isFinite(x)?Dt/x:0,b=w.reduce((F,I)=>jt[I.regime]>jt[F]?I.regime:F,"normal-blue"),D=t.yellowProne/.45*(N(.78-s,0,.58)/.35)*N(n.reduce((F,I)=>F+I.portDiameter,0)/Math.max(1,n.length)/1.4,.4,2.4),T=22*Math.sqrt(Math.max(.1,l)),O=1+.9*N((.8-s)/.8,-.5,1.2);let C=T*O;b==="yellow"&&(C*=1.35),b==="lift"&&(C*=.75),b==="flashback"&&(C*=.35),C=N(C,4,220);const M=N(a.windSpeed,0,3),tt=M>0?Math.atan(.55*M/Math.max(.4,z)):0,dt=C*Math.sin(tt),{heatProfile:le,avgHeatFlux:ce,peakHeatFlux:de,thermalEfficiency:ue,absorbedPower:me}=Ce(a,n,w,l,b),pe=Pe(b,s),he=ke(b,R,S,D,z,h);return{paramsHash:i,gasFlow:d,actualLoad:l,primaryAirFlow:f,mixtureFlow:y,regime:b,metrics:{liftIndex:R,flashbackIndex:S,yellowIndex:D},flameHeight:C,flameTilt:dt,color:pe,rings:w,heatProfile:le,avgHeatFlux:ce,peakHeatFlux:de,thermalEfficiency:ue,absorbedPower:me,verdict:he}}function Ce(e,t,a,i,n){const s=bt(e.potDiameter)/2;if(!(e.potHeight>0&&s>0))return{heatProfile:new Array(et).fill(0),avgHeatFlux:0,peakHeatFlux:0,thermalEfficiency:0,absorbedPower:0};const c={"normal-blue":1,yellow:.82,lift:.6,flashback:.45},d=22*Math.sqrt(Math.max(.1,i)),l=N(1-Math.abs(e.potHeight-d*.9)/(d*1.4),.35,1),f=1-.12*N(e.windSpeed/3,0,1),u=N(.62*c[n]*l*f,.05,.8),y=i*u,m=a.reduce((x,R)=>x+R.totalArea,0)||1,p=t.map((x,R)=>{const S=y*(a[R].totalArea/m),b=bt(x.radius),D=bt(6+e.potHeight*.18+x.portDiameter*.8);return{powerKw:S,meanR:b,sigma:D}}),h=[];let w=0;for(let x=0;x<et;x++){const R=s*(x/(et-1));let S=0;for(const b of p){const D=2*Math.PI*Math.max(b.meanR,.005),T=1/(2*Math.PI*D*b.sigma),O=(R-b.meanR)**2;S+=b.powerKw*T*Math.exp(-O/(2*b.sigma*b.sigma))}h.push(S),w=Math.max(w,S)}let P=0,z=0;for(let x=0;x<et;x++){const R=s*x/et,S=s*(x+1)/et,b=Math.PI*(S*S-R*R);P+=h[x]*b,z+=b}const q=z>0?P/z:0;return{heatProfile:h,avgHeatFlux:q,peakHeatFlux:w,thermalEfficiency:u,absorbedPower:y}}function ke(e,t,a,i,n,s){const o=[];switch(e){case"flashback":o.push(`【回火】火孔流速 ${n.toFixed(2)} m/s 与燃烧速度 ${s.toFixed(2)} m/s 之比低于回火界限 ${Dt}，火焰传播速度超过出口流速，火焰将缩回火孔内部燃烧，有烧损引射器风险。`),o.push("建议：减小火孔孔径（提高出口流速）、降低一次空气比或更换燃烧速度更低的气源方案。");break;case"lift":o.push(`【离焰】离焰指数 ${t.toFixed(2)} > 1，火孔流速超过燃烧速度的 ${Lt} 倍界限，火焰根部脱离火孔，继续提负荷将吹脱熄火。`),o.push("建议：增大火孔孔径或孔数（降低出口流速）、校核供气压力匹配性，必要时加稳焰结构。");break;case"yellow":o.push(`【黄焰】黄焰指数 ${i.toFixed(2)} > 1，一次空气不足/孔径偏大，碳氢化合物裂解产生碳烟，CO 排放升高且锅底积碳。`),o.push("建议：开大一次空气风门提高 α、缩小火孔孔径或减少孔数。");break;default:o.push(`【正常蓝焰】离焰指数 ${t.toFixed(2)}、回火指数 ${a.toFixed(2)}、黄焰指数 ${i.toFixed(2)} 均在安全区内，预混充分。`),o.push("可继续评估锅底热流均匀性与热效率。")}return o.join(`
`)}function Ie(e,t,a,i=3){const n=[],s=zt(e,t,a);for(let o=0;o<i;o++){const c=zt(e,t,a);if(n.push(ee(at(c))),o===0)continue;const d=Object.keys(c);for(const l of d)if(at(c[l])!==at(s[l]))return{passed:!1,hashes:n,mismatchField:l}}return{passed:!0,hashes:n}}const $={burners:[],gases:[],records:[],selectedBurnerId:"",selectedGasId:"",params:null,lastResult:null},Re=new Set;function A(){return $}function _(){for(const e of Re)e($)}async function ae(){const[e,t,a]=await Promise.all([st.list(),ot.list(),V.list()]);$.burners=e,$.gases=t,$.records=a,$.selectedBurnerId=e[0]?.id??"",$.selectedGasId=t[0]?.id??"",_()}function Yt(e){$.selectedBurnerId=e,_()}function Xt(e){$.selectedGasId=e,_()}async function wt(e){await st.save(e),$.burners=await st.list(),_()}async function De(e){await st.remove(e),$.burners=await st.list(),$.selectedBurnerId===e&&($.selectedBurnerId=$.burners[0]?.id??""),_()}async function ne(e){await ot.save(e),$.gases=await ot.list(),_()}async function Le(e){await ot.remove(e),$.gases=await ot.list(),$.selectedGasId===e&&($.selectedGasId=$.gases[0]?.id??""),_()}function $t(e){const t=$.burners.find(n=>n.id===e.burnerId),a=$.gases.find(n=>n.id===e.gasId);if(!t||!a)throw new Error("炉头或气源不存在，无法仿真");const i=zt(t,a,e);return $.params=e,$.lastResult=i,_(),i}async function yt(e){await V.save(e),$.records=await V.list(),_()}async function ze(e){await V.remove(e),$.records=await V.list(),_()}const He=["burners","gases","layout","sim","heat","compare","records"];function Ot(){const e=location.hash.replace(/^#\/?/,"");return He.includes(e)?e:"sim"}function Mt(e){Ot()!==e&&(location.hash=`#/${e}`)}function Ue(e){const t=()=>e(Ot());return window.addEventListener("hashchange",t),()=>window.removeEventListener("hashchange",t)}function r(e,t={},...a){const i=document.createElement(e);for(const[n,s]of Object.entries(t))s==null||s===!1||(n.startsWith("on")&&typeof s=="function"?i.addEventListener(n.slice(2).toLowerCase(),s):n==="class"?i.className=String(s):i.setAttribute(n,String(s)));for(const n of a)n==null||n===!1||i.append(n instanceof Node?n:document.createTextNode(String(n)));return i}function H(e){e.replaceChildren()}function g(e,t,a){return r("label",{class:"field-row"},r("span",{class:"field-label"},e),t,a?r("small",{class:"field-hint"},a):"")}function E(e,t,a,i,n){const s=r("input",{type:"number",value:String(e),step:String(t),min:String(a),max:String(i)});return s.addEventListener("input",()=>{const o=parseFloat(s.value);Number.isNaN(o)||n(o)}),s}function K(e,t,a,i,n){const s=r("input",{type:"range",min:String(t),max:String(a),step:String(i),value:String(e)});return s.addEventListener("input",()=>n(parseFloat(s.value))),s}function U(e,t="info"){const a=r("div",{class:`toast toast-${t}`},e);document.body.append(a),requestAnimationFrame(()=>a.classList.add("show")),setTimeout(()=>{a.classList.remove("show"),setTimeout(()=>a.remove(),300)},2600)}function vt(e){const t=new Date(e),a=i=>String(i).padStart(2,"0");return`${t.getFullYear()}-${a(t.getMonth()+1)}-${a(t.getDate())} ${a(t.getHours())}:${a(t.getMinutes())}`}function lt(e,t=1){return`${(e*100).toFixed(t)}%`}function Ht(e,t,a){return{id:e,name:t,radius:a,portDiameter:1.4,portSpacing:5,tilt:10,portCount:0,enabled:!0}}function Z(e){const t=A();H(e);const a=t.burners.find(s=>s.id===t.selectedBurnerId)??t.burners[0],i=r("div",{class:"card list-card"},r("h2",{},"炉头库"),r("p",{class:"muted"},`共 ${t.burners.length} 个炉头，数据保存在 IndexedDB`),...t.burners.map(s=>r("button",{class:`list-item ${s.id===a?.id?"active":""}`,onclick:()=>{Yt(s.id),Z(e)}},r("strong",{},s.name),r("small",{class:"muted"},`外径 ${s.outerDiameter}mm · 喷嘴 ${s.nozzleDiameter}mm · 负荷 ${s.ratedLoad}kW · ${s.rings.length} 环`))),r("button",{class:"btn",onclick:async()=>{const s=`burner-${Date.now()}`;await wt({id:s,name:`新建炉头 ${t.burners.length+1}`,outerDiameter:120,nozzleDiameter:1.2,ratedLoad:4,rings:[Ht("ring-outer","外环",48),Ht("ring-inner","内环",20)]}),Yt(s),Z(e)}},"＋ 新建炉头")),n=r("div",{class:"card editor-card"});a&&Ne(n,a,e),e.append(r("div",{class:"page-grid"},i,n))}function Ne(e,t,a){H(e);const i=async o=>{await wt({...t,...o}),Z(a)},n=r("input",{value:t.name});n.addEventListener("change",()=>i({name:n.value}));const s=t.rings.map(o=>Te(t,o,a));e.append(r("div",{class:"editor-head"},r("h2",{},"炉头建模"),r("div",{class:"btn-row"},r("button",{class:"btn ghost",onclick:()=>{if(t.rings.length>=4)return U("最多支持 4 个火孔环","error");const o=t.rings.length;i({rings:[...t.rings,Ht(`ring-${Date.now()}`,`环 ${o+1}`,30+o*12)]})}},"＋ 加环"),r("button",{class:"btn primary",onclick:()=>{Mt("layout")}},"去布置火孔 →"))),g("炉头名称",n),r("div",{class:"grid-3"},g("外径 (mm)",E(t.outerDiameter,1,40,300,o=>i({outerDiameter:o}))),g("喷嘴直径 (mm)",E(t.nozzleDiameter,.01,.3,3,o=>i({nozzleDiameter:o}))),g("额定负荷 (kW)",E(t.ratedLoad,.1,.5,12,o=>i({ratedLoad:o})))),r("h3",{},"火孔环（内环 / 外环）"),...s,r("button",{class:"btn danger",onclick:async()=>{confirm(`删除炉头「${t.name}」？`)&&(await De(t.id),Z(a))}},"删除该炉头"),t.note!==void 0?(()=>{const o=r("textarea",{rows:"2"});return o.value=t.note??"",o.addEventListener("change",()=>i({note:o.value})),g("备注",o)})():r("button",{class:"btn ghost small",onclick:()=>i({note:""})},"＋ 添加备注"))}function Te(e,t,a){const i=async o=>{await wt({...e,rings:e.rings.map(c=>c.id===t.id?{...c,...o}:c)}),Z(a)},n=J(t),s=St(t);return r("div",{class:`ring-card ${t.enabled?"":"disabled"}`},r("div",{class:"ring-head"},r("strong",{},t.name),r("label",{class:"switch"},"启用",(()=>{const o=r("input",{type:"checkbox"});return o.checked=t.enabled,o.addEventListener("change",()=>i({enabled:o.checked})),o})()),e.rings.length>1?r("button",{class:"btn tiny danger",onclick:()=>wt({...e,rings:e.rings.filter(o=>o.id!==t.id)}).then(()=>Z(a))},"删环"):""),r("div",{class:"grid-3"},g("环半径 (mm)",E(t.radius,.5,4,120,o=>i({radius:o}))),g("孔径 (mm)",E(t.portDiameter,.05,.4,4,o=>i({portDiameter:o}))),g("孔间距 (mm)",E(t.portSpacing,.1,1.5,30,o=>i({portSpacing:o,portCount:0}))),g("倾角 (°)",E(t.tilt,1,-30,60,o=>i({tilt:o}))),g("孔数（0=自动）",E(t.portCount,1,0,200,o=>i({portCount:Math.round(o)}))),r("div",{class:"field-row stat"},r("span",{class:"field-label"},"自动核算"),r("div",{class:"stat-box"},r("div",{},`孔数 ${n}`),r("div",{},`总截面积 ${s.toFixed(1)} mm²`)))))}function ct(e){const t=A();H(e);const a=t.gases.find(s=>s.id===t.selectedGasId)??t.gases[0],i=r("div",{class:"card list-card"},r("h2",{},"气源库"),...t.gases.map(s=>r("button",{class:`list-item ${s.id===a?.id?"active":""}`,onclick:()=>{Xt(s.id),ct(e)}},r("strong",{},s.name),r("small",{class:"muted"},`热值 ${s.calorificValue} MJ/m³ · 压力 ${s.pressure} Pa · 相对密度 ${s.relativeDensity}`))),r("button",{class:"btn",onclick:async()=>{const s=`gas-${Date.now()}`;await ne({id:s,name:`新气源 ${t.gases.length+1}`,calorificValue:40,relativeDensity:.8,pressure:2e3,nozzleDischarge:.88,stoichAir:10,laminarSpeedBase:.4,yellowProne:.5}),Xt(s),ct(e)}},"＋ 新建气源")),n=r("div",{class:"card editor-card"});a&&Be(n,a,e),e.append(r("div",{class:"page-grid"},i,n))}function Be(e,t,a){H(e);const i=async o=>{await ne({...t,...o}),ct(a)},n=r("input",{value:t.name});n.addEventListener("change",()=>i({name:n.value}));const s=r("textarea",{rows:"2"});s.value=t.note??"",s.addEventListener("change",()=>i({note:s.value})),e.append(r("h2",{},"气源参数"),g("气源名称",n),r("div",{class:"grid-2"},g("基准热值 (MJ/m³)",E(t.calorificValue,.5,5,200,o=>i({calorificValue:o})),"标态体积热值，决定热负荷"),g("额定压力 (Pa)",E(t.pressure,50,200,1e4,o=>i({pressure:o})),"天然气常 2000，液化气常 2800"),g("相对密度（空气=1）",E(t.relativeDensity,.01,.1,3,o=>i({relativeDensity:o})),"影响喷嘴流量与引射能力"),g("喷嘴流量系数 Cd",E(t.nozzleDischarge,.01,.5,.99,o=>i({nozzleDischarge:o}))),g("理论空气需求量",E(t.stoichAir,.1,1,40,o=>i({stoichAir:o})),"m³ 空气 / m³ 燃气"),g("层流燃烧速度基准 (m/s)",E(t.laminarSpeedBase,.01,.1,1.2,o=>i({laminarSpeedBase:o})),"回火/离焰判定核心参数"),g("黄焰倾向系数 (0~1)",E(t.yellowProne,.01,0,1,o=>i({yellowProne:o})),"液化气含碳量高，通常 >0.7")),g("备注",s),r("div",{class:"info-box"},r("strong",{},"参数对工况的影响"),r("ul",{},r("li",{},"燃烧速度越高 / 火孔流速越低 → 越易回火"),r("li",{},"火孔流速超过约 1.8 倍燃烧速度 → 离焰"),r("li",{},"黄焰倾向高 + 一次空气不足 + 大孔径 → 黄焰"))),r("button",{class:"btn danger",onclick:async()=>{if(Oe(A())<=1)return U("至少保留一个气源","error");confirm(`删除气源「${t.name}」？`)&&(await Le(t.id),ct(a))}},"删除该气源"))}function Oe(e){return e.gases.length}const Ge={"normal-blue":0,yellow:1,lift:2,flashback:3};function _e(e,t){return{burnerId:e.id,gasId:A().selectedGasId,layout:{burnerId:e.id,rings:e.rings.map(a=>({...a}))},primaryAirRatio:.65,supplyPressure:t,windSpeed:0,windDirection:0,potHeight:0,potDiameter:220,seed:7}}let v=null,L=null;const Ut=new Set;function k(){return v}function Et(){return L}function Ft(e){return Ut.add(e),()=>Ut.delete(e)}function At(){for(const e of Ut)e()}function Q(e,t){const a=A().burners.find(n=>n.id===e),i=A().gases.find(n=>n.id===t);if(!a||!i)throw new Error("炉头/气源不存在");return v=_e(a,i.pressure),v.gasId=t,L=$t(v),At(),v}function ie(e){return v=structuredClone(e),L=$t(v),At(),L}function G(e){return v?(v={...v,...e},L=$t(v),At(),L):null}function qe(e,t){return v?(v={...v,layout:{...v.layout,rings:v.layout.rings.map(a=>a.id===e?{...a,...t}:a)}},L=$t(v),At(),L):null}function We(){if(!v||!L)return null;const e=A().burners.find(t=>t.id===v.burnerId);return e?{flameHeight:L.flameHeight,flameTiltX:L.flameTilt,flameTiltZ:0,windSpeed:v.windSpeed,windDirection:v.windDirection,regimeCode:Ge[L.regime],color:L.color,primaryAirRatio:v.primaryAirRatio,densityScale:1,potHeight:v.potHeight,potDiameter:v.potDiameter,burnerOuterDiameter:e.outerDiameter,rings:v.layout.rings.map((t,a)=>({radius:t.radius,portRadius:t.portDiameter/2,tiltRad:t.tilt*Math.PI/180,enabled:t.enabled,portCount:J(t),innerConeHeight:L.rings[a]?.innerConeHeight??0})),seed:v.seed,result:L}:null}function je(e){if(!v)return null;const t=structuredClone(v),a={"normal-blue":{air:.7,ringScale:1},yellow:{air:.35,ringScale:1.3},lift:{air:1,ringScale:.55},flashback:{air:.85,ringScale:3.2}},i=A().burners.find(c=>c.id===t.burnerId),n=new Map((i?.rings??[]).map(c=>[c.id,c.portDiameter])),s=a[e],o={...t,primaryAirRatio:N(s.air,.2,1.6),layout:{...t.layout,rings:t.layout.rings.map(c=>({...c,portDiameter:Number(((n.get(c.id)??c.portDiameter)*s.ringScale).toFixed(3))}))}};return ie(o)}function Ye(){v&&G({seed:(v.seed*16807+11)%2147483647})}function Xe(e){const t=A();k()||Q(t.selectedBurnerId,t.selectedGasId),H(e);const a=r("div",{class:"layout-wrap"}),i=()=>{H(a);const n=k();if(!n)return;const s=t.burners.find(d=>d.id===n.burnerId);if(!s)return;const o=r("div",{class:"card editor-card"},r("h2",{},"火孔布置"),r("p",{class:"muted"},`${s.name} · 修改直接驱动右侧俯视图与后续仿真`),...n.layout.rings.map(d=>Ve(d,i)),r("div",{class:"info-box"},r("strong",{},"几何约束提示"),r("ul",{},r("li",{},"孔距 < 1.8 倍孔径时孔间距离过近，火焰易合并"),r("li",{},"孔径越大，相同流量下出口流速越低，越偏向回火/黄焰"),r("li",{},"外倾角过大将使火焰冲刷锅壁，建议 ≤ 20°")))),c=r("div",{class:"card visual-card"},r("h2",{},"火孔俯视图"),Je(n.layout.rings,s.outerDiameter),Ke(n.layout.rings));a.append(o,c)};e.append(a),i(),Ft(i)}function Ve(e,t){const a=n=>{qe(e.id,n),t()},i=J(e);return r("div",{class:`ring-card ${e.enabled?"":"disabled"}`},r("div",{class:"ring-head"},r("strong",{},e.name),(()=>{const n=r("input",{type:"checkbox"});return n.checked=e.enabled,n.addEventListener("change",()=>a({enabled:n.checked})),r("label",{class:"switch"},"启用",n)})()),r("div",{class:"grid-2"},g("孔径 (mm)",E(e.portDiameter,.05,.4,4,n=>a({portDiameter:n}))),g("孔间距 (mm)",E(e.portSpacing,.1,1.5,30,n=>a({portSpacing:n,portCount:0}))),g("倾角 (°)",E(e.tilt,1,-30,60,n=>a({tilt:n}))),g("环半径 (mm)",E(e.radius,.5,4,120,n=>a({radius:n}))),g("手动孔数（0=自动）",E(e.portCount,1,0,200,n=>a({portCount:Math.round(n)}))),r("div",{class:"field-row stat"},r("span",{class:"field-label"},"实时核算"),r("div",{class:"stat-box"},r("div",{},`实际孔数：${i}`),r("div",{},`总截面积：${St(e).toFixed(1)} mm²`),r("div",{},`孔间净距：${Math.max(0,e.portSpacing-e.portDiameter).toFixed(2)} mm`)))),(()=>{const n=K(e.portSpacing,1.5,1.5,30,s=>a({portSpacing:s,portCount:0}));return g("孔距快速调节",n)})())}function Je(e,t){const a=document.createElementNS("http://www.w3.org/2000/svg","svg"),i=360;a.setAttribute("viewBox",`0 0 ${i} ${i}`),a.setAttribute("class","top-view");const n=i/2,s=t/2+14,o=(i/2-16)/s,c=(l,f,u=1,y="")=>{const m=document.createElementNS("http://www.w3.org/2000/svg","circle");m.setAttribute("cx",String(n)),m.setAttribute("cy",String(n)),m.setAttribute("r",String(l*o)),m.setAttribute("fill","none"),m.setAttribute("stroke",f),m.setAttribute("stroke-width",String(u)),y&&m.setAttribute("stroke-dasharray",y),a.append(m)};c(t/2,"#4a5160",2);for(const l of e){if(!l.enabled)continue;c(l.radius,"#3d6fb4",1.2,"4 3");const f=J(l),u=Math.max(1.6,l.portDiameter*o*.5);for(let y=0;y<f;y++){const m=y/f*Math.PI*2,p=document.createElementNS("http://www.w3.org/2000/svg","circle");p.setAttribute("cx",String(n+Math.cos(m)*l.radius*o)),p.setAttribute("cy",String(n+Math.sin(m)*l.radius*o)),p.setAttribute("r",String(u)),p.setAttribute("fill",l.tilt>0?"#6fb1ff":"#9ad0ff"),p.setAttribute("stroke","#0e1626"),p.setAttribute("stroke-width","0.6"),a.append(p)}}const d=document.createElementNS("http://www.w3.org/2000/svg","circle");return d.setAttribute("cx",String(n)),d.setAttribute("cy",String(n)),d.setAttribute("r","3"),d.setAttribute("fill","#8893a5"),a.append(d),a}function Ke(e){return r("table",{class:"data-table"},r("thead",{},r("tr",{},r("th",{},"环"),r("th",{},"孔数"),r("th",{},"孔径"),r("th",{},"孔距"),r("th",{},"倾角"),r("th",{},"面积 mm²"))),r("tbody",{},...e.map(t=>r("tr",{class:t.enabled?"":"row-disabled"},r("td",{},t.name),r("td",{},String(J(t))),r("td",{},`${t.portDiameter.toFixed(2)}`),r("td",{},`${t.portSpacing.toFixed(1)}`),r("td",{},`${t.tilt}°`),r("td",{},St(t).toFixed(1))))))}class se{yaw=.6;pitch=.42;distance=240;target=[0,42,0];fovDeg=42;orbit(t,a){this.yaw-=t*.006,this.pitch=Math.min(1.45,Math.max(.08,this.pitch-a*.006))}zoom(t){this.distance=Math.min(560,Math.max(90,this.distance*(1+t*.0012)))}reset(){this.yaw=.6,this.pitch=.42,this.distance=240,this.target=[0,42,0]}view(){const t=Math.cos(this.pitch),a=[Math.sin(this.yaw)*t,Math.sin(this.pitch),Math.cos(this.yaw)*t],i=[this.target[0]+a[0]*this.distance,this.target[1]+a[1]*this.distance,this.target[2]+a[2]*this.distance],n=[-a[0],-a[1],-a[2]],o=Jt(Vt(n,[0,1,0])),c=Jt(Vt(o,n));return{pos:i,right:o,up:c,fwd:n,tanHalf:Math.tan(this.fovDeg*Math.PI/180/2)}}}function Vt(e,t){return[e[1]*t[2]-e[2]*t[1],e[2]*t[0]-e[0]*t[2],e[0]*t[1]-e[1]*t[0]]}function Jt(e){const t=Math.hypot(e[0],e[1],e[2])||1;return[e[0]/t,e[1]/t,e[2]/t]}const Ze=`
struct Uniforms {
  resolution : vec4<f32>,   // xy: 像素尺寸, zw: 1/尺寸
  timeFrame  : vec4<f32>,   // x: 时间s, y: dt, z: seed, w: 帧号
  camPos     : vec4<f32>,
  camRight   : vec4<f32>,
  camUp      : vec4<f32>,
  camFwd     : vec4<f32>,   // w = tan(fov/2)
  flame      : vec4<f32>,   // x: 火焰高度mm, y: 顶端x偏移, z: 顶端z偏移, w: 风速
  flameColor : vec4<f32>,   // rgb, w: 工况编号 0蓝 1黄 2离焰 3回火
  mix1       : vec4<f32>,   // x: 一次空气比, y: 密度倍率, z: 锅高mm(0无锅), w: 锅半径mm
  burnerU    : vec4<f32>,   // x: 炉头外径mm, y: 环数, z/w 保留
  ringRadius : vec4<f32>,
  ringPortR  : vec4<f32>,
  ringTilt   : vec4<f32>,   // 弧度
  ringEn     : vec4<f32>,
  ringPorts  : vec4<i32>,
  innerConeH : vec4<f32>,   // 各环内锥高度 mm
};

@group(0) @binding(0) var<uniform> U : Uniforms;
@group(0) @binding(1) var<storage, read> heatProfile : array<f32>;

// 火孔面基准高度（mm）：火焰场与炉头顶面共用的基准
const PORT_BASE_Y = 0.0;

struct Ray { o : vec3<f32>, d : vec3<f32> };

fn hash3(p : vec3<i32>) -> f32 {
  var x = p;
  x = x * vec3<i32>(374761393, 668265263, 2147483647);
  var h = x.x ^ x.y ^ x.z;
  h = (h ^ (h >> 13)) * 1274126177;
  h = h ^ (h >> 16);
  return f32(h & 0x00ffffff) / f32(0x01000000);
}

fn vnoise(p : vec3<f32>) -> f32 {
  let i = vec3<i32>(floor(p));
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let n000 = hash3(i + vec3<i32>(0,0,0));
  let n100 = hash3(i + vec3<i32>(1,0,0));
  let n010 = hash3(i + vec3<i32>(0,1,0));
  let n110 = hash3(i + vec3<i32>(1,1,0));
  let n001 = hash3(i + vec3<i32>(0,0,1));
  let n101 = hash3(i + vec3<i32>(1,0,1));
  let n011 = hash3(i + vec3<i32>(0,1,1));
  let n111 = hash3(i + vec3<i32>(1,1,1));
  let nx00 = mix(n000, n100, u.x);
  let nx10 = mix(n010, n110, u.x);
  let nx01 = mix(n001, n101, u.x);
  let nx11 = mix(n011, n111, u.x);
  let nxy0 = mix(nx00, nx10, u.y);
  let nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

fn fbm(p : vec3<f32>) -> f32 {
  var sum = 0.0;
  var amp = 0.5;
  var q = p;
  for (var k = 0; k < 3; k = k + 1) {
    sum = sum + amp * vnoise(q);
    q = q * 2.03 + vec3<f32>(11.7, 5.1, 7.3);
    amp = amp * 0.5;
  }
  return sum;
}

// 光线-轴对齐圆柱（炉头，y∈[0,h]）求交，返回最近正 t；无交返回 -1
// 光线-轴对齐圆柱，可指定 y 区间 [yLo,yHi]
fn hitCylinderRange(ray : Ray, radius : f32, yLo : f32, yHi : f32) -> f32 {
  var best = -1.0;
  // 侧面
  let a = ray.d.x * ray.d.x + ray.d.z * ray.d.z;
  if (a > 1e-7) {
    let b = 2.0 * (ray.o.x * ray.d.x + ray.o.z * ray.d.z);
    let c = ray.o.x * ray.o.x + ray.o.z * ray.o.z - radius * radius;
    let disc = b * b - 4.0 * a * c;
    if (disc >= 0.0) {
      let sq = sqrt(disc);
      let t1 = (-b - sq) / (2.0 * a);
      let t2 = (-b + sq) / (2.0 * a);
      let y1 = ray.o.y + t1 * ray.d.y;
      let y2 = ray.o.y + t2 * ray.d.y;
      if (t1 > 0.001 && y1 >= yLo && y1 <= yHi) { best = t1; }
      else if (t2 > 0.001 && y2 >= yLo && y2 <= yHi) { best = t2; }
    }
  }
  // 顶面（yHi）与底面（yLo）
  if (abs(ray.d.y) > 1e-7) {
    let tt = (yHi - ray.o.y) / ray.d.y;
    if (tt > 0.001 && (best < 0.0 || tt < best)) {
      let p = ray.o + ray.d * tt;
      if (p.x * p.x + p.z * p.z <= radius * radius) { best = tt; }
    }
    let tb = (yLo - ray.o.y) / ray.d.y;
    if (tb > 0.001 && (best < 0.0 || tb < best)) {
      let p = ray.o + ray.d * tb;
      if (p.x * p.x + p.z * p.z <= radius * radius) { best = tb; }
    }
  }
  return best;
}

fn hitCylinder(ray : Ray, radius : f32, h : f32) -> f32 {
  return hitCylinderRange(ray, radius, 0.0, h);
}

// 光线-锅（平底圆柱，底面 y=potHeight，厚 6mm，半径 potR）
fn hitPotReal(ray : Ray) -> f32 {
  if (U.mix1.z <= 0.0) { return -1.0; }
  let r = U.mix1.w;
  let y0 = U.mix1.z;
  var best = -1.0;
  // 底面
  if (abs(ray.d.y) > 1e-7) {
    let t = (y0 - ray.o.y) / ray.d.y;
    if (t > 0.001) {
      let p = ray.o + ray.d * t;
      if (p.x * p.x + p.z * p.z <= r * r) { best = t; }
    }
  }
  // 侧面（y0..y0+6）
  let a = ray.d.x * ray.d.x + ray.d.z * ray.d.z;
  if (a > 1e-7) {
    let b = 2.0 * (ray.o.x * ray.d.x + ray.o.z * ray.d.z);
    let c = ray.o.x * ray.o.x + ray.o.z * ray.o.z - r * r;
    let disc = b * b - 4.0 * a * c;
    if (disc >= 0.0) {
      let sq = sqrt(disc);
      let t2 = (-b + sq) / (2.0 * a);
      if (t2 > 0.001 && (best < 0.0 || t2 < best)) {
        let y = ray.o.y + t2 * ray.d.y;
        if (y >= y0 && y <= y0 + 6.0) { best = t2; }
      }
    }
  }
  return best;
}

fn heatTint(radiusMm : f32) -> vec3<f32> {
  let rN = clamp(radiusMm / max(U.mix1.w, 1.0), 0.0, 0.999);
  let idx = i32(rN * 63.0);
  let v = heatProfile[idx];
  let vmax = max(heatProfile[63], max(heatProfile[0], 1.0));
  let t = clamp(v / vmax, 0.0, 1.0);
  // 深蓝 → 红 → 橙 → 黄
  let c1 = vec3<f32>(0.08, 0.12, 0.25);
  let c2 = vec3<f32>(0.85, 0.18, 0.08);
  let c3 = vec3<f32>(1.0, 0.75, 0.25);
  if (t < 0.55) { return mix(c1, c2, t / 0.55); }
  return mix(c2, c3, (t - 0.55) / 0.45);
}

// 单环火焰场，返回 xyz=发射颜色 w=密度
fn ringField(pWorld : vec3<f32>, ringIdx : i32) -> vec4<f32> {
  let R = U.ringRadius[ringIdx];
  let pr = U.ringPortR[ringIdx];
  let tilt = U.ringTilt[ringIdx];
  let n = U.ringPorts[ringIdx];
  let regime = i32(U.flameColor.w);
  let seed = U.timeFrame.z;
  let time = U.timeFrame.x;

  // 外焰高度取全局焰高，按环半径做小幅分层（外环略高、内环略矮），
  // 内锥高度 coneH 仅用于内焰锥高亮，不缩短外焰包络
  let coneH = max(U.innerConeH[ringIdx], 4.0);
  let ringFactor = clamp(0.78 + 0.22 * (R / max(U.burnerU.x * 0.5, 1.0)), 0.75, 1.0);
  let H = U.flame.x * ringFactor;

  // 风偏：随高度平方增长的横向位移（以火孔面为高度零点）
  let hN = clamp((pWorld.y - PORT_BASE_Y) / max(H, 1.0), 0.0, 1.3);
  var p = pWorld;
  p.x = p.x - U.flame.y * hN * hN;
  p.z = p.z - U.flame.z * hN * hN;

  if (p.y < PORT_BASE_Y - 4.0 || p.y > PORT_BASE_Y + H * 1.15) { return vec4<f32>(0.0); }

  let theta = atan2(p.z, p.x);
  // 最近火孔角度（解析取整，不逐孔循环）
  let turns = theta / (2.0 * 3.14159265) * f32(n);
  let nearest = (floor(turns) + 0.5) / f32(n) * 2.0 * 3.14159265;
  let angDist = abs(fract(turns) - 0.5) * 2.0; // 0=孔中心 1=两孔中间
  let qx = R * cos(nearest);
  let qz = R * sin(nearest);

  // 火孔出射轴（外倾 tilt）
  let axis = normalize(vec3<f32>(cos(nearest) * sin(tilt), cos(tilt),
                                 sin(nearest) * sin(tilt)));
  let rel = p - vec3<f32>(qx, PORT_BASE_Y, qz);
  let axial = dot(rel, axis);
  if (axial < 0.0 || axial > H * 1.1) { return vec4<f32>(0.0); }
  let lateral = length(rel - axis * axial);

  // 湍流（确定性：seed 偏移 + 时间驱动），减弱横向摆动让射流保持竖直
  let n3 = fbm(vec3<f32>(p.x * 0.045, p.y * 0.05 - time * 1.6, p.z * 0.045)
               + vec3<f32>(seed * 3.1, seed * 1.7, seed * 2.3));
  let curl = (n3 - 0.5) * (0.5 + 1.1 * hN);

  // 外焰包络：单孔射流，宽度严格限制在火孔半径量级，防止相邻孔融合成穹顶
  // 底部窄、中段略鼓（外焰反应区）、顶端收尖
  let hFrac = clamp(axial / H, 0.0, 1.0);
  let belly = 0.7 + 0.5 * sin(hFrac * 3.14159265); // 中段最宽
  let width = pr * (0.9 + 0.7 * belly) + 0.45;
  let envLat = exp(-pow((lateral - curl * hN) / width, 2.0));
  let axialFade = smoothstep(0.0, 2.0, axial) * exp(-max(axial - H, 0.0) / (H * 0.24 + 1.0));
  // 角向衰减：把每个孔的场限制在该孔附近，孔间中部留间隙（射流分离感）
  let angFade = exp(-pow(angDist * 1.7, 2.0));

  var density = envLat * axialFade * angFade;

  // 工况调制（高度均以火孔面 PORT_BASE_Y 为零点，用轴向 axial）
  if (regime == 2) {
    // 离焰：根部 8~14mm 出现脱火空隙
    density = density * smoothstep(8.0, 14.0, axial);
  }
  if (regime == 3) {
    // 回火：火焰压到火孔面附近，外焰极短
    let below = exp(-pow((axial - 1.0) / 3.5, 2.0)) * exp(-pow((lateral - pr) / (pr + 1.5), 2.0));
    density = max(density * smoothstep(0.0, 4.0, 6.0 - axial), below * 0.9);
  }

  density = density * U.mix1.y;
  if (density < 0.004) { return vec4<f32>(0.0); }

  // 内焰锥表面高亮（coneH 已在函数开头按该环内锥高度定义）
  var emission = vec3<f32>(0.0);
  if (coneH > 0.1 && axial < coneH && regime != 3) {
    let coneR = pr * (1.0 - axial / coneH);
    let coneGlow = exp(-pow((lateral - coneR) / 1.1, 2.0)) * (1.0 - axial / coneH);
    emission = emission + vec3<f32>(0.45, 0.7, 1.0) * coneGlow * 1.6;
  }

  // 外焰基色
  let blue = vec3<f32>(0.12, 0.34, 1.0);
  var base = blue * (0.5 + 0.5 * n3);
  if (regime == 1) {
    // 黄焰：中上部转为碳烟炽光（橙黄），根部保留蓝
    let yellowMix = smoothstep(H * 0.3, H * 0.65, axial);
    let soot = vec3<f32>(1.0, 0.62 + 0.2 * n3, 0.16);
    base = mix(base, soot, yellowMix * 0.92);
  } else if (regime == 2) {
    base = mix(base, vec3<f32>(0.55, 0.62, 1.0), 0.45);
  } else if (regime == 3) {
    base = mix(vec3<f32>(0.95, 0.3, 0.12), base, clamp(axial / H, 0.0, 1.0));
  }
  emission = emission + base * 0.85;
  return vec4<f32>(emission, density);
}

fn acesTonemap(x : vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

// 射线与轴对齐包围盒求交，返回 x=tNear y=tFar；不相交返回 (-1,-1)
fn hitAabb(ray : Ray, lo : vec3<f32>, hi : vec3<f32>) -> vec2<f32> {
  var tNear = -1e9;
  var tFar = 1e9;
  // x
  if (abs(ray.d.x) < 1e-7) {
    if (ray.o.x < lo.x || ray.o.x > hi.x) { return vec2<f32>(-1.0, -1.0); }
  } else {
    var t1 = (lo.x - ray.o.x) / ray.d.x;
    var t2 = (hi.x - ray.o.x) / ray.d.x;
    if (t1 > t2) { let tmp = t1; t1 = t2; t2 = tmp; }
    tNear = max(tNear, t1);
    tFar = min(tFar, t2);
  }
  // y
  if (abs(ray.d.y) < 1e-7) {
    if (ray.o.y < lo.y || ray.o.y > hi.y) { return vec2<f32>(-1.0, -1.0); }
  } else {
    var t1 = (lo.y - ray.o.y) / ray.d.y;
    var t2 = (hi.y - ray.o.y) / ray.d.y;
    if (t1 > t2) { let tmp = t1; t1 = t2; t2 = tmp; }
    tNear = max(tNear, t1);
    tFar = min(tFar, t2);
  }
  // z
  if (abs(ray.d.z) < 1e-7) {
    if (ray.o.z < lo.z || ray.o.z > hi.z) { return vec2<f32>(-1.0, -1.0); }
  } else {
    var t1 = (lo.z - ray.o.z) / ray.d.z;
    var t2 = (hi.z - ray.o.z) / ray.d.z;
    if (t1 > t2) { let tmp = t1; t1 = t2; t2 = tmp; }
    tNear = max(tNear, t1);
    tFar = min(tFar, t2);
  }
  if (tFar < max(tNear, 0.0)) { return vec2<f32>(-1.0, -1.0); }
  return vec2<f32>(max(tNear, 0.0), tFar);
}

fn shadeMetal(p : vec3<f32>, nrm : vec3<f32>, heat : bool) -> vec3<f32> {
  let lightDir = normalize(vec3<f32>(0.5, 0.9, 0.35));
  let diff = max(dot(nrm, lightDir), 0.0);
  var baseCol = vec3<f32>(0.16, 0.17, 0.19);
  if (heat) {
    baseCol = mix(vec3<f32>(0.12, 0.12, 0.13), heatTint(length(p.xz)) * 0.9, 0.85);
  }
  return baseCol * (0.35 + 0.75 * diff) + vec3<f32>(0.05, 0.05, 0.06);
}

@vertex
fn vsFull(@builtin(vertex_index) vi : u32) -> @builtin(position) vec4<f32> {
  var pos = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  return vec4<f32>(pos[vi], 0.0, 1.0);
}

@fragment
fn fsMain(@builtin(position) fragCoord : vec4<f32>) -> @location(0) vec4<f32> {
  let uv = (fragCoord.xy * U.resolution.zw) * 2.0 - 1.0;
  let aspect = U.resolution.x / U.resolution.y;
  let tanHalf = U.camFwd.w;
  let ray = Ray(
    U.camPos.xyz,
    normalize(U.camFwd.xyz
      + U.camRight.xyz * (uv.x * tanHalf * aspect)
      + U.camUp.xyz * (uv.y * tanHalf))
  );

  // 背景：深色径向渐变
  let bgT = clamp(length(uv) * 0.55, 0.0, 1.0);
  var col = mix(vec3<f32>(0.07, 0.085, 0.12), vec3<f32>(0.015, 0.018, 0.028), bgT);
  var alpha = 0.0;

  // 不透明求交：锅 / 炉头（小深色中心基座，位于火孔面 y<0 之下）
  let tPot = hitPotReal(ray);
  var tBurner = hitCylinderRange(ray, U.burnerU.x * 0.12, -34.0, -2.0);
  var tOpaque = 1e9;
  var opaqueKind = 0; // 1 锅 2 炉头
  if (tPot > 0.0) { tOpaque = tPot; opaqueKind = 1; }
  if (tBurner > 0.0 && tBurner < tOpaque) { tOpaque = tBurner; opaqueKind = 2; }

  // 体渲染包围盒（略大于火焰范围）
  let bound = U.burnerU.x * 0.75;
  let tEnter = max(0.0, -ray.o.y / max(ray.d.y, 1e-5));
  var tStart = 0.05;
  if (ray.d.y > 0.0 && ray.o.y < 0.0) { tStart = tEnter; }
  let tEnd = min(tOpaque, 600.0);
  let steps = 72;
  let stepLen = clamp((tEnd - tStart) / f32(steps), 0.8, 4.5);

  var t = tStart;
  for (var s = 0; s < steps; s = s + 1) {
    if (t >= tEnd) { break; }
    let p = ray.o + ray.d * t;
    if (abs(p.x) < bound && abs(p.z) < bound && p.y < PORT_BASE_Y + U.flame.x * 1.2 + 8.0) {
      var acc = vec4<f32>(0.0);
      let ringCount = i32(U.burnerU.y);
      for (var ri = 0; ri < 4; ri = ri + 1) {
        if (ri >= ringCount || U.ringEn[ri] < 0.5) { continue; }
        let f = ringField(p, ri);
        acc = vec4<f32>(acc.xyz + f.xyz * f.w, min(1.0, acc.w + f.w));
      }
      if (acc.w > 0.001) {
        let a = clamp(acc.w * stepLen * 0.11, 0.0, 0.9);
        // 发射-吸收合成，降低累加增益避免通道饱和；蓝色基色权重保持最高
        col = col + (1.0 - alpha) * acc.xyz * a * 0.55;
        alpha = alpha + (1.0 - alpha) * a;
        if (alpha > 0.97) { break; }
      }
    }
    t = t + stepLen;
  }

  // 不透明表面着色（被火焰遮挡后叠加）
  if (opaqueKind > 0 && tOpaque < 1e8) {
    let sp = ray.o + ray.d * tOpaque;
    var surf = vec3<f32>(0.0);
    if (opaqueKind == 1) {
      // 锅底朝下法线
      surf = shadeMetal(sp, vec3<f32>(0.0, -1.0, 0.0), true);
    } else {
      let nrm = normalize(vec3<f32>(sp.x, 0.0, sp.z));
      surf = shadeMetal(sp, nrm, false);
    }
    col = col * alpha + surf * (1.0 - alpha);
    alpha = 1.0;
  }

  // ACES 近似色调映射：压缩高动态发射，避免蓝通道先饱和导致火焰偏黄褐
  col = acesTonemap(col * 1.1);
  return vec4<f32>(col, 1.0);
}
`,Kt=1/30,Zt=16*4,Ct=64,kt=[1,.85,.7,.55];class Gt{device;context;pipeline;uniformBuffer;heatBuffer;bindGroup;uniformF32=new Float32Array(Zt);uniformI32;heatF32=new Float32Array(Ct);camera=new se;rafId=0;simTime=0;frameNo=0;scaleIndex=0;fpsEma=60;lastWall=0;statAccumFrames=0;statAccumMs=0;running=!1;getState=null;onStats=null;constructor(t,a,i){this.device=t,this.context=a,this.uniformBuffer=t.createBuffer({size:Zt*4,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST}),this.heatBuffer=t.createBuffer({size:Ct*4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),this.uniformI32=new Int32Array(this.uniformF32.buffer);const n=t.createShaderModule({code:Ze});this.pipeline=t.createRenderPipeline({layout:"auto",vertex:{module:n,entryPoint:"vsFull"},fragment:{module:n,entryPoint:"fsMain",targets:[{format:i}]},primitive:{topology:"triangle-list"}}),this.bindGroup=t.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:this.uniformBuffer}},{binding:1,resource:{buffer:this.heatBuffer}}]})}static async create(t){if(!navigator.gpu)throw new Error("当前浏览器不支持 WebGPU");const a=await navigator.gpu.requestAdapter({powerPreference:"high-performance"});if(!a)throw new Error("未找到可用 GPU 适配器");const i=await a.requestDevice(),n=t.getContext("webgpu");if(!n)throw new Error("无法获取 WebGPU 画布上下文");const s=navigator.gpu.getPreferredCanvasFormat();return n.configure({device:i,format:s,alphaMode:"opaque"}),new Gt(i,n,s)}setStatsCallback(t){this.onStats=t}attachControls(t){let a=!1,i=0,n=0;const s=l=>{a=!0,i=l.clientX,n=l.clientY,t.setPointerCapture(l.pointerId)},o=l=>{a&&(this.camera.orbit(l.clientX-i,l.clientY-n),i=l.clientX,n=l.clientY)},c=l=>{a=!1;try{t.releasePointerCapture(l.pointerId)}catch{}},d=l=>{l.preventDefault(),this.camera.zoom(l.deltaY)};return t.addEventListener("pointerdown",s),t.addEventListener("pointermove",o),t.addEventListener("pointerup",c),t.addEventListener("pointercancel",c),t.addEventListener("wheel",d,{passive:!1}),()=>{t.removeEventListener("pointerdown",s),t.removeEventListener("pointermove",o),t.removeEventListener("pointerup",c),t.removeEventListener("pointercancel",c),t.removeEventListener("wheel",d)}}resize(t){const a=kt[this.scaleIndex],i=Math.min(window.devicePixelRatio||1,2),n=Math.max(2,Math.floor(t.clientWidth*i*a)),s=Math.max(2,Math.floor(t.clientHeight*i*a));(t.width!==n||t.height!==s)&&(t.width=n,t.height=s)}start(t,a){this.getState=a,this.running=!0,this.lastWall=performance.now();const i=n=>{if(!this.running)return;const s=n-this.lastWall;this.lastWall=n,this.fpsEma=this.fpsEma*.92+1e3/Math.max(1,s)*.08,this.statAccumFrames++,this.statAccumMs+=s,this.resize(t),this.simTime+=Kt,this.frameNo++;const o=this.getState?this.getState():null;if(o&&(this.writeUniforms(o,this.camera.view()),this.renderFrame()),this.statAccumFrames>=60){const c=this.statAccumMs/this.statAccumFrames,d=1e3/c;d<28&&this.scaleIndex<kt.length-1?this.scaleIndex++:d>48&&this.scaleIndex>0&&this.scaleIndex--,this.onStats?.({fps:Math.round(this.fpsEma),frameMs:Math.round(c*10)/10,resolutionScale:kt[this.scaleIndex],gpuAvailable:!0}),this.statAccumFrames=0,this.statAccumMs=0}this.rafId=requestAnimationFrame(i)};this.rafId=requestAnimationFrame(i)}stop(){this.running=!1,cancelAnimationFrame(this.rafId)}resetCamera(){this.camera.reset()}writeUniforms(t,a){const i=this.uniformF32,n=this.context.canvas;i.set([n.width,n.height,1/n.width,1/n.height],0),i.set([this.simTime,Kt,t.seed,this.frameNo],4),i.set([...a.pos,0],8),i.set([...a.right,0],12),i.set([...a.up,0],16),i.set([...a.fwd,a.tanHalf],20);const s=t.windDirection*Math.PI/180;i.set([t.flameHeight,t.flameTiltX*Math.cos(s),t.flameTiltX*Math.sin(s),t.windSpeed],24),i.set([t.color.r,t.color.g,t.color.b,t.regimeCode],28),i.set([t.primaryAirRatio,t.densityScale,t.potHeight,t.potDiameter/2],32),i.set([t.burnerOuterDiameter,t.rings.length,0,0],36);const o=[0,0,0,0],c=[0,0,0,0],d=[0,0,0,0],l=[0,0,0,0],f=[0,0,0,0],u=[0,0,0,0];t.rings.slice(0,4).forEach((p,h)=>{o[h]=p.radius,c[h]=p.portRadius,d[h]=p.tiltRad,l[h]=p.enabled?1:0,f[h]=p.innerConeHeight,u[h]=Math.max(1,Math.round(p.portCount))}),i.set(o,40),i.set(c,44),i.set(d,48),i.set(l,52),this.uniformI32.set(u,56),i.set(f,60);const y=t.result.heatProfile;let m=1;for(const p of y)m=Math.max(m,p);for(let p=0;p<Ct;p++)this.heatF32[p]=y[p]/m;this.device.queue.writeBuffer(this.heatBuffer,0,this.heatF32),this.device.queue.writeBuffer(this.uniformBuffer,0,this.uniformF32)}renderFrame(){const t=this.device.createCommandEncoder(),a=t.beginRenderPass({colorAttachments:[{view:this.context.getCurrentTexture().createView(),clearValue:{r:.02,g:.025,b:.04,a:1},loadOp:"clear",storeOp:"store"}]});a.setPipeline(this.pipeline),a.setBindGroup(0,this.bindGroup),a.draw(3),a.end(),this.device.queue.submit([t.finish()])}}const Qe=1/30,tr=["正常蓝焰","黄焰","离焰","回火"];class er{camera=new se;rafId=0;simTime=0;running=!1;getState=null;onStats=null;frames=0;accumMs=0;lastWall=0;setStatsCallback(t){this.onStats=t}attachControls(t){let a=!1,i=0,n=0;const s=l=>{a=!0,i=l.clientX,n=l.clientY},o=l=>{a&&(this.camera.orbit(l.clientX-i,l.clientY-n),i=l.clientX,n=l.clientY)},c=()=>{a=!1},d=l=>{l.preventDefault(),this.camera.zoom(l.deltaY)};return t.addEventListener("pointerdown",s),t.addEventListener("pointermove",o),window.addEventListener("pointerup",c),t.addEventListener("wheel",d,{passive:!1}),()=>{t.removeEventListener("pointerdown",s),t.removeEventListener("pointermove",o),window.removeEventListener("pointerup",c),t.removeEventListener("wheel",d)}}resetCamera(){this.camera.reset()}start(t,a){this.getState=a,this.running=!0,this.lastWall=performance.now();const i=t.getContext("2d");if(!i)return;const n=s=>{if(!this.running)return;const o=s-this.lastWall;this.lastWall=s,this.simTime+=Qe,this.frames++,this.accumMs+=o;const c=Math.min(window.devicePixelRatio||1,2);t.width!==Math.floor(t.clientWidth*c)&&(t.width=Math.floor(t.clientWidth*c),t.height=Math.floor(t.clientHeight*c));const d=this.getState?this.getState():null;if(d&&this.draw(i,t,d),this.frames>=60){const l=this.accumMs/this.frames;this.onStats?.({fps:Math.round(1e3/l),frameMs:Math.round(l*10)/10,resolutionScale:1,gpuAvailable:!1}),this.frames=0,this.accumMs=0}this.rafId=requestAnimationFrame(n)};this.rafId=requestAnimationFrame(n)}stop(){this.running=!1,cancelAnimationFrame(this.rafId)}draw(t,a,i){const n=a.width,s=a.height,o=Math.min(window.devicePixelRatio||1,2),c=t.createLinearGradient(0,0,0,s);c.addColorStop(0,"#12161f"),c.addColorStop(1,"#04060c"),t.fillStyle=c,t.fillRect(0,0,n,s);const d=n/2,l=s*.78,f=s/340,u=this.camera.yaw;if(t.fillStyle="#2b2e33",t.beginPath(),t.ellipse(d,l,i.burnerOuterDiameter*.5*f,14*f,0,0,Math.PI*2),t.fill(),t.strokeStyle="#454a52",t.lineWidth=1.5,t.stroke(),i.potHeight>0){const h=l-i.potHeight*f,w=i.potDiameter/2*f;t.fillStyle="#3a3e45",t.fillRect(d-w,h-4,w*2,8),t.strokeStyle="#565c66",t.strokeRect(d-w,h-4,w*2,8)}const y=`rgb(${Math.round(i.color.r*255)},${Math.round(i.color.g*255)},${Math.round(i.color.b*255)})`,m=i.windDirection*Math.PI/180,p=i.flameTiltX*Math.cos(m-u)*f;for(const h of i.rings){if(!h.enabled)continue;const w=Math.min(40,Math.max(6,Math.round(h.portCount))),P=h.radius*f;for(let z=0;z<w;z++){const q=z/w*Math.PI*2+u,x=d+Math.cos(q)*P,R=Math.sin(q),S=i.flameHeight*f*(.85+.3*(h.radius/60%1)),b=h.portRadius*f*2.4,D=x+p*(.4+.6*(h.radius/60)),T=Math.sin(this.simTime*6+z*1.7+i.seed)*S*.04,O=.34+.22*(R+1)*.5;if(i.regimeCode===3){t.fillStyle="rgba(242,80,40,0.8)",t.beginPath(),t.ellipse(x,l-2,b,b*.8,0,0,Math.PI*2),t.fill();continue}const C=t.createLinearGradient(0,l,0,l-S);i.regimeCode===1?(C.addColorStop(0,`rgba(90,140,255,${O})`),C.addColorStop(.45,`rgba(255,170,60,${O})`),C.addColorStop(1,"rgba(255,120,30,0)")):i.regimeCode===2?(C.addColorStop(0,"rgba(150,170,255,0)"),C.addColorStop(.28,`rgba(150,170,255,${O})`),C.addColorStop(1,"rgba(120,140,255,0)")):(C.addColorStop(0,`rgba(120,180,255,${O})`),C.addColorStop(.55,`rgba(60,110,255,${O*.7})`),C.addColorStop(1,"rgba(40,80,255,0)")),t.fillStyle=C,t.beginPath(),t.moveTo(x-b,l),t.quadraticCurveTo(x-b*.6,l-S*.5,D-b*.25,l-S+T),t.quadraticCurveTo(D,l-S-4+T,D+b*.25,l-S+T),t.quadraticCurveTo(x+b*.6,l-S*.5,x+b,l),t.closePath(),t.fill()}}t.strokeStyle="rgba(180,220,255,0.55)",t.lineWidth=1;for(const h of i.rings){if(!h.enabled||h.innerConeHeight<=0)continue;const w=l-h.innerConeHeight*f,P=h.radius*f;t.beginPath(),t.ellipse(d+p*.2,w,P,P*.28,0,0,Math.PI*2),t.stroke()}t.fillStyle="rgba(220,230,255,0.85)",t.font=`${13*o}px system-ui, sans-serif`,t.fillText(`CPU 回退渲染 · ${tr[i.regimeCode]} · 火焰高 ${i.flameHeight.toFixed(1)} mm`,12*o,22*o),t.fillStyle=y,t.fillRect(12*o,30*o,16*o,16*o)}}class rr{mode="webgpu";renderer=null;detach=null;async init(t,a){this.renderer=await Gt.create(t),this.renderer.setStatsCallback(a),this.detach=this.renderer.attachControls(t)}start(t,a){this.renderer?.start(t,a)}stop(){this.renderer?.stop(),this.detach?.()}resetCamera(){this.renderer?.resetCamera()}}class ar{mode="cpu";renderer=new er;detach=null;init(t,a){this.renderer.setStatsCallback(a),this.detach=this.renderer.attachControls(t)}start(t,a){this.renderer.start(t,a)}stop(){this.renderer.stop(),this.detach?.()}resetCamera(){this.renderer.resetCamera()}}class nr{mode="webgpu";gpu=null;cpu=null;async init(t,a){try{this.gpu=new rr,await this.gpu.init(t,a)}catch(i){console.warn("[render] WebGPU 不可用，回退 CPU 渲染：",i),this.gpu=null,this.cpu=new ar,this.mode="cpu",this.cpu.init(t,a)}}start(t,a){this.gpu?this.gpu.start(t,a):this.cpu?.start(t,a)}stop(){this.gpu?.stop(),this.cpu?.stop()}resetCamera(){this.gpu?.resetCamera(),this.cpu?.resetCamera()}}function ir(){return new nr}async function sr(){const e=k(),t=Et();if(!e||!t){U("没有可保存的仿真结果","error");return}const a=A().burners.find(s=>s.id===e.burnerId),i=A().gases.find(s=>s.id===e.gasId),n={id:`exp-${Date.now()}-${Math.abs(t.paramsHash%1e4)}`,name:`${a?.name??"炉头"} × ${i?.name??"气源"} · α=${e.primaryAirRatio.toFixed(2)}`,createdAt:Date.now(),params:structuredClone(e),result:structuredClone(t),tags:[t.regime]};await yt(n),U(`已保存试验记录：${n.name}`,"ok")}function or(e){return new Promise((t,a)=>{const i=URL.createObjectURL(e),n=new Image;n.onload=()=>{const s=Math.min(1,960/Math.max(n.width,n.height)),o=Math.round(n.width*s),c=Math.round(n.height*s),d=r("canvas");d.width=o,d.height=c,d.getContext("2d").drawImage(n,0,0,o,c),URL.revokeObjectURL(i),t(d.toDataURL("image/jpeg",.82))},n.onerror=a,n.src=i})}const It={"normal-blue":"badge-blue",yellow:"badge-yellow",lift:"badge-purple",flashback:"badge-red"},ht={"normal-blue":"正常蓝焰",yellow:"黄焰",lift:"离焰",flashback:"回火"};let X=null;function Nt(e){const t=A();(!k()||k().burnerId!==t.selectedBurnerId)&&Q(t.selectedBurnerId,t.selectedGasId),H(e);const a=r("canvas",{class:"flame-canvas"}),i=r("div",{class:"render-stats muted"},"初始化渲染器…"),n=r("span",{class:"badge"},""),s=r("pre",{class:"verdict"},""),o=r("div",{class:"diag-table-wrap"}),c=r("div",{class:"metric-grid"}),d=r("div",{class:"card controls-card"},r("h2",{},"工况参数"),cr(),r("div",{class:"preset-row"},...["normal-blue","yellow","lift","flashback"].map(u=>r("button",{class:`btn preset ${It[u]}`,onclick:()=>{je(u),U(`已切换到「${ht[u]}」预置参数`,"info")}},ht[u]))),dr(),r("div",{class:"grid-2"},g("供气压力 (Pa)",E(k().supplyPressure,50,200,1e4,u=>G({supplyPressure:u}))),ur(),g("风向 (°)",K(k().windDirection,0,360,5,u=>G({windDirection:u}))),g("噪声种子",E(k().seed,1,0,2147483647,u=>G({seed:Math.round(u)})))),r("div",{class:"btn-row"},r("button",{class:"btn ghost",onclick:()=>Ye()},"🎲 换湍流形态（种子）"),r("button",{class:"btn",onclick:async()=>{const u=k(),y=A().burners.find(h=>h.id===u.burnerId),m=A().gases.find(h=>h.id===u.gasId),p=Ie(y,m,u,3);U(p.passed?"复现性自检通过：3 次仿真结果完全一致":`复现失败：字段 ${p.mismatchField} 不一致`,p.passed?"ok":"error")}},"复现性自检")),r("div",{class:"btn-row"},r("button",{class:"btn primary",onclick:()=>sr()},"💾 存入试验记录"))),l=r("div",{class:"card viewer-card"},r("div",{class:"viewer-head"},r("h2",{},"火焰体渲染（WGSL 光线步进）"),r("div",{class:"btn-row"},r("button",{class:"btn tiny ghost",onclick:()=>X?.resetCamera()},"重置视角"))),r("div",{class:"canvas-wrap"},a,r("div",{class:"canvas-overlay"},n)),i,r("h3",{},"判定结论"),s,c,r("h3",{},"分环诊断"),o);e.append(r("div",{class:"sim-grid"},l,d));const f=()=>{const u=Et(),y=k();!u||!y||(n.className=`badge ${It[u.regime]}`,n.textContent=ht[u.regime],s.textContent=u.verdict,H(c),c.append(Y("实际热负荷",`${u.actualLoad.toFixed(2)} kW`),Y("燃气流量",`${u.gasFlow.toFixed(3)} m³/h`),Y("一次空气量",`${u.primaryAirFlow.toFixed(2)} m³/h`),Y("火焰高度",`${u.flameHeight.toFixed(1)} mm`),Y("风偏位移",`${u.flameTilt.toFixed(1)} mm`),Y("离焰指数",u.metrics.liftIndex.toFixed(2),u.metrics.liftIndex>1),Y("回火指数",u.metrics.flashbackIndex.toFixed(2),u.metrics.flashbackIndex>1),Y("黄焰指数",u.metrics.yellowIndex.toFixed(2),u.metrics.yellowIndex>1)),H(o),o.append(r("table",{class:"data-table"},r("thead",{},r("tr",{},r("th",{},"环"),r("th",{},"孔数"),r("th",{},"出口流速 m/s"),r("th",{},"燃烧速度 m/s"),r("th",{},"v/Sl"),r("th",{},"内锥高 mm"),r("th",{},"工况"))),r("tbody",{},...u.rings.map(m=>r("tr",{},r("td",{},m.ringName),r("td",{},String(m.portCount)),r("td",{},m.exitVelocity.toFixed(3)),r("td",{},m.laminarSpeed.toFixed(3)),r("td",{},m.velocityRatio.toFixed(2)),r("td",{},m.innerConeHeight.toFixed(1)),r("td",{},r("span",{class:`badge ${It[m.regime]}`},ht[m.regime]))))))))};f(),Ft(f),X=ir(),Promise.resolve(X.init(a,u=>{i.textContent=u.gpuAvailable?`${X?.mode==="cpu"?"CPU 回退渲染（浏览器未提供 WebGPU）":"WebGPU 体渲染"} · ${u.fps} FPS · 帧耗时 ${u.frameMs}ms · 内部分辨率 ${lt(u.resolutionScale,0)}`:`CPU 回退渲染（浏览器未提供 WebGPU）· ${u.fps} FPS`,i.classList.toggle("fps-bad",u.gpuAvailable&&u.fps<28&&X?.mode==="webgpu")})).then(()=>X?.start(a,We))}function lr(){X?.stop(),X=null}function Y(e,t,a=!1){return r("div",{class:`metric-box ${a?"alarm":""}`},r("div",{class:"metric-value"},t),r("div",{class:"metric-label"},e))}function cr(){const e=A(),t=k(),a=r("select",{},...e.burners.map(n=>r("option",{value:n.id,selected:n.id===t.burnerId?"true":void 0},n.name)));a.addEventListener("change",()=>{Q(a.value,t.gasId),A().selectedBurnerId=a.value,Nt(document.getElementById("page-root"))});const i=r("select",{},...e.gases.map(n=>r("option",{value:n.id,selected:n.id===t.gasId?"true":void 0},n.name)));return i.addEventListener("change",()=>{Q(t.burnerId,i.value),Nt(document.getElementById("page-root"))}),r("div",{class:"grid-2"},g("炉头",a),g("气源",i))}function dr(){const e=k(),t=r("strong",{},e.primaryAirRatio.toFixed(2)),a=K(e.primaryAirRatio,.2,1.6,.01,i=>{G({primaryAirRatio:i}),t.textContent=i.toFixed(2)});return r("div",{class:"alpha-block"},r("div",{class:"range-head"},r("span",{},"一次空气比 α"),t),a,r("div",{class:"range-scale muted"},"0.2 富燃易黄焰　·　0.9 燃烧最快　·　1.6 过稀易离焰"))}function ur(){const e=k(),t=r("strong",{},`${e.windSpeed.toFixed(1)} m/s`),a=K(e.windSpeed,0,3,.05,i=>{G({windSpeed:i}),t.textContent=`${i.toFixed(1)} m/s`});return r("div",{},r("div",{class:"range-head"},r("span",{},"环境风速"),t),a)}const it=[[18,32,90],[40,110,190],[40,180,160],[200,200,70],[235,120,40],[220,50,30]];function mr(e){const t=Math.min(.9999,Math.max(0,e))*(it.length-1),a=Math.floor(t),i=t-a,n=it[a],s=it[Math.min(a+1,it.length-1)],o=Math.round(n[0]+(s[0]-n[0])*i),c=Math.round(n[1]+(s[1]-n[1])*i),d=Math.round(n[2]+(s[2]-n[2])*i);return`rgb(${o},${c},${d})`}function pr(e){const t=A();k()||Q(t.selectedBurnerId,t.selectedGasId),H(e);const a=r("div",{class:"heat-wrap"}),i=()=>{H(a);const n=k(),s=Et(),o=r("div",{class:"card controls-card"},r("h2",{},"锅具与工况"),r("div",{class:"grid-2"},g("锅底高度 (mm，0=无锅)",E(n.potHeight,1,0,160,d=>G({potHeight:d}))),g("锅底直径 (mm)",E(n.potDiameter,5,80,420,d=>G({potDiameter:d}))),g("一次空气比 α",K(n.primaryAirRatio,.2,1.6,.01,d=>G({primaryAirRatio:d}))),g("环境风速 (m/s)",K(n.windSpeed,0,3,.05,d=>G({windSpeed:d})))),r("div",{class:"info-box"},r("strong",{},"热效率模型"),r("p",{class:"muted"},"以各火孔环为高斯热流斑，按面积分配吸收功率；效率受工况惩罚（黄焰 0.82 / 离焰 0.60 / 回火 0.45）、锅高匹配度与风损共同决定。")),r("h3",{},"估算结果"),r("div",{class:"metric-grid"},ft("估算热效率",lt(s.thermalEfficiency),s.thermalEfficiency<.4),ft("有效受热功率",`${s.absorbedPower.toFixed(2)} kW`),ft("平均热流密度",`${s.avgHeatFlux.toFixed(1)} kW/m²`),ft("峰值热流密度",`${s.peakHeatFlux.toFixed(1)} kW/m²`,s.peakHeatFlux>120))),c=r("div",{class:"card visual-card"},r("h2",{},"锅底热流分布"),n.potHeight<=0?r("div",{class:"empty-tip"},"当前未放置锅（锅底高度=0），调高锅底高度查看热流分布。"):r("div",{class:"heat-visuals"},hr(s.heatProfile,n.potDiameter),fr(s.heatProfile),gr()),br(s));a.append(o,c)};e.append(a),i(),Ft(i)}function ft(e,t,a=!1){return r("div",{class:`metric-box ${a?"alarm":""}`},r("div",{class:"metric-value"},t),r("div",{class:"metric-label"},e))}function hr(e,t){const a=r("canvas",{class:"heatmap"}),i=320;a.width=i,a.height=i;const n=a.getContext("2d"),s=i/2,o=s-8;let c=1;for(const d of e)c=Math.max(c,d);for(let d=e.length-1;d>=0;d--){const l=o*(d/(e.length-1))+(d===0?.01:0);n.beginPath(),n.arc(s,s,Math.max(.5,l),0,Math.PI*2),n.fillStyle=mr(e[d]/c),n.fill()}return n.beginPath(),n.arc(s,s,o,0,Math.PI*2),n.strokeStyle="rgba(230,235,245,0.7)",n.lineWidth=2,n.stroke(),n.strokeStyle="rgba(255,255,255,0.25)",n.lineWidth=1,n.beginPath(),n.moveTo(s-o,s),n.lineTo(s+o,s),n.moveTo(s,s-o),n.lineTo(s,s+o),n.stroke(),n.fillStyle="rgba(230,235,245,0.85)",n.font="12px system-ui",n.fillText(`锅底 Ø${t}mm`,10,i-10),a}function fr(e){const i=document.createElementNS("http://www.w3.org/2000/svg","svg");i.setAttribute("viewBox","0 0 340 240"),i.setAttribute("class","profile-svg");const n=34,s=Math.max(...e,1),o=e.map((m,p)=>{const h=n+p/(e.length-1)*(340-n*2),w=240-n-m/s*(240-n*2);return[h,w]}),c=o.map((m,p)=>`${p===0?"M":"L"}${m[0].toFixed(1)},${m[1].toFixed(1)}`).join(" "),d=`${c} L${o[o.length-1][0].toFixed(1)},${240-n} L${o[0][0].toFixed(1)},${240-n} Z`,l=document.createElementNS("http://www.w3.org/2000/svg","defs");l.innerHTML=`<linearGradient id="pg" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="rgba(235,120,40,0.55)"/><stop offset="1" stop-color="rgba(40,110,190,0.08)"/></linearGradient>`,i.append(l);const f=document.createElementNS("http://www.w3.org/2000/svg","path");f.setAttribute("d",d),f.setAttribute("fill","url(#pg)"),i.append(f);const u=document.createElementNS("http://www.w3.org/2000/svg","path");u.setAttribute("d",c),u.setAttribute("fill","none"),u.setAttribute("stroke","#ffb066"),u.setAttribute("stroke-width","2.2"),i.append(u);const y=(m,p,h,w="middle")=>{const P=document.createElementNS("http://www.w3.org/2000/svg","text");P.setAttribute("x",String(m)),P.setAttribute("y",String(p)),P.setAttribute("fill","#9aa6ba"),P.setAttribute("font-size","11"),P.setAttribute("text-anchor",w),P.textContent=h,i.append(P)};return y(340/2,232,"归一化半径（中心 → 锅沿）"),y(12,240/2,`峰值 ${s.toFixed(1)}`,"start"),y(12,240-n,"0","start"),i}function gr(){return r("div",{class:"legend"},r("span",{class:"muted"},"低"),...it.map(e=>r("span",{class:"legend-cell",style:`background:rgb(${e[0]},${e[1]},${e[2]})`})),r("span",{class:"muted"},"高（kW/m²）"))}function br(e){return e?r("table",{class:"data-table"},r("thead",{},r("tr",{},r("th",{},"环"),r("th",{},"出口流速 m/s"),r("th",{},"内锥高 mm"),r("th",{},"工况"))),r("tbody",{},...e.rings.map(t=>r("tr",{},r("td",{},t.ringName),r("td",{},t.exitVelocity.toFixed(3)),r("td",{},t.innerConeHeight.toFixed(1)),r("td",{},t.regime))))):r("div")}const Tt={"normal-blue":{name:"正常蓝焰",cls:"text-blue"},yellow:{name:"黄焰",cls:"text-yellow"},lift:{name:"离焰",cls:"text-purple"},flashback:{name:"回火",cls:"text-red"}};function yr(e){const t=A();k()||Q(t.selectedBurnerId,t.selectedGasId),H(e);const a=r("select",{class:"record-picker"});let i=t.records[0]??null;const n=r("div",{class:"compare-wrap"}),s=()=>{H(n);const o=k(),c=Et(),d=a.value;a.replaceChildren(),a.append(r("option",{value:""},"— 当前仿真（未保存）—"));for(const M of A().records)a.append(r("option",{value:M.id},M.name));a.value=i?.id??d??"";const l=a.value?A().records.find(M=>M.id===a.value)??null:null;l&&(i=l);const f=l?.result??c,u=l?.params??o;if(!f||!u){n.append(r("div",{class:"empty-tip"},"暂无可对比的仿真数据，请先到仿真页运行一次。"));return}const y=r("strong",{},"0.55"),m=r("strong",{},"1.00"),p=r("strong",{},"0"),h=r("strong",{},"0");let w=.55,P=1,z=0,q=0;const x=r("div",{class:"overlay-stage"}),R=vr(f.flameHeight,f.regime,f.color,u.windSpeed),S=r("div",{class:"photo-layer"});x.append(R,S);const b=()=>{S.style.opacity=String(w),S.style.transform=`translate(${z}px, ${q}px) scale(${P})`},D=r("input",{type:"file",accept:"image/*",style:"display:none"});D.addEventListener("change",async()=>{const M=D.files?.[0];if(!M)return;const tt=await or(M);if(l){const dt={...l,photo:{dataUrl:tt,note:l.photo?.note??M.name}};await yt(dt),i=dt,U("实测照片已存入该试验记录","ok")}else S.replaceChildren(r("img",{src:tt,alt:"实测照片"})),U("当前仿真未保存，照片仅本次预览；保存记录后可永久附加","info");s()}),l?.photo?.dataUrl&&S.replaceChildren(r("img",{src:l.photo.dataUrl,alt:"实测照片"})),b();const T=r("textarea",{rows:"3",placeholder:"记录仿真与实测的形态差异，例如：实测外焰偏长约 10%，根部蓝色区域一致…"});T.value=l?.compareNote??"",T.addEventListener("change",async()=>{l&&(await yt({...l,compareNote:T.value}),U("对比备注已保存","ok"))});const O=r("div",{class:"card controls-card"},r("h2",{},"叠加对比"),g("选择试验",a),r("div",{class:"btn-row"},r("button",{class:"btn primary",onclick:()=>D.click()},"📷 上传/替换实测照片"),D,l?r("button",{class:"btn ghost",onclick:()=>{if(confirm("移除该记录的实测照片？")&&l.photo){const{photo:M,...tt}=l;yt(tt).then(()=>s())}}},"移除照片"):""),gt("照片透明度",y,M=>{w=M,y.textContent=M.toFixed(2),b()},.05,1,.55,.01),gt("照片缩放",m,M=>{P=M,m.textContent=M.toFixed(2),b()},.4,2,1,.01),gt("水平偏移 px",p,M=>{z=M,p.textContent=String(M),b()},-120,120,0,1),gt("垂直偏移 px",h,M=>{q=M,h.textContent=String(M),b()},-120,120,0,1),r("div",{class:"info-box"},r("strong",{},"当前仿真工况"),r("p",{},`火焰高度 ${f.flameHeight.toFixed(1)} mm · 风偏 ${f.flameTilt.toFixed(1)} mm · α=${u.primaryAirRatio.toFixed(2)}`),r("p",{class:Tt[f.regime].cls},Tt[f.regime].name)),r("h3",{},"对比结论备注"),T,l?r("p",{class:"muted"},`照片与备注绑定在记录「${l.name}」上，存于 IndexedDB`):r("p",{class:"muted"},"提示：先在仿真页把当前工况存入试验记录，再从上方选择该记录，即可永久附加照片。")),C=r("div",{class:"card visual-card"},r("h2",{},"仿真/实测叠加视图"),x,r("div",{class:"overlay-legend"},r("span",{class:"legend-sim"},"蓝色轮廓 = 仿真火焰形态"),r("span",{class:"legend-photo"},"照片层 = 台架实测（可调透明度对齐）")));n.append(C,O)};a.addEventListener("change",s),e.append(n),s(),Ft(s)}function gt(e,t,a,i,n,s,o){const c=K(s,i,n,o,a);return r("div",{},r("div",{class:"range-head"},r("span",{},e),t),c)}function vr(e,t,a,i){const n=r("div",{class:"sim-layer"}),s=document.createElementNS("http://www.w3.org/2000/svg","svg");s.setAttribute("viewBox","0 0 240 300"),s.setAttribute("class","sim-flame-svg");const o=268,c=Math.min(220,e*1.6),d=i*14,l=`${Math.round(a.r*255)},${Math.round(a.g*255)},${Math.round(a.b*255)}`,f=document.createElementNS("http://www.w3.org/2000/svg","path"),u=120+d,y=`M 70 ${o}
    C 58 ${o-c*.45}, ${95+d} ${o-c*.85}, ${u} ${o-c}
    C ${145+d} ${o-c*.85}, 182 ${o-c*.45}, 170 ${o} Z`;f.setAttribute("d",y),f.setAttribute("fill",`rgba(${l},0.18)`),f.setAttribute("stroke",`rgba(${l},0.95)`),f.setAttribute("stroke-width","2.4"),f.setAttribute("stroke-dasharray",t==="lift"?"7 5":"none"),s.append(f);const m=document.createElementNS("http://www.w3.org/2000/svg","path");m.setAttribute("d",`M 92 ${o} L 120 ${o-c*.38} L 148 ${o} Z`),m.setAttribute("fill","rgba(140,190,255,0.25)"),m.setAttribute("stroke","rgba(170,210,255,0.8)"),m.setAttribute("stroke-width","1.4"),s.append(m);const p=document.createElementNS("http://www.w3.org/2000/svg","line");p.setAttribute("x1","48"),p.setAttribute("x2","192"),p.setAttribute("y1",String(o)),p.setAttribute("y2",String(o)),p.setAttribute("stroke","rgba(220,228,245,0.7)"),p.setAttribute("stroke-width","2"),s.append(p);const h=document.createElementNS("http://www.w3.org/2000/svg","text");return h.setAttribute("x","120"),h.setAttribute("y","24"),h.setAttribute("fill","#cdd7ea"),h.setAttribute("font-size","13"),h.setAttribute("text-anchor","middle"),h.textContent=`仿真轮廓 · 焰高 ${e.toFixed(1)}mm${t==="flashback"?" · 回火（焰面贴近火孔）":""}`,s.append(h),n.append(s),n}const Rt={"normal-blue":"正常蓝焰",yellow:"黄焰",lift:"离焰",flashback:"回火"};function xr(e){const t=e.map((i,n)=>{const s=i.params,o=i.result;return`<tr>
<td>${n+1}</td>
<td>${nt(i.name)}</td>
<td>${vt(i.createdAt)}</td>
<td>${s.primaryAirRatio.toFixed(2)}</td>
<td>${s.supplyPressure}</td>
<td>${s.windSpeed.toFixed(1)}</td>
<td>${o.actualLoad.toFixed(2)}</td>
<td>${o.flameHeight.toFixed(1)}</td>
<td><b>${Rt[o.regime]??o.regime}</b></td>
<td>${o.metrics.liftIndex.toFixed(2)} / ${o.metrics.flashbackIndex.toFixed(2)} / ${o.metrics.yellowIndex.toFixed(2)}</td>
<td>${lt(o.thermalEfficiency)}</td>
</tr>`}).join(""),a=e.map(i=>{const n=i.params,s=i.result,o=s.rings.map(d=>`<tr><td>${nt(d.ringName)}</td><td>${d.portCount}</td><td>${d.exitVelocity.toFixed(3)}</td>
<td>${d.laminarSpeed.toFixed(3)}</td><td>${d.velocityRatio.toFixed(2)}</td><td>${d.innerConeHeight.toFixed(1)}</td>
<td>${Rt[d.regime]??d.regime}</td></tr>`).join(""),c=i.photo?.dataUrl?`<img class="report-photo" src="${i.photo.dataUrl}" alt="实测照片"/>`:'<em class="muted">未附实测照片</em>';return`<section class="report-section">
<h3>${nt(i.name)}</h3>
<p class="muted">编号 ${i.id} · ${vt(i.createdAt)} · 标签：${i.tags.join(", ")}</p>
<div class="report-grid">
  <div><h4>输入参数</h4>
    <ul>
      <li>一次空气比 α：${n.primaryAirRatio.toFixed(2)}</li>
      <li>供气压力：${n.supplyPressure} Pa</li>
      <li>风速：${n.windSpeed.toFixed(1)} m/s（风向 ${n.windDirection}°）</li>
      <li>锅底：高 ${n.potHeight} mm，直径 ${n.potDiameter} mm</li>
      <li>参数指纹：#${s.paramsHash.toString(16).padStart(8,"0")}</li>
    </ul>
  </div>
  <div><h4>仿真结果</h4>
    <ul>
      <li>工况判定：<b>${Rt[s.regime]??s.regime}</b></li>
      <li>热负荷：${s.actualLoad.toFixed(2)} kW；燃气流量：${s.gasFlow.toFixed(3)} m³/h</li>
      <li>火焰高度：${s.flameHeight.toFixed(1)} mm；风偏：${s.flameTilt.toFixed(1)} mm</li>
      <li>热效率：${lt(s.thermalEfficiency)}；吸收功率：${s.absorbedPower.toFixed(2)} kW</li>
    </ul>
  </div>
</div>
<table class="report-table"><thead><tr><th>环</th><th>孔数</th><th>出口流速</th><th>燃烧速度</th><th>v/Sl</th><th>内锥高mm</th><th>工况</th></tr></thead>
<tbody>${o}</tbody></table>
<h4>判定说明</h4><pre class="verdict-text">${nt(s.verdict)}</pre>
<h4>实测照片</h4>${c}
${i.compareNote?`<h4>对比备注</h4><p>${nt(i.compareNote)}</p>`:""}
</section>`}).join("");return`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>燃气灶火焰仿真对比报告</title>
<style>
body{font-family:system-ui,"Microsoft YaHei",sans-serif;margin:32px;color:#1c2330;background:#fff}
h1{border-bottom:3px solid #2b6cb0;padding-bottom:8px}
table{border-collapse:collapse;width:100%;margin:12px 0;font-size:13px}
th,td{border:1px solid #c7d0de;padding:6px 8px;text-align:center}
th{background:#eef3fa}
.report-section{border:1px solid #d4dce8;border-radius:10px;padding:16px 20px;margin:18px 0;page-break-inside:avoid}
.report-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.report-photo{max-width:320px;border:1px solid #999;border-radius:6px}
.verdict-text{white-space:pre-wrap;background:#f6f8fb;padding:10px;border-radius:6px;font-family:inherit}
.muted{color:#68738a}.report-table{font-size:12px}
ul{margin:6px 0;padding-left:20px}
@media print{body{margin:10mm}.report-section{border-color:#999}}
</style></head><body>
<h1>燃气灶火焰形态仿真 · 对比报告</h1>
<p class="muted">生成时间 ${vt(Date.now())} · 共 ${e.length} 组试验 · 指数列依次为 离焰/回火/黄焰（&gt;1 触发）</p>
<table><thead><tr><th>#</th><th>试验名称</th><th>时间</th><th>α</th><th>压力Pa</th><th>风速</th><th>负荷kW</th><th>焰高mm</th><th>工况</th><th>三项指数</th><th>热效率</th></tr></thead>
<tbody>${t}</tbody></table>
${a}
</body></html>`}function nt(e){return e.replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[t])}function _t(e){H(e);const t=A().records,a=r("div",{class:"records-toolbar"},r("h2",{},`试验记录（${t.length} 组）`),r("div",{class:"btn-row"},r("button",{class:"btn primary",disabled:t.length?void 0:"true",onclick:()=>oe(t)},"📄 生成对比报告"),r("button",{class:"btn",disabled:t.length?void 0:"true",onclick:()=>$r()},"导出 JSON"),(()=>{const n=r("input",{type:"file",accept:"application/json",class:"hidden-file"});return n.addEventListener("change",()=>Mr(n)),r("label",{class:"btn ghost file-label"},"导入 JSON",n)})()));if(t.length===0){e.append(a,r("div",{class:"card empty-tip"},r("p",{},"还没有试验记录。"),r("button",{class:"btn primary",onclick:()=>Mt("sim")},"去仿真页运行第一组试验 →")));return}const i=r("div",{class:"card"},r("table",{class:"data-table records-table"},r("thead",{},r("tr",{},r("th",{},"试验名称"),r("th",{},"时间"),r("th",{},"α"),r("th",{},"负荷 kW"),r("th",{},"焰高 mm"),r("th",{},"工况"),r("th",{},"热效率"),r("th",{},"照片"),r("th",{},"操作"))),r("tbody",{},...t.map(n=>wr(n,e)))));e.append(a,i)}function wr(e,t){const a=e.params,i=e.result;return r("tr",{},r("td",{},r("strong",{},e.name)),r("td",{class:"muted"},vt(e.createdAt)),r("td",{},a.primaryAirRatio.toFixed(2)),r("td",{},i.actualLoad.toFixed(2)),r("td",{},i.flameHeight.toFixed(1)),r("td",{},r("span",{class:`badge ${Sr(e.result.regime)}`},Tt[e.result.regime].name)),r("td",{},lt(i.thermalEfficiency)),r("td",{},e.photo?.dataUrl?"✅":"—"),r("td",{},r("div",{class:"btn-row tight"},r("button",{class:"btn tiny",onclick:()=>{ie(e.params),U("已回放该组参数，可在仿真页查看对应火焰","ok"),Mt("sim")}},"回放"),r("button",{class:"btn tiny ghost",onclick:()=>oe([e])},"报告"),r("button",{class:"btn tiny danger",onclick:async()=>{confirm(`删除记录「${e.name}」？`)&&(await ze(e.id),_t(t))}},"删除"))))}function Sr(e){return{"normal-blue":"badge-blue",yellow:"badge-yellow",lift:"badge-purple",flashback:"badge-red"}[e]??"badge-blue"}function oe(e){const t=xr(e),a=new Blob([t],{type:"text/html;charset=utf-8"}),i=URL.createObjectURL(a);r("a",{href:i,download:`火焰仿真对比报告-${Date.now()}.html`}).click(),setTimeout(()=>URL.revokeObjectURL(i),4e3),U(`已生成 ${e.length} 组试验的对比报告（可浏览器打印为 PDF）`,"ok")}async function $r(){const e=await V.export(!0),t=new Blob([e],{type:"application/json;charset=utf-8"}),a=URL.createObjectURL(t);r("a",{href:a,download:`火焰试验记录-${Date.now()}.json`}).click(),setTimeout(()=>URL.revokeObjectURL(a),4e3),U("JSON 已导出","ok")}async function Mr(e){const t=e.files?.[0];if(t)try{const a=await t.text(),i=JSON.parse(a);if(!Array.isArray(i.records))throw new Error("文件中找不到 records 数组");let n=0;for(const s of i.records)!s.id||!s.params||!s.result||(await V.save(s),n++);U(`成功导入 ${n} 条试验记录`,"ok"),await ae(),_t(document.getElementById("page-root"))}catch(a){U(`导入失败：${a.message}`,"error")}finally{e.value=""}}const Er=[{route:"sim",label:"火焰仿真",icon:"🔥"},{route:"burners",label:"炉头",icon:"🔩"},{route:"gases",label:"气源",icon:"⛽"},{route:"layout",label:"火孔布置",icon:"🕳️"},{route:"heat",label:"锅底受热",icon:"🍳"},{route:"compare",label:"实测对比",icon:"📷"},{route:"records",label:"试验记录",icon:"📋"}];function Fr(e){return r("nav",{class:"side-nav"},r("div",{class:"brand"},r("div",{class:"brand-mark"},"灶"),r("div",{},r("strong",{},"燃气灶火焰仿真"),r("small",{class:"muted"},"WebGPU 体渲染 · 检测系统"))),...Er.map(t=>r("button",{class:`nav-item ${t.route===e?"active":""}`,onclick:()=>Mt(t.route)},r("span",{class:"nav-icon"},t.icon),r("span",{},t.label))),r("div",{class:"nav-footer muted"},r("span",{},"确定性物理模型"),r("span",{},"IndexedDB 本地存储")))}function Ar(e,t){switch(e!=="sim"&&lr(),e){case"burners":Z(t);break;case"gases":ct(t);break;case"layout":Xe(t);break;case"sim":Nt(t);break;case"heat":pr(t);break;case"compare":yr(t);break;case"records":_t(t);break}}async function Pr(){const e=document.getElementById("app"),t=r("div",{class:"boot-loading"},"正在初始化 IndexedDB 与种子数据…");e.append(t),await Se(),await ae();const a=A();a.burners[0]&&a.gases[0]&&Q(a.burners[0].id,a.gases[0].id),t.remove();const i=r("main",{id:"page-root",class:"page-root"}),n=r("div",{class:"app-shell"});e.append(n,i);const s=()=>{const o=Ot();n.replaceChildren(Fr(o)),i.replaceChildren(),Ar(o,i)};Ue(s),s()}Pr().catch(e=>{console.error(e),document.getElementById("app").replaceChildren(r("div",{class:"fatal"},r("h2",{},"系统启动失败"),r("pre",{},String(e?.message??e))))});
//# sourceMappingURL=index-Di7VoNoS.js.map
