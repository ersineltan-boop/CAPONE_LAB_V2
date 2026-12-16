import {describe, expect, it, vi} from 'vitest';
import {collectLevelShoes, LEVEL_SHOES_FOOTWEAR_ROOT} from '../levelShoes';
const fixture = vi.hoisted(() => ({mode: 'complete'}));
const product = (id: number) => ({name: 'Leather mule', brandName: 'Aeyde',
  action: {url: `https://www.levelshoes.com/aeyde-leather-mule-women-mules-${id}.html`},
  analytics: {category1: 'Shoes', category3: 'Mules'}, imagePreviewGallery: [{url: 'https://assets.levelshoes.com/shoe.jpg'}]});
vi.mock('../http', () => ({sleep: async () => {},
  fetchText: async (url: string) => {
    const later = url.includes('?page=');
    expect(url.startsWith(LEVEL_SHOES_FOOTWEAR_ROOT)).toBe(true);
    if (later && fixture.mode === 'blocked') return {ok: false,status: 403,text: 'Access denied',url};
    if (later && fixture.mode === 'challenge') return {ok: true,status: 200,text: '<title>Cloudflare challenge</title>',url};
    const long = fixture.mode === 'long';
    const page = later ? Number(new URL(url).searchParams.get('page')) - 1 : 0;
    const item = product(long ? page + 1 : later ? 2 : 1);
    if (fixture.mode === 'unisex') {
      item.action.url = item.action.url.replace('-women', '');
      (item.analytics as Record<string, string>).gender = 'Unisex';
    }
    const state = {products: later && fixture.mode === 'empty' ? [] : [item], pagination: {
      page: long ? page : later && fixture.mode !== 'repeated' ? 1 : 0,
      size: 1,
      totalCount: long ? 81 : later && fixture.mode === 'drift' ? 3 : 2,
    }};
    if (fixture.mode === 'last-short' || fixture.mode === 'middle-short') {
      state.pagination = {page, size: later ? 1 : 2, totalCount: fixture.mode === 'last-short' ? 3 : 4};
      state.products = later ? [product(3)] : [product(1),product(2)];
    }
    return {ok: true,status: 200,url,text: `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({props:{pageProps:{__APOLLO_STATE__:{ROOT_QUERY:{'_productList:{}':state}}}}})}</script>`};
  }}));
describe('current Level Shoes storefront pagination', () => {
  it('uses the source total and the actual later-page transport, with source taxonomy', async () => {
    fixture.mode = 'complete';
    const result = await collectLevelShoes();
    expect(result.coverageStatus).toBe('FULL');
    expect(result.sourceReportedProductCount).toBe(2);
    expect(result.products.map(p => p.category)).toEqual(['MULE','MULE']);
    expect(result.categoriesDiscovered[0].url).toBe(LEVEL_SHOES_FOOTWEAR_ROOT);
  });
  it('accepts the exact smaller last-page size but rejects a short interior page', async () => {
    fixture.mode = 'last-short';
    const complete = await collectLevelShoes();
    expect(complete.coverageStatus).toBe('FULL');
    expect(complete.products).toHaveLength(3);
    fixture.mode = 'middle-short';
    const short = await collectLevelShoes();
    expect(short.coverageStatus).toBe('PARTIAL');
    expect(short.errors[0]).toContain('page size 2 → 1');
  });
  it('finishes a catalog beyond the old 80-page cap', async () => {
    fixture.mode = 'long';
    const result = await collectLevelShoes();
    expect(result.coverageStatus).toBe('FULL');
    expect(result.products).toHaveLength(81);
    const capped = await collectLevelShoes({maxPagesPerListing: 80});
    expect(capped.coverageStatus).toBe('PARTIAL');
    expect(capped.paginationExhausted).toBe(false);
  });
  it('includes source-confirmed unisex shoes without a women slug', async () => {
    fixture.mode = 'unisex';
    const result = await collectLevelShoes();
    expect(result.coverageStatus).toBe('FULL');
    expect(result.products).toHaveLength(2);
  });
  it('stops at its time budget without publishing an incomplete catalog', async () => {
    fixture.mode = 'complete';
    const result = await collectLevelShoes({maxDurationMs: 0});
    expect(result.coverageStatus).toBe('FAILED');
    expect(result.errors).toContain('Level Shoes collection time budget exhausted');
  });
  it.each(['blocked','repeated'])('fails closed on %s later pages', async mode => {
    fixture.mode = mode;
    const result = await collectLevelShoes();
    expect(result.coverageStatus).toBe('PARTIAL');
    expect(result.paginationExhausted).toBe(false);
    expect(result.errors[0]).toContain(mode === 'blocked' ? 'HTTP 403' : 'wrong page');
  });
  it.each([
    ['drift', 'total 2 → 3'],
    ['empty', 'expected 1 products, received 0'],
    ['challenge', 'access blocked by a challenge'],
  ])('reports the cause of an incomplete %s response', async (mode, reason) => {
    fixture.mode = mode;
    const result = await collectLevelShoes();
    expect(result.coverageStatus).toBe('PARTIAL');
    expect(result.pagesTraversed).toBe(1);
    expect(result.errors[0]).toContain(reason);
  });
});
