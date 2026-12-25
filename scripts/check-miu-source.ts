import {writeFile} from 'node:fs/promises';
import {createHash} from "node:crypto";
import {collectMiuMiu} from "../src/collector/miuMiu";
const catalog=await collectMiuMiu();
const {products,total,endTotal,errors,paginationExhausted}=catalog;
const report={
  sourceHead:process.env.GITHUB_SHA,
  sourceBase:process.env.SOURCE_BASE,
  checkedAt:new Date().toISOString(), collectedAt:catalog.collectedAt,
  total,endTotal,errors,paginationExhausted,
  urls:new Set(products.map(p=>p.productUrl)).size,
  models:new Set(products.map(p=>p.sourceModelCode)).size,
  articles:new Set(products.map(p=>p.sourceArticleCode)).size,
  photos:products.reduce((n,p)=>n+p.images!.length,0),
  sizes:products.reduce((n,p)=>n+p.sourceSizes!.length,0),
  nonnumeric:products.filter(p=>p.sourceSizes!.some(v=>v.size==="NC")).length,
  new:products.filter(p=>p.hasNewBadge||p.isNewArrivalsCollection).length,
  digest:createHash("sha256").update(JSON.stringify(catalog)).digest("hex"),
};
console.log("MIU_SOURCE",JSON.stringify(report));
if(!total||total!==endTotal||!paginationExhausted||errors.length||products.length!==total||report.articles!==total||report.urls!==total||report.new!==0)throw Error("Incomplete official catalog");
await writeFile("miu-proof.json",JSON.stringify({report,catalog}));
