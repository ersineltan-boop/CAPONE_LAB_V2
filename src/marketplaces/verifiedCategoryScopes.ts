import { MODA_OPERANDI_ALL_SHOES_URL, MODA_OPERANDI_NEW_IN_URL } from '../collector/modaOperandiNewIn';
import {farfetchCategoryKey} from '../collector/farfetch';
import {NET_A_PORTER_VERIFIED_CATEGORY_URLS} from '../collector/netAPorter';
import {isLevelShoesProductUrl, LEVEL_SHOES_VERIFIED_CATEGORY_URLS} from './levelShoesCandidate';
import {has24SCategoryIdentity, VERIFIED_24S_URLS} from '../collector/twentyFourS';
import {normalizeProductUrl} from '../collector/mergeProducts';
import {labelKey, validDesignerScope, type LevelDesignerScope} from './levelShoesDesigners';
import type {PilotProduct} from '../collector/types';

export interface VerifiedCategoryScope {
  url: string;
  levelDesigner?: LevelDesignerScope;
  sourceTotal: number;
  rawCollected: number;
  productUrls: string[];
  checkedAt: string;
  epochStartedAt?: string;
  coverageStatus: 'FULL';
  paginationExhausted: true;
}

/** Only independently complete official categories may be appended to an archive. */
export function validateVerifiedCategoryScopes(input: {
  sourceId: string; products: readonly PilotProduct[]; scopes: readonly VerifiedCategoryScope[];
  preserveMissing: boolean; rawCollected: number; now?: number;
}): string[] {
  const errors: string[] = [], union = new Set<string>(), categories = new Set<string>();
  const netAPorter = input.sourceId === 'net-a-porter';
  const modaOperandi = input.sourceId === 'moda-operandi';
  const levelShoes = input.sourceId === 'level-shoes';
  const twentyFourS = input.sourceId === '24s';
  if (!netAPorter && !modaOperandi && !levelShoes && !twentyFourS && input.sourceId !== 'farfetch') errors.push('source has no approved verified categories');
  const productPrefix = netAPorter
    ? 'https://www.net-a-porter.com/en-gb/shop/product/'
    : modaOperandi ? 'https://www.modaoperandi.com/women/p/' : 'https://www.farfetch.com/uk/shopping/women/';
  if (!input.preserveMissing) errors.push('verified categories require archive-preserving publication');
  if (!input.scopes.length) errors.push('verified category evidence is missing');
  const products = new Map(input.products.map(product => [normalizeProductUrl(product.productUrl), product]));
  const now = input.now ?? Date.now();
  const designers = new Map<string, {name: string; count: number; urls: Set<string>}>();
  const designersByProduct = new Map<string, string>();
  for (const scope of input.scopes) {
    const farfetchKey = input.sourceId === 'farfetch' ? farfetchCategoryKey(scope.url) : null;
    const designer = scope.levelDesigner;
    if (designer && !levelShoes) errors.push('designer outside the Level Shoes listing');
    if (levelShoes && designer) {
      const prior = designers.get(designer.slug);
      if (prior && (prior.name !== designer.name || prior.count !== designer.count)) {
        errors.push('designer changed between verified scopes');
      }
      const urls = prior?.urls ?? new Set<string>();
      for (const url of scope.productUrls.map(normalizeProductUrl)) {
        const owner = designersByProduct.get(url);
        if (owner && owner !== designer.slug) errors.push('product has conflicting designers');
        designersByProduct.set(url, designer.slug);
        urls.add(url);
      }
      designers.set(designer.slug, {name: designer.name, count: designer.count, urls});
      if (urls.size > designer.count || Date.parse(scope.epochStartedAt ?? '') > Date.parse(scope.checkedAt)) {
        errors.push('invalid designer coverage or check time');
      }
    }
    const validScope = levelShoes ? (designer
      ? !!scope.epochStartedAt && validDesignerScope(designer, scope.url, scope.sourceTotal)
      : LEVEL_SHOES_VERIFIED_CATEGORY_URLS.has(scope.url))
      : twentyFourS ? VERIFIED_24S_URLS.has(scope.url) && !!scope.epochStartedAt
      : netAPorter ? NET_A_PORTER_VERIFIED_CATEGORY_URLS.has(scope.url)
      : modaOperandi ? [MODA_OPERANDI_NEW_IN_URL, MODA_OPERANDI_ALL_SHOES_URL].includes(scope.url)
      : farfetchKey && farfetchKey !== 'shoes';
    if (!validScope || categories.has(scope.url)) errors.push('invalid or duplicate verified category');
    categories.add(scope.url);
    const age = now - Date.parse(scope.checkedAt);
    if (!Number.isFinite(age) || age < 0 || age > 60 * 60_000) errors.push('verified category evidence is stale');
    if (scope.epochStartedAt !== undefined) {
      const epochAge=now-Date.parse(scope.epochStartedAt);
      if(!Number.isFinite(epochAge)||epochAge<0||epochAge>60*60_000)errors.push('verified category collection epoch is stale');
    }
    const urls = scope.productUrls.map(normalizeProductUrl);
    if (scope.coverageStatus !== 'FULL' || scope.paginationExhausted !== true ||
        !Number.isInteger(scope.sourceTotal) || scope.sourceTotal < 1 || scope.rawCollected !== scope.sourceTotal ||
        urls.length !== scope.sourceTotal || new Set(urls).size !== urls.length) errors.push('verified category does not reconcile');
    for (const url of urls) {
      union.add(url);
      const product = products.get(url);
      const validIdentity = levelShoes
        ? isLevelShoesProductUrl(url) && (!designer || labelKey(product?.brand) === labelKey(designer.name)) && !product?.hasNewBadge && !product?.isNewArrivalsCollection
        : twentyFourS ? !!product && has24SCategoryIdentity(product,scope.url)
        : url.startsWith(productPrefix);
      if (!validIdentity || !product ||
          !(product.sourceCategoryUrl === scope.url || product.sourceCategories?.some(ref => ref.categoryUrl === scope.url))) {
        errors.push('product has no matching verified category evidence');
      }
    }
  }
  if (union.size !== input.rawCollected || union.size !== input.products.length ||
      [...products.keys()].some(url => !union.has(url))) errors.push('verified category union does not match the candidate');
  return [...new Set(errors)];
}
