import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { refreshChieMihara } from "./refresh-chie-mihara";
import { evaluatePremiumCatalog, premiumDigest } from "../src/collector/premiumDelivery";

const root = process.cwd(), dir=resolve(process.env.RUNNER_TEMP!,"verified-chie");
const check=(ok:unknown,msg:string)=>{if(!ok)throw new Error(msg)};
const git=(...args:string[])=>execFileSync("git",args,{encoding:"utf8"}).trim();
const verify=()=>{
 check(git("rev-parse","HEAD")===process.env.GITHUB_SHA,"head changed");
 check(git("rev-parse","origin/main")===process.env.EXPECT_BASE,"main diverged");
 check(git("ls-remote","origin","refs/heads/main").split(/\s/)[0]===process.env.EXPECT_BASE,"main moved");
 check(git("ls-remote","origin",process.env.GITHUB_REF!).split(/\s/)[0]===process.env.GITHUB_SHA,"staging head moved");
};
const rec=(file:string)=>readFile(join(process.env.RUNNER_TEMP!,"record",file),"utf8").then(JSON.parse);
const [report,catalog]=await Promise.all([rec("report.json"),rec("catalog.json")]);
const expectedDigest=createHash("sha256").update(JSON.stringify(catalog)).digest("hex");
check(expectedDigest===report.digest && expectedDigest===process.env.SNAPSHOT_HASH,"evidence mismatch");
check(report.head===process.env.SNAPSHOT_HEAD,"wrong source adapter");
check(report.started===catalog.collectedAt && Date.parse(report.started)<=Date.parse(report.completed) && Date.parse(report.completed)<=Date.now() && Date.now()-Date.parse(report.started)<3600000,"stale snapshot");
check(report.total===catalog.total && report.total===catalog.endTotal && report.total===catalog.products.length &&
  report.uniqueReferences===catalog.total && report.verifiedNew===0 && catalog.paginationExhausted===true &&
  catalog.errors.length===0 && catalog.excluded.length===0 && report.models===new Set(catalog.products.map(p=>p.sourceModelCode)).size &&
  report.photos===catalog.products.flatMap(p=>p.images).length && report.calls===report.total+2*(report.pages+1), "summary mismatch");
evaluatePremiumCatalog(catalog);
check(premiumDigest(catalog)===expectedDigest,"digest method mismatch");
console.log("OFFICIAL_RECORD",JSON.stringify(report));
{
 verify();
 const args=["--stage-only",dir];
 const result=await refreshChieMihara({args,root,collect:async()=>catalog});
 console.log("STAGED_RECORD",JSON.stringify(result));
 const expected=JSON.parse(await readFile(join(dir,"catalog.json"),"utf8"));
 check(premiumDigest(expected)===expectedDigest,"staged data mismatch");
 verify();
 const delivered=await refreshChieMihara({args:["--publish-staged",dir],root});
 console.log("VERIFIED_DELIVERY",JSON.stringify(delivered));
 verify();
 const files=["data/multibrand/model-families/brands/chie-mihara.json","data/multibrand/model-families/manifest.json","data/registry/chie-mihara-staging-report.json"];
 for(const file of files){
    const buf=await readFile(file);
    console.log("ASSET",file,buf.length,createHash("sha256").update(buf).digest("hex"));
    await writeFile(join(dir,file.split("/").at(-1)!),buf);
 }
}
