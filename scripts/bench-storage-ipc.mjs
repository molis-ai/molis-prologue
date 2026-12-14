// Compare equivalent binary bodies in separate processes. This measures JS IPC preparation, not WebView transport.
import {spawnSync} from "node:child_process";
import {deepStrictEqual} from "node:assert";
import {encodeBase64,decodeBase64,bytesToLatin1} from "../packages/sdk/src/kernel/core/base64.ts";
const [kind,length]=process.argv.slice(2);
if(!kind){
  for (const size of [65536,1048576]) for(const k of ["numbers","latin1","base64","binary"]){
    const r=spawnSync(process.execPath,[import.meta.filename,k,String(size)],{encoding:"utf8"});
    if(r.status)throw new Error(r.stderr);
    console.log(r.stdout.trim());
  }
}else{
  const b=new Uint8Array(Number(length));
  for(let i=0;i<b.length;++i)b[i]=(i*211+17)&255;
  const encode=kind==="numbers"?()=>JSON.stringify(Array.from(b)):kind==="binary"?()=>b.buffer.slice(0):kind==="latin1"?()=>JSON.stringify(btoa(bytesToLatin1(b))):()=>JSON.stringify(encodeBase64(b));
  const decode=kind==="numbers"?wire=>new Uint8Array(JSON.parse(wire)):kind==="binary"?wire=>new Uint8Array(wire):wire=>decodeBase64(JSON.parse(wire));
  const ms=[],baseline=process.resourceUsage().maxRSS;let size;
  for(let n=0;n<10;n++){
    const start=performance.now();
    const wire=encode(), value=decode(wire);
    if(n)ms.push(performance.now()-start);
    deepStrictEqual(value,b);
    size=typeof wire==="string"?Buffer.byteLength(wire):wire.byteLength;
  }
  console.log(JSON.stringify({kind,body:b.length,wire:size,medianMs:+ms.sort((a,b)=>a-b)[4].toFixed(3),maxRSSKiB:process.resourceUsage().maxRSS,growthKiB:process.resourceUsage().maxRSS-baseline}));
}