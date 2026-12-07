// 长连接：一次 WS 会话内顺序截取所有路由，连接不中断避免 headless 退出
const port = process.argv[2] || '9223';
const dir = 'C:/Users/Administrator/AppData/Local/Temp/shots';
const fs = await import('node:fs');
fs.mkdirSync(dir, { recursive: true });
const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const tab = tabs.find((t) => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id=0; const pend=new Map();
await new Promise(r=>ws.onopen=r);
ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}};
const send=(me,p={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method:me,params:p}));});
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride',{width:1500,height:950,deviceScaleFactor:1,mobile:false});

const routes = ['sim','burners','gases','layout','heat','compare','records'];
for (const route of routes) {
  await send('Page.navigate',{url:`http://127.0.0.1:5199/#/${route}`});
  await new Promise(r=>setTimeout(r,5500));
  const sh=await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(`${dir}/${route}.png`, Buffer.from(sh.result.data,'base64'));
  const probe=await send('Runtime.evaluate',{expression:`JSON.stringify({cards:document.querySelectorAll('.card').length, stats:(document.querySelector('.render-stats')||{}).textContent||''})`,returnByValue:true});
  console.log(route, probe.result.result.value);
}
console.log('DONE');
ws.close();
