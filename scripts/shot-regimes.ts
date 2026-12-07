// 单连接完成：导航→逐预置点击→读 badge→截图
const fs = await import('node:fs');
const dir = 'C:/Users/Administrator/AppData/Local/Temp/regimes2';
fs.mkdirSync(dir, { recursive: true });
const tabs = await (await fetch('http://127.0.0.1:9223/json')).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id=0; const pend=new Map();
await new Promise(r=>ws.onopen=r);
ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}};
const send=(me,p={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method:me,params:p}));});
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:1500,height:950,deviceScaleFactor:1,mobile:false});
await send('Page.navigate',{url:'http://127.0.0.1:5199/#/sim'});
await new Promise(r=>setTimeout(r,7000));

const names = ['normal-blue','yellow','lift','flashback'];
for (let idx=0; idx<4; idx++) {
  const click = await send('Runtime.evaluate',{expression:`(function(){
    const b=document.querySelectorAll('.preset-row .btn.preset');
    if(!b.length) return 'no-btns';
    b[${idx}].click(); return 'ok';
  })()`,returnByValue:true});
  await new Promise(r=>setTimeout(r,3000));
  const badge = await send('Runtime.evaluate',{expression:`document.querySelector('.canvas-overlay .badge')?.textContent || 'NONE'`,returnByValue:true});
  const sh=await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(`${dir}/${names[idx]}.png`, Buffer.from(sh.result.data,'base64'));
  console.log(names[idx], click.result.result.value, '=>', badge.result.result.value);
}
ws.close();
