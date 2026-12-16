import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {brotliDecompressSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {publishMarketplaceDelivery, readMarketplaceDelivery} from '../src/collector/marketplaceDelivery';
import {loadModelFamilies} from '../src/modelFamily/dataset';
import {isVerifiedNew} from '../src/newArrivals/newness';
import {MARKETPLACE_REFRESH_STATUS_PATH} from '../src/catalog/types';
import {cycleCatalogSnapshot} from '../src/refresh/cycleCatalogSnapshot';
import {imageDedupeKey} from '../src/images/resolveImageQuality';
import {filterGenuineGalleryImages} from '../src/images/galleryImages';
import {stageRefreshDelivery} from '../src/refresh/refreshStaging';

const sources = {'farfetch':'https://www.farfetch.com','level-shoes':'https://www.levelshoes.com','24s':'https://www.24s.com'};
const root=process.cwd();
const before=await cycleCatalogSnapshot(root);
const paths=[MARKETPLACE_REFRESH_STATUS_PATH];
const status=JSON.parse(await readFile(MARKETPLACE_REFRESH_STATUS_PATH,'utf8'));
const hashes=JSON.parse(await readFile('evidence/digests.json','utf8'));
const dir='data/multibrand/model-families/marketplaces/';
for (const [id,hash] of Object.entries(hashes)) {
  if (!Object.prototype.hasOwnProperty.call(sources,id)) throw Error('Unexpected input');
  const origin=sources[id as keyof typeof sources];
  const raw=brotliDecompressSync(Buffer.from(await readFile('evidence/'+id+'.br64','utf8'),'base64'));
  assert.equal(createHash('sha256').update(raw).digest('hex'),hash);
  const candidate=JSON.parse(raw.toString('utf8'));
  assert.equal(candidate.sourceId,id);
  if(id==='24s' && candidate.coverageStatus==='FULL'){
    assert.ok(candidate.paginationExhausted && candidate.rawCollected===candidate.sourceTotal);
  }else assert.equal(candidate.publicationMode,'verified-categories');
  if(id==='level-shoes'){
    assert.deepEqual(candidate.errors,['Level Shoes storefront returned wrong page: requested index 1, received 0']);
    assert.equal(candidate.verifiedScopes.length,6);
    assert.equal(candidate.rawCollected,273);
  }else assert.equal(candidate.errors.length,0);
  assert.ok(!candidate.newnessVerified && !candidate.products.some(p=>p.hasNewBadge||p.isNewArrivalsCollection));
  const file=dir+id+'.json';
  const previous=await readMarketplaceDelivery(file).catch(e=>{if(e.code!=='ENOENT') throw e;});
  const archive=previous?.families??(await loadModelFamilies({rootDir:'data/multibrand'})).filter(f=>f.variants.some(v=>{try{return new URL(v.url).hostname.replace(/^www[.]/,"")===new URL(origin).hostname.replace(/^www[.]/,"");}catch{return false}}));
  assert.ok(archive.length>0);
  const {report}=await publishMarketplaceDelivery(root,candidate,origin);
  console.log(JSON.stringify({source:id,accepted:report.accepted,raw:report.rawCollected,added:report.addedProducts,eligible:report.eligibleProducts,prior:report.previousLastGoodProducts,mode:report.publicationCoverage,reasons:report.reasons}));
  assert.ok(report.accepted && report.lastGoodPreserved && report.publicationCoverage==='PARTIAL' && !report.newnessVerified);
  const next=await readMarketplaceDelivery(file);
  const ids=new Set(next.families.map(f=>f.modelFamilyId));
  const wasNew=new Set(archive.filter(f=>f.sourceSightings?.some(s=>s.sourceId===id && isVerifiedNew(s.newness))).map(f=>f.modelFamilyId));
  assert.ok(archive.every(f=>ids.has(f.modelFamilyId)),id+' lost a family');
  assert.ok(next.families.every(f=>wasNew.has(f.modelFamilyId)||!f.sourceSightings?.some(s=>s.sourceId===id&&isVerifiedNew(s.newness))),id+' gained a NEW claim');
  {
    const priorProducts=previous?.products??JSON.parse(await readFile('data/multibrand/products.json','utf8')).filter(p=>p.source===id);
    const map=new Map(next.products.map(p=>[p.productUrl,p]));
    for(const product of priorProducts){
      const saved=map.get(product.productUrl);
      assert.ok(saved);
      const gallery=(p)=>filterGenuineGalleryImages([p.imageUrl,...p.images??[]]).map(imageDedupeKey);
      const images=new Set(gallery(saved));
      for(const url of gallery(product)) assert.ok(images.has(url),id+' lost a gallery frame '+url);
      const variantImages=new Set(saved.variants.flatMap(gallery));
      for(const url of product.variants.flatMap(gallery)) assert.ok(variantImages.has(url),id+' lost a variant frame '+url);
    }
  }
  console.log(id,'prior families',archive.length,'after',ids.size,'prior NEW',wasNew.size);
  const at=(candidate.verifiedScopes?.map(s=>s.checkedAt)??candidate.products.map(p=>p.discoveredAt)).sort().at(-1);
  assert.ok(Date.parse(at)>Date.parse(status[id].at));
  status[id]={at,outcome:'updated'};
  paths.push(file,dir+id);
}
const after=await cycleCatalogSnapshot(root);
const unique=new Set(after.modelIds);
assert.ok(before.modelIds.every(id=>unique.has(id)),'missing catalog model');
assert.equal(before.verifiedNewModels,after.verifiedNewModels);
console.log('Catalog models before/after',before.totalModels,after.totalModels,'verified NEW',after.verifiedNewModels);
await writeFile(MARKETPLACE_REFRESH_STATUS_PATH,JSON.stringify(status,null,2)+'\n');
stageRefreshDelivery(root,paths);
