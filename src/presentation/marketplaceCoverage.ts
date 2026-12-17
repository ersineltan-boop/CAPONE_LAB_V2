import type {CatalogShard} from '../catalog/types';
const labels:Record<string,string> = {
  'new':'Yeni Gelenler', espadrilles:'Espadril', slippers:'Ev terliği', mules:'Mule', loafers:'Loafer', ballerinas:'Babet', 'ballet-flats':'Babet',
  sandals:'Sandalet', pumps:'Topuklu', boots:'Bot / çizme', trainers:'Sneaker',
  ballet:'Babet sneaker', 'high-tops':'Bilekli sneaker', hiking:'Doğa yürüyüşü', 'racquet-sports':'Raket sporları', training:'Antrenman',
  'ballet-pumps':'Babet', 'boots-ankle-boots':'Bot / çizme', 'oxfords-derbies':'Oxford / Derby', 'mary-janes':'Mary Jane',
  'sandals-slides':'Sandalet / terlik', sneakers:'Sneaker',
  'derby-oxford-shoes':'Oxford / Derby', 'flip-flops-slides':'Parmak arası / slide',
};
export function marketplaceCoverageText(coverage:NonNullable<CatalogShard['coverage']>): string {
  if(coverage.verifiedProductCount)return `Kısmen güncellendi. Ürün sayfasından doğrulanan Mule kayıtları: ${coverage.verifiedProductCount}. Önceki kayıtlar korunuyor.${coverage.pending ? ` ${coverage.pending} ürün incelemede.` : ''}`;
  if (coverage.refreshedCategories?.length) {
    const designers = new Set(coverage.refreshedCategories.flatMap(({url}) => {
      const match = /^https:\/\/www\.levelshoes\.com\/women\/brands\/([a-z0-9-]+)\/shoes(?:\/|$)/.exec(url);
      return match ? [match[1]] : [];
    }));
    if (designers.size) {
      return `Kısmen güncellendi. ${designers.size} markanın kadın ayakkabısı listelerinden ürünler doğrulandı. Önceki kayıtlar korunuyor.${coverage.pending ? ` ${coverage.pending} ürün incelemede.` : ''}`;
    }
    const names=coverage.refreshedCategories.map(category=>{
      try {
        const url = new URL(category.url);
        if (url.hostname === 'www.modaoperandi.com' && url.pathname === '/women/products/shoes') return 'Kadın ayakkabıları';
        const key = url.pathname.split('/').reverse()
          .map(segment => segment.replace(/-1$/, '')).find(segment => labels[segment]);
        return key ? labels[key] : 'Ayakkabı';
      }
      catch {return 'Ayakkabı';}
    });
    return `Kısmen güncellendi. Son doğrulanan kategoriler: ${[...new Set(names)].join(', ')}. Önceki kayıtlar korunuyor.${coverage.pending ? ` ${coverage.pending} ürün incelemede.` : ''}`;
  }
  return `Katalog kısmi: ${coverage.ready} ürün hazır, ${coverage.pending} ürün incelemede.`;
}
