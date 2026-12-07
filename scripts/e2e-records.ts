// 端到端：保存 3 组不同工况记录，验证 IndexedDB 持久化与回放
const tabs = await (await fetch('http://127.0.0.1:9223/json')).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id=0; const pend=new Map();
await new Promise(r=>ws.onopen=r);
ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}};
const send=(me,p={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method:me,params:p}));});
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:1500,height:950,deviceScaleFactor:1,mobile:false});
await send('Page.navigate',{url:'http://127.0.0.1:5199/#/sim'});
async function ev(expr){ const r=await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true}); return r.result.result.value; }
await new Promise(r=>setTimeout(r,7000));

// 依次切换 3 个预置并保存
for (const idx of [0,1,2]) {
  await ev(`document.querySelectorAll('.preset-row .btn.preset')[${idx}].click()`);
  await new Promise(r=>setTimeout(r,2000));
  await ev(`document.querySelector('.controls-card .btn.primary').click()`);
  await new Promise(r=>setTimeout(r,1200));
}
// 跳到记录页查数量
await send('Page.navigate',{url:'http://127.0.0.1:5199/#/records'});
await new Promise(r=>setTimeout(r,2500));
const res = await ev(`JSON.stringify({
  rows: document.querySelectorAll('.records-table tbody tr').length,
  title: document.querySelector('.records-toolbar h2')?.textContent,
  reportBtn: !!document.querySelector('.btn.primary'),
  badges: [...document.querySelectorAll('.records-table .badge')].map(b=>b.textContent),
})`);
console.log('记录页:', res);
ws.close();
