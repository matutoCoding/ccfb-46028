// 通过持久 CDP 跑 test-harness，读最终 title（含全部 PASS/FAIL）
const tabs = await (await fetch('http://127.0.0.1:9223/json')).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id=0; const pend=new Map();
await new Promise(r=>ws.onopen=r);
ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}};
const send=(me,p={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method:me,params:p}));});
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate',{url:'http://127.0.0.1:5199/test-harness.html'});
await new Promise(r=>setTimeout(r,9000));
const r = await send('Runtime.evaluate',{expression:`JSON.stringify({title:document.title, text:document.getElementById('out').textContent})`,returnByValue:true});
console.log(r.result.result.value);
ws.close();
