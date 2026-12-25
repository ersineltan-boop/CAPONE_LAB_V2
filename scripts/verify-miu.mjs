import {setTimeout as wait} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
const root="https://www.miumiu.com/us/en/shoes/c/10207US", origin=new URL(root).origin;
const started=new Date().toISOString(), rows=[], groups=new Map(), categories=new Map(), issues=[];
const hash=t=>createHash("sha256").update(t).digest("hex");
const guard=(ok,msg)=>{if(!ok)throw new Error(msg)};
async function read(u){
 guard(rows.length<205&&new URL(u).origin===origin,"bound");
 if(rows.length)await wait(1550);
 const r=await fetch(u,{redirect:"manual",signal:AbortSignal.timeout(25000)});
 guard(r.ok&&r.url===u,"HTTP "+r.status+" at "+new Date().toISOString());
 const doc=await r.text();
 guard(!/<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption|vercel security checkpoint)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|captcha-delivery|checking your browser|unusual traffic/i.test(doc),"stop on challenge "+new Date().toISOString());
 const graphs=[];
 const html=doc.replace(/<!--[\s\S]*?-->|<(style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi," ").replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi,(_,attrs,raw)=>{
   if(/type=["']application\/ld\+json["']/i.test(attrs)){
     for(const n of [JSON.parse(raw)].flat())for(const v of [n,...(n['@graph']??[])]){
       if(["ItemList","Product","ProductGroup"].includes(v['@type']))graphs.push(v);
     }
   }return " ";
 });
 const tags=[...html.matchAll(/<(a|link|button)\s(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)].map(m=>m[0]);
 const attr=(s,k)=>s.match(new RegExp("\\s"+k+"=[\"']([^\"']*)[\"']","i"))?.[1]?.replaceAll("&amp;","&");
 const sizes=tags.filter(t=>/^<button\s/i.test(t)&&/^Select size\s+\d/i.test(attr(t,"aria-label")??"")).map(t=>attr(t,"aria-label"));
 const link=tags.filter(t=>/^<(?:link|a)\s/i.test(t)&&(/\/us\/en\/p\/|\/us\/en\/shoes\/c\/10207US\/page\//.test(attr(t,"href")??"")||attr(t,"rel")==="canonical")).map(t=>[attr(t,"href")?.split(/[?#]/)[0],attr(t,"rel")==="canonical"]);
 const text=graphs.map(x=>'<script type="application/ld+json">'+JSON.stringify(x)+'</script>').join("")+link.map(([href,canonical])=>canonical?'<link rel="canonical" href="'+href+'">':'<a href="'+href+'"></a>').join("")+sizes.map(s=>'<button aria-label="'+s+'"></button>').join("");
 rows.push({url:u,text,rawHash:hash(doc)});
 return {graphs,link,sizes:sizes.map(x=>x.slice(12))};
}
async function listing(){
 const urls=[],names=new Map();let total=1;
 for(let page=1;page<=Math.ceil(total/12);page++){
  const u=page===1?root:root+"/page/"+page;
  const {graphs,link}=await read(u);
  const list=graphs.find(n=>n["@type"]==="ItemList");
  if(page===1)total=list?.numberOfItems;
  guard(total>0&&total<=170&&list?.numberOfItems===total,"mismatched total "+page);
  const paths=new Set(link.map(([l])=>new URL(l,root).href).filter(l=>l.startsWith(origin+"/us/en/p/")));
  const lines=list.itemListElement;
  if(page<=2||page===Math.ceil(total/12))console.log("LIST_PAGE",page,list.url,lines[0].position,lines.length,paths.size,lines.at(-1).position);
  guard(paths.size===lines.length&&lines.length===Math.min(12,total-urls.length),"count "+paths.size+' '+lines.length);
  guard(page===Math.ceil(total/12)||link.some(([l])=>new URL(l,root).href===root+"/page/"+(page+1)),"missing next");
  for(const v of lines){
    guard(paths.has(v.url)&&!names.has(v.url)&&v.url.startsWith(origin+'/us/en/p/'),"bad link "+v.url);
    urls.push(v.url);names.set(v.url,v.name);
  }
 }
 guard(total===urls.length,"listing mismatch");
 return urls;
}
const urls=await listing();
console.log("LIST_VERIFIED",urls.length,new Set(urls.map(u=>u.split('/').at(-1))).size,hash(JSON.stringify(urls)));
const count={};let no=0;
for(const u of urls){
 const {graphs,sizes}=await read(u);no++;
 const p=graphs.find(n=>n["@type"]==="ProductGroup"),sku=u.split("/").at(-1),vs=p?.hasVariant?.filter(v=>v.sku===sku)??[],v=vs[0];
 const cat=JSON.stringify(p?.category);
 categories.set(cat,(categories.get(cat)??0)+1);
 const id=p?.productGroupID;
 if(id){if(!groups.has(id))groups.set(id,[]);groups.get(id).push(sku)}
 const bad=[];
 const same=Array.isArray(v?.size)&&v.size.length&&sizes.length%v.size.length===0&&sizes.length>0&&sizes.every((s,i)=>s===v.size[i%v.size.length]);
 if(!same)bad.push("size");
 if(!v||!p||vs.length!==1||p.url!==u||v.mpn!==sku||v.offers?.url!==u||p.brand?.name!=="Miu Miu"||p.name!==v.name)bad.push("identity");
 if(!v?.image?.length||v.image.length<2||v.image.some(i=>!i.includes('/'+sku+'_')))bad.push("gallery");
 if(!/^([A-Z0-9]{6})_([A-Z0-9]{3,4})_(F[A-Z0-9]{4})_F_([A-Z0-9]{3,5})$/.test(sku)||!sku.startsWith(id+"_"))bad.push("sku");
 for(const k of bad)count[k]=(count[k]??0)+1;
 if(bad.length&&issues.length<15)issues.push({sku,id,cat,bad,n:p?.name,nv:v?.name,ss:v?.size?.slice(0,4),len:v?.size?.length,s:sizes.slice(0,4),ls:sizes.length,groups:graphs.map(g=>g["@type"]),color:v?.color,photos:v?.image?.length});
 if(no===1||no%30===0)console.log("MIU_PDP",no,id,sku,v?.size?.length,sizes.length,v?.image?.length);
}
const end=await listing();
guard(JSON.stringify(urls)===JSON.stringify(end),"closing order changed");
const bundle={started,completed:new Date().toISOString(),head:process.env.GITHUB_SHA,rows};
const raw=JSON.stringify(bundle);
console.log("MIU_VIEWS",JSON.stringify({urls:urls.length,groups:groups.size,count,categories:[...categories],requests:rows.length,digest:hash(raw)}));
for(const issue of issues)console.log("MIU_REVIEW",JSON.stringify(issue));
await writeFile("shoe-evidence.json",raw);
