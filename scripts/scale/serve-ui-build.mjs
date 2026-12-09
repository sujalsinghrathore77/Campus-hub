import fs from 'node:fs/promises';import path from 'node:path';
const ref=process.argv[2];if(!['6d206b6','b2ddc8c','e12ce96','177c8a6','current','retirement-baseline'].includes(ref))throw Error('Unknown retained build');
const qa='../../work/scale-qa';
if(ref==='current'){await fs.copyFile('../../work/scale-after-index.html',qa+'/index.html');}
else if(ref==='retirement-baseline'){let s=await fs.readFile('../../work/scale-after-index.html','utf8');s=s.replace('index-8qoIsnmf.js','index-D3wwmQdv.js');await fs.writeFile(qa+'/index.html',s);}
else{const dir='../nat-contention-milestone/commits/'+ref+'/dist';await fs.cp(dir+'/assets',qa+'/assets',{recursive:true});let s=await fs.readFile(dir+'/index.html','utf8');s=s.replace('<head>','<head><script>window.Date=new Proxy(Date,{construct(t,a){return Reflect.construct(t,a.length?a:[1794718800000])},get(t,p){return p==="now"?()=>1794718800000:Reflect.get(t,p)}});</script>');await fs.writeFile(qa+'/index.html',s);}
console.log('Serving retained build '+ref+' at5194; fixed app clock1794718800000');
