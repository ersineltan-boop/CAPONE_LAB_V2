import { readFile, writeFile } from "node:fs/promises";
import { collectFarfetchCategories } from "../src/collector/farfetchCategories";
import { sourceRetryPause, recordSourceRetry } from "../src/collector/sourceRetry";
import { MARKETPLACE_REFRESH_STATUS_PATH } from "../src/catalog/types";
import { fetchText } from "../src/collector/http";

const directory="logs/marketplace-progress";
const prior=JSON.parse(await readFile(MARKETPLACE_REFRESH_STATUS_PATH, "utf8")).farfetch;
if(prior.outcome!=="access" || !Number.isFinite(Date.parse(prior.at)) ||
   Date.now() < Date.parse(prior.at)+7*86400000 || await sourceRetryPause(directory,"farfetch")) throw Error("Retry not due");
let verified;
let halted=false, requests=0;
const start = new Date().toISOString();
const batch=await collectFarfetchCategories({
  directory:directory+"/farfetch-categories", budgetMs:210000, maxPages:85,
  async http(url,options) {
    if(halted || new URL(url).origin!=="https://www.farfetch.com") throw Error("Stopped");
    const response=await fetchText(url,options);
    requests++;
    if(requests===1)console.log("CAPONE_FARFETCH_ROOT", response.status,new Date().toISOString());
    if([401,403,429].includes(response.status) || /<title[^>]*>\s*(?:just a moment|security check|verify|maintenance|access denied|attention required|pardon our interruption)|cf-chl-|cf-challenge|verify (?:that )?you are (?:a )?human|checking your browser|unusual traffic|captcha-delivery/i.test(response.text)){
      halted=true;
      if(response.status===200 && !/verify (?:that )?you are human|checking your browser|unusual traffic|automated traffic/i.test(response.text)){console.log("CAPONE_FARFETCH_CHALLENGE",new Date().toISOString());throw Error("Human verification requested");}
      return response;
    }
    if(response.url!==url) throw Error("Unexpected storefront redirect");
    return response;
  },
  onVerifiedBatch(b){verified=structuredClone(b);}
});
const window=await recordSourceRetry(directory,"farfetch",batch.errors);
console.log("CAPONE_FARFETCH_RESULT",JSON.stringify({start,requests,window,halted,total:batch.sourceReportedProductCount,errors:batch.errors.slice(-6),scopes:batch.progress.categories.map(c=>[c.url,c.status,c.raw]),verified:verified?.products.length??0}));
if(verified?.products?.length) {
  await writeFile("farfetch-evidence.json", JSON.stringify({sha:process.env.GITHUB_SHA,base:"ebdefea9c213b826fb774d900a1278456b144974",verified,window}));
}
