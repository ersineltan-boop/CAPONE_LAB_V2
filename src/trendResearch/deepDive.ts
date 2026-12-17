import type { TrendVisual } from "./trends";

export interface TrendDeepDive {
  shape: string;
  colors: string[];
  styling: string;
  stylingSource: string;
  examples: TrendVisual[];
}

// Görseller mevcut ürün/malzeme örnekleridir. Sezon tahminiyle karıştırılmamalıdır.
export const deepDive: Record<string, TrendDeepDive> = {
  "ss27-lace-up-flat": {
    shape: "İnce derby çizgisi ile yuvarlak burunlu, esnek ve daha hacimli bağcıklı formu ayrı kalıp denemeleri olarak karşılaştır. Burun genişliği, taban esnekliği ve bağcık baskısı ölçülmeli.",
    colors: ["Siyah deri", "Akçaağaç süet", "Koyu kahve deri"],
    styling: "CAPONE kombin fikri: siyah ince bağcıklıyı bol terzi pantolonuyla; açık süet modeli diz altı etek ve ince çorapla dene. Farklı taban hacimlerini aynı kombinle test et.",
    stylingSource: "https://www.vogue.com/article/street-styles-most-wanted-shoes-of-the-spring-2027-season",
    examples: [
      { imageUrl: "https://cdn.media.amplience.net/i/clarks/26188327_GW_1?fmt=auto&w=750&qlt=75", sourceUrl: "https://www.clarks.com/en-ie/wallabee/26188327-p", source: "Clarks · Wallabee Maple Suede", alt: "Açık süet, yuvarlak burunlu bağcıklı düz kadın ayakkabısı", caption: "Yumuşak süet ve krep taban; derby kalıbıyla aynı değil.", type: "product" },
      { imageUrl: "https://cdn.media.amplience.net/i/clarks/26327768_GW_1?fmt=auto&w=750&qlt=75", sourceUrl: "https://www.clarks.com/en-it/torhill-bee/26327768-p", source: "Clarks · Torhill Bee", alt: "Koyu kahve deri, kalın tabanlı bağcıklı kadın ayakkabısı", caption: "Daha kalın tabanın karşılaştırma örneği.", type: "product" },
    ],
  },
  "ss27-soft-loafer": {
    shape: "Yumuşak loaferda ince taban/rahat saya ile kalın, sert klasik loaferı ayrı tut. Topuk oturuşu, ön açıklık ve ayak tarak payı numunede kontrol edilmeli.",
    colors: ["Fondant kahve", "Celadon yeşil süet", "Kırmızı nappa"],
    styling: "CAPONE kombin fikri: kahverengi deriyi bol paça pantolonla, pastel süeti açık renk etek veya denimle; çoraplı ve çorapsız giyimi ayrı dene.",
    stylingSource: "https://www.vogue.com/article/spring-2027-shoe-trends",
    examples: [
      { imageUrl: "https://image.celine.com/asset/458e8028-ac49-4792-9222-6cb1288882a8/365167029C-29CN_1_SUM26_W_V1.jpg?V2&im=Resize=(720)", sourceUrl: "https://www.celine.com/en-us/women/shoes/loafers/loafer-in-suede-calfskin-365167029C.29CN.40.html", source: "Celine · Suede Loafer", alt: "Celadon yeşili süet, yumuşak kadın loafer", caption: "Süet, elastik topuk ve kauçuk tabanlı ayrı yapı örneği.", type: "product" },
      { imageUrl: "https://www.prada.com/content/dam/pradabkg_products/1/1S7/1S744O/038F0011/1S744O_038_F0011_F_005_SLR.jpg/_jcr_content/renditions/cq5dam.web.hebebed.1200.1200.jpg", sourceUrl: "https://www.prada.com/tr/en/p/nappa-leather-loafers/1S744O_038_F0011_F_005", source: "Prada · Nappa Leather Loafer", alt: "Kırmızı yumuşak nappa deriden kadın loafer", caption: "İnce deri taban, kırmızı nappa ve daha sade saya karşılaştırması.", type: "product" },
    ],
  },
  "ss27-elevated-thong": {
    shape: "İnce topuklu yuvarlak burun ile kare burunlu, 35 mm blok/kitten topuklu modeli ayrı çalış. Parmak arası parçasının yumuşaklığı ve ayak kayması kritik.",
    colors: ["Metalik altın", "Siyah deri", "Mandalina"],
    styling: "CAPONE kombin fikri: altın rengi sade keten takımla; siyah kare burunu midi etekle; mandalinayı nötr elbisede tek renk vurgusu olarak dene.",
    stylingSource: "https://www.vogue.com/article/spring-2027-shoe-trends",
    examples: [
      { imageUrl: "https://toteme.com/cdn/shop/files/TOTEME_FW22_SHOES_205-906-819_FLIP_FLOP_HEEL_BLACK_1_GB.jpg?v=1780909806&width=750", sourceUrl: "https://toteme.com/en-gb/products/the-flip-flop-heel-black", source: "TOTEME · Flip Flop Heel", alt: "Siyah deri, kare burunlu alçak topuklu parmak arası sandalet", caption: "Kare burun ve 35 mm topuk için mevcut ürün örneği.", type: "product" },
      { imageUrl: "https://toteme.com/cdn/shop/files/TOTEME_FLATS_SS26_SEASONAL_SHOES_253-WAS1010-LE0076_CROCO_EMBOSSED_HEELED_FLIP_FLOPS_TANGERINE_side_GB.jpg?v=1765898478&width=750", sourceUrl: "https://toteme.com/en-int/products/croco-embossed-heeled-flip-flops-tangerine", source: "TOTEME · Tangerine Heeled Flip Flops", alt: "Mandalina renkli, kroko baskılı ve kare burunlu alçak topuklu sandalet", caption: "Renk ve kabartmalı yüzey varyasyonu; SS27 ürünü değildir.", type: "product" },
    ],
  },
  "ss27-woven-sandal": {
    shape: "Gerçek örgü saya, rafya kaplama ve baskılı sepet dokusunu ayır. Açık sandalette temas noktaları, örgü kopması ve temizlenebilirliği numunede test et.",
    colors: ["Doğal saman", "Kiremit kırmızısı", "Cesur yeşil"],
    styling: "CAPONE kombin fikri: doğal örgüyü beyaz ketenle, kırmızı rafyayı sade denimle kullan. Yeşil ve kırmızı, malzeme kaynağındaki renk yönüdür; önerilen ayakkabı renginin satış kanıtı değildir.",
    stylingSource: "https://www.premierevision.com/en/articles/5ae7cea9-a205-f111-8333-000d3a2973d4/spring-summer-27-decodings-leather",
    examples: [
      { imageUrl: "https://loefflerrandall.com/cdn/shop/files/CHANNING-R-RED_2.jpg?v=1773365516&width=800", sourceUrl: "https://loefflerrandall.com/products/channing-red-raffia-platform-sandal", source: "Loeffler Randall · Channing", alt: "Kırmızı rafyadan örgü platform kadın sandalet", caption: "Kırmızı kafes örgü ve platform kalıp örneği.", type: "product" },
      { imageUrl: "https://loefflerrandall.com/cdn/shop/files/gavi-natural-wedge_6.jpg?v=1790181583&width=800", sourceUrl: "https://loefflerrandall.com/products/gavi-natural-wedge", source: "Loeffler Randall · Gavi", alt: "Doğal renkli kalın örgü rafya dolgu topuk sandalet", caption: "Doğal renk, kalın örgü ve dolgu topuk karşılaştırması.", type: "product" },
    ],
  },
  "aw27-city-weather": {
    shape: "İnce şehir botu ile dişli tabanlı işlevsel bilek botunu aynı ürün sayma. Su geçirmezlik, taban ağırlığı ve ıslak zeminde tutuş ayrı test gerektirir.",
    colors: ["Siyah", "Kahve", "Mantar beji"],
    styling: "CAPONE kombin fikri: ince siyah botu takım pantolonla, kahve teknik botu uzun kaban ve denimle dene. AW27/28 için kalıp kararı henüz verilmemeli.",
    stylingSource: "https://www.premierevision.com/en/articles/350327a8-515e-f111-8fca-000d3a3a75fd/aw-27-28-color-preview-when-color-reveals-a-living-materiality",
    examples: [
      { imageUrl: "https://cloud.camper.com/is/image/YnJldW5pbmdlcjAx/K400645-002_LF.avif", sourceUrl: "https://www.camper.com/en_TR/women/shoes/brutus/camper-brutus_trek-K400645-002", source: "Camper · Brutus Trek GORE-TEX", alt: "Kahverengi deri, dişli tabanlı kadın bilek botu", caption: "Daha yüksek koruma ve teknik tabanla şehir botundan farklı çözüm.", type: "product" },
      { imageUrl: "https://global.ecco.com/-/media/import/catalog/263/03/010102/450463/51052/450463-51052-m.jpg?mw=788", sourceUrl: "https://global.ecco.com/en/ladies/product-types/boots/ecco%2Bsoft%2B7%2Btred%2Bw-450463-51052", source: "ECCO · Soft 7 Tred Chelsea", alt: "Siyah nubuk, su geçirmez kadın Chelsea bot", caption: "Nubuk, iç fermuar ve teknik tabanlı Chelsea kalıbı.", type: "product" },
    ],
  },
  "aw27-character-leather": {
    shape: "Mat nubuk, eskitilmiş deri ve parlak yüzeyi tek malzeme gibi değerlendirme. Kalıp aynıyken yüzey etkisi, bakım ve üretim maliyetini karşılaştır.",
    colors: ["Celadon süet", "Siyah parlak deri", "Kahve patina"],
    styling: "CAPONE kombin fikri: mat nubukta ton sür ton yün, parlak deride sade koyu kıyafet; metal detayı küçük tut. Kaynaklar malzeme yönü verir, bot formu vermez.",
    stylingSource: "https://www.premierevision.com/en/articles/2ba9d745-83c1-f111-a6a9-6045bdf5ca6d/aw-27-28-leather-focus-key-materials-for-bags-shoes-and-apparel",
    examples: [
      { imageUrl: "https://image.celine.com/asset/458e8028-ac49-4792-9222-6cb1288882a8/365167029C-29CN_1_SUM26_W_V1.jpg?V2&im=Resize=(720)", sourceUrl: "https://www.celine.com/en-us/women/shoes/loafers/loafer-in-suede-calfskin-365167029C.29CN.40.html", source: "Celine · Suede Loafer", alt: "Celadon yeşili süet kadın loafer", caption: "Yüzey karşılaştırması için mevcut süet örneği.", type: "product" },
      { imageUrl: "https://cdn.media.amplience.net/i/clarks/26186665_GW_1?fmt=auto&w=750&qlt=75", sourceUrl: "https://www.clarks.com/en-it/torhill-bee/26186665-p", source: "Clarks · Torhill Bee Leather", alt: "Siyah deri bağcıklı kadın ayakkabısı", caption: "Daha düz ve koyu deri yüzey karşılaştırması.", type: "product" },
    ],
  },
  "aw27-weather-boot": {
    shape: "Hafif bilek botu ile daha yüksek, korumalı kış botunu ayır. Su geçirmezlik iddiası, ağırlık, yalıtım ve kaygan zemin performansı test edilmeden ürün önerme.",
    colors: ["Siyah", "Koyu kahve", "Toprak tonu"],
    styling: "CAPONE kombin fikri: siyah hafif botu günlük şehir pantolonuyla; kahve yüksek botu uzun kaban ve örgüyle dene. Bunlar mevcut ürünler, 2027/28 teyidi değil.",
    stylingSource: "https://www.premierevision.com/en/articles/350327a8-515e-f111-8fca-000d3a3a75fd/aw-27-28-color-preview-when-color-reveals-a-living-materiality",
    examples: [
      { imageUrl: "https://cloud.camper.com/is/image/YnJldW5pbmdlcjAx/K400645-002_LF.avif", sourceUrl: "https://www.camper.com/en_TR/women/shoes/brutus/camper-brutus_trek-K400645-002", source: "Camper · Brutus Trek GORE-TEX", alt: "Kahverengi deri, bağcıklı ve dişli tabanlı kış botu", caption: "Daha korumalı, kahverengi teknik bot karşılaştırması.", type: "product" },
      { imageUrl: "https://global.ecco.com/-/media/import/catalog/263/03/010102/450463/51052/450463-51052-m.jpg?mw=788", sourceUrl: "https://global.ecco.com/en/ladies/product-types/boots/ecco%2Bsoft%2B7%2Btred%2Bw-450463-51052", source: "ECCO · Soft 7 Tred Chelsea", alt: "Siyah nubuk, su geçirmez ve içten fermuarlı kadın Chelsea bot", caption: "Kısa Chelsea formu ve nubuk yüzey karşılaştırması.", type: "product" },
    ],
  },
  "aw27-dark-texture": {
    shape: "Koyu süet ile parlak veya grenli deriyi ayrı bak: leke, sürtünme, su ve renk atma riskleri değişir. Kaynaklar 2027/28 için bir bot yüksekliği belirtmiyor.",
    colors: ["Siyah süet", "Kakao kahve", "Yosun yeşili", "Miselyum beji"],
    styling: "CAPONE kombin fikri: siyah süeti gri yünle, kakao deriyi bej kabanla; yosun yeşilini küçük bir vurgu olarak dene. Renkler Première Vision öngörüsüdür, satış teyidi değildir.",
    stylingSource: "https://www.premierevision.com/en/articles/350327a8-515e-f111-8fca-000d3a3a75fd/aw-27-28-color-preview-when-color-reveals-a-living-materiality",
    examples: [
      { imageUrl: "https://cloud.camper.com/is/image/YnJldW5pbmdlcjAx/K400645-002_LF.avif", sourceUrl: "https://www.camper.com/en_TR/women/shoes/brutus/camper-brutus_trek-K400645-002", source: "Camper · Brutus Trek Brown", alt: "Koyu kahverengi deri kadın bilek botu", caption: "Koyu kahve mevcut deri yüzey örneği.", type: "product" },
      { imageUrl: "https://global.ecco.com/-/media/import/catalog/263/03/010102/450463/51052/450463-51052-m.jpg?mw=788", sourceUrl: "https://global.ecco.com/en/ladies/product-types/boots/ecco%2Bsoft%2B7%2Btred%2Bw-450463-51052", source: "ECCO · Soft 7 Tred Chelsea", alt: "Siyah yağlı nubuk yüzeyli Chelsea bot", caption: "Yağlı nubuk ile klasik süetin yüzey farkı.", type: "product" },
    ],
  },
};
