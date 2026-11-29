import { pythonWorker } from './python-worker.js';
const FILES=['pyodide.js','pyodide.asm.js','pyodide.asm.wasm','python_stdlib.zip','pyodide-lock.json'];
let assetPromise;
async function assets(){
  if(!assetPromise)assetPromise=Promise.all(FILES.map(async name=>{
    // A data suffix avoids archive-download integrations intercepting fetch().
    const res=await fetch(`/python/${name==='python_stdlib.zip'?'python_stdlib.data':name}`,{credentials:'omit'});
    if(!res.ok)throw new Error('Python download failed. Check your connection and retry.');
    const data=await res.arrayBuffer();if(!data.byteLength)throw new Error('A Python runtime file was empty. Check whether a download extension intercepted it, then retry.');
    return [name,data];
  })).catch(e=>{assetPromise=null;throw e;});
  return assetPromise;
}
export function createRunner(onEvent){
  let frame,channel,timer,finish,generation=0;
  const reset=()=>{clearTimeout(timer);channel?.port1.close();channel=null;frame?.remove();frame=null;};
  const stop=()=>{generation++;const done=finish;finish=null;reset();onEvent({type:'stopped'});done?.({stopped:true});};
  return {stop,async run(input,tests=[],entry='main.py'){
    stop();const current=generation;
    const files=typeof input==='string'?{'main.py':input}:input;
    const allowed=['main.py','utils.py','test.py'];
    if(!files||typeof files!=='object'||Array.isArray(files)||Object.keys(files).length>3||Object.entries(files).some(([name,code])=>!allowed.includes(name)||typeof code!=='string')||!allowed.includes(entry)||typeof files[entry]!=='string')throw new Error('Use up to three Python files: main.py, utils.py and test.py.');
    if(Object.values(files).reduce((n,code)=>n+code.length,0)>30000)throw new Error('Code is limited to 30,000 characters across the three files.');
    const code=files[entry];
    onEvent({type:'loading'});
    const runtime=await assets();if(generation!==current)return {stopped:true};
    return new Promise(resolve=>{
      finish=resolve;frame=document.createElement('iframe');
      frame.setAttribute('sandbox','allow-scripts');frame.setAttribute('aria-hidden','true');
      frame.title='Isolated Python runner';frame.hidden=true;
      // Without allow-same-origin the frame and blob worker have an opaque origin.
      // CSP prevents external network access, including through Python's JS bridge.
      const source=`(${pythonWorker.toString()})()`;
      const boot=`addEventListener('message',function start(e){if(e.source!==parent||!e.ports[0])return;removeEventListener('message',start);const port=e.ports[0];try{const url=URL.createObjectURL(new Blob([${JSON.stringify(source)}],{type:'text/javascript'}));const worker=new Worker(url);worker.onmessage=x=>port.postMessage(x.data);worker.onerror=x=>port.postMessage({type:'error',text:x.message});worker.postMessage(e.data);}catch(x){port.postMessage({type:'error',text:'Sandbox initialization: '+x.message});}});`;
      frame.srcdoc=`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob: 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'; img-src 'none'; style-src 'none'; base-uri 'none'; form-action 'none'"><body><script>${boot.replace(/<\/script/gi,'<\\/script')}<\/script>`;
      channel=new MessageChannel();let count=0,ready=false;
      const end=result=>{finish=null;reset();resolve(result);};
      channel.port1.onmessage=e=>{
        if(++count>300){const error={type:'error',error:true,text:'Runner output limit reached.'};onEvent(error);end(error);return;}
        const m=e.data;if(!m||!['ready','output','done','error'].includes(m.type))return;
        if(m.type==='output'&&(typeof m.text!=='string'||m.text.length>8000))return;
        if(m.type==='ready'){
          if(ready)return;ready=true;
          clearTimeout(timer);timer=setTimeout(()=>{const error={type:'error',error:true,text:'Stopped after 5 seconds. Check for an infinite loop.'};onEvent(error);end(error);},5000);
        }
        onEvent(m);if(m.type==='done'||m.type==='error')end(m);
      };
      frame.onload=()=>{frame?.contentWindow.postMessage({assets:runtime,code,files,entry,tests},'*',[channel.port2]);};
      document.body.appendChild(frame);
      timer=setTimeout(()=>{const error={type:'error',error:true,text:'Python took too long to load. Please retry.'};onEvent(error);end(error);},120000);
    });
  }};
}
