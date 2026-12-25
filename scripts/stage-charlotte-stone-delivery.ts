import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {refreshCharlotteStone} from "./refresh-charlotte-stone";
import {premiumDigest} from "../src/collector/premiumDelivery";
const base="f668bcfe3c7f6258ae53c4ff47db5e4c425896f6",sourceHead="322017d965fdab248ffe5baf671211427e7af4ba";
const git=(...args:string[])=>execFileSync("git",args,{encoding:"utf8"}).trim();
const head=git("rev-parse","HEAD");
const hash=(s:string|Buffer)=>createHash("sha256").update(s).digest("hex");
const check=(ok:unknown,message:string)=>{if(!ok)throw Error(message);};
const {summary,result,pdpProof}=JSON.parse(await readFile(".source-evidence/charlotte-stone-full-evidence.json","utf8"));
check(git("rev-parse","HEAD^")===base&&git("ls-remote","origin","refs/heads/main").split(/\s+/)[0]===base,"base/main moved");
check(summary.gitHead===sourceHead&&summary.mainSha===base&&summary.adapterDigest==="99944429f08571965303aafeb9eadb2bc38ea2dabaa3741444d5bd617f8a3fc3"&&
  hash(await readFile("src/collector/charlotteStone.ts"))===summary.adapterDigest,"source adapter drift");
check(summary.status==="FULL"&&summary.published===false&&summary.startTotal===103&&summary.endTotal===103&&summary.accepted===103&&summary.excluded===0&&summary.models===41&&
  summary.galleries===103&&summary.pdpVerified===103&&summary.photos===686&&summary.photosVerified===686&&summary.sizes===1062&&summary.sizeSkus===1052&&summary.verifiedNew===0&&summary.paginationExhausted&&summary.errors.length===0&&summary.collectedAt===result.collectedAt&&
  summary.catalogDigest==="608d83ac52edbdfad717671908d3550056f6ac73ced9af8e0fb66ec8569cd8eb"&&hash(JSON.stringify(result.products))===summary.catalogDigest&&
  summary.pdpProofDigest==="1d2f2095dac9eee0dd9bf8e61953f1d8830e468e16a9481f43a1327c36271b91"&&hash(JSON.stringify(pdpProof))===summary.pdpProofDigest,"source proof drift");
const report=await refreshCharlotteStone({root:process.cwd(),args:["--stage-only",".delivery-stage"],collect:async()=>result,audit:async()=>({pdpProof,photosVerified:summary.photosVerified})});
check(report.mainSha===base&&report.gitHead===head&&report.catalogDigest===premiumDigest(result)&&report.photosVerified===686&&report.pdpVerified===103&&report.sizeIds===1062,"stage report mismatch");
const delivered=await refreshCharlotteStone({root:process.cwd(),args:["--publish-staged",".delivery-stage"]});
check("familyCount" in delivered&&delivered.familyCount===41&&delivered.colorwayCount===103&&delivered.verifiedNew===0&&delivered.published,"delivery count/NEW");
check(git("diff","--name-only")==="data/multibrand/model-families/manifest.json","unrelated tracked file changed");
check(git("rev-parse","HEAD")===head&&git("ls-remote","origin","refs/heads/main").split(/\s+/)[0]===base,"head/main moved");
console.log("CHARLOTTE_DELIVERY",JSON.stringify({...delivered,sourceHead,sourceCatalogDigest:summary.catalogDigest,sourcePdpProofDigest:summary.pdpProofDigest}));
