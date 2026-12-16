export type SeasonId = "spring" | "summer" | "autumn" | "winter";
export type EvidenceKind = "Öngörü" | "Defile" | "Malzeme" | "Talep";

export interface TrendEvidence {
  label: string;
  url: string;
  kind: EvidenceKind;
  published: string;
  scope: string;
}

export interface TrendVisual {
  imageUrl: string;
  sourceUrl: string;
  source: string;
  alt: string;
  caption: string;
  type: "product" | "material";
}

export interface TrendNote {
  id: string;
  season: SeasonId;
  title: string;
  detail: string;
  assessment: string;
  limitation: string;
  nextCheck: string;
  visual: TrendVisual;
  evidence: TrendEvidence[];
}

export const researchDate = "16 Aralık 2026";

export const seasons: { id: SeasonId; title: string; sourceSeason: string; context: string }[] = [
  {
    id: "spring",
    title: "İlkbahar 2027",
    sourceSeason: "SS27",
    context: "SS27 defile ve ayakkabı araştırmasından ilkbahar kullanımına ayrılmış CAPONE yorumu.",
  },
  {
    id: "summer",
    title: "Yaz 2027",
    sourceSeason: "SS27",
    context: "Aynı SS27 araştırmasının sıcak hava, sandalet ve malzeme yönüne ayrılmış CAPONE yorumu.",
  },
  {
    id: "autumn",
    title: "Sonbahar 2027",
    sourceSeason: "AW27/28",
    context: "AW27/28 için erken bileşen ve malzeme öngörüleri. Kadın defilesi teyidi bekleniyor.",
  },
  {
    id: "winter",
    title: "Kış 2027/28",
    sourceSeason: "AW27/28",
    context: "Aynı AW27/28 kaynaklarından kış kullanımına ayrılmış erken CAPONE hipotezleri.",
  },
];

export const trends: TrendNote[] = [
  {
    id: "ss27-lace-up-flat",
    season: "spring",
    title: "Bağcıklı düz ayakkabı",
    detail: "Esnek, alçak tabanlı bağcıklı düz; derby görünümü ile hafif yapı ayrı ürün denemeleri olarak incelenir.",
    assessment: "Defile işareti var · yerel talep doğrulaması bekliyor",
    limitation: "Podyumdaki görünürlük, Türkiye satışına veya tek bir bağcıklı kalıba doğrudan çevrilemez.",
    nextCheck: "SS27 resmî marka ürünlerinde yapı ve taban ayrıntısını; Türkiye arama ve satış işaretlerini karşılaştır.",
    visual: {
      imageUrl: "https://bottega-veneta.dam.kering.com/asset/e7d1eb97-971f-41f3-bc00-ff759523f03e/Medium/A00EE2V3XZ01000_A.jpg?v=1",
      sourceUrl: "https://www.bottegaveneta.com/en-us/gino-lace-up-shoe-black-814511987.html",
      source: "Bottega Veneta · Gino Lace-Up Shoe",
      alt: "Siyah, örgü deri yüzeyli kadın bağcıklı düz ayakkabı",
      caption: "Yumuşak yapılı bağcıklı ürün örneği; SS27 podyum kanıtı değildir.",
      type: "product",
    },
    evidence: [
      { label: "Future Snoops · SS27 kadın ayakkabısı", url: "https://www.futuresnoops.com/en/report/footwear-seasonal-takeaways-women-accessories-ss-27-runway-key-items", kind: "Öngörü", published: "8 Ekim 2026", scope: "Açık defile özeti; ayrıntılı platform verisi kapalı" },
      { label: "Fashion Field Notes · SS27 ayakkabı sayımı", url: "https://www.fashionfieldnotes.com/trends/footwear", kind: "Defile", published: "SS27 sayımı", scope: "Kaynağın etiketlediği look'lar; derby payı SS26'ya göre artıyor" },
    ],
  },
  {
    id: "ss27-soft-loafer",
    season: "spring",
    title: "Yumuşak loafer ve loafer hibriti",
    detail: "Yumuşak saya, hafif taban ve loaferın daha rahat formları; klasik sert mokasenden ayrı değerlendirilir.",
    assessment: "Defile ve editoryal işaret var · ürün detayı bekliyor",
    limitation: "Genel loafer görünürlüğü, yumuşak hibrit alt türünün satışını kanıtlamaz.",
    nextCheck: "Resmî ürün sayfalarında saya, astar ve taban yapısını doğrula; alt türü genel loaferdan ayrı izle.",
    visual: {
      imageUrl: "https://bottega-veneta.dam.kering.com/asset/2c1fe2ac-b0aa-496c-8727-79bb0a1e65b3/Medium/796697V5DZ02113_A.jpg?v=2",
      sourceUrl: "https://www.bottegaveneta.com/en-us/astaire-loafer-fondant-813856363.html",
      source: "Bottega Veneta · Astaire Loafer",
      alt: "Fondant renginde yumuşak derili kadın loafer",
      caption: "Yumuşak deri loafer örneği; SS27 podyum kanıtı değildir.",
      type: "product",
    },
    evidence: [
      { label: "Future Snoops · loafer hibriti", url: "https://www.futuresnoops.com/en/report/footwear-seasonal-takeaways-women-accessories-ss-27-runway-key-items", kind: "Öngörü", published: "8 Ekim 2026", scope: "SS27 podyum yönü" },
      { label: "Fashion Field Notes · loafer look payı", url: "https://www.fashionfieldnotes.com/trends/footwear", kind: "Defile", published: "SS27 sayımı", scope: "Kaynağın SS27 look'larında loafer %12; satış oranı değil" },
      { label: "Vogue · SS27 ayakkabı editoryali", url: "https://www.vogue.com/article/spring-2027-shoe-trends", kind: "Defile", published: "7 Aralık 2026", scope: "Aynı defile sezonunun editoryal okuması; ayrı satış verisi değil" },
    ],
  },
  {
    id: "ss27-elevated-thong",
    season: "summer",
    title: "Topuklu ve kare burunlu parmak arası",
    detail: "Düz kare burunlu ve alçak topuklu parmak arası iki ayrı alt siluet olarak izlenir; parmak arası konforu kritiktir.",
    assessment: "Defile işareti var · konfor ve talep kontrolü gerekli",
    limitation: "MICAM rehberindeki yüksek artış yüzdelerinin paydası ve Türkiye kapsamı açık değil; üretim adedi kararı verdirmez.",
    nextCheck: "Alt siluetleri ayır; resmî ürün örnekleri, parmak arası konfor testi ve yerel ilgiyi ölç.",
    visual: {
      imageUrl: "https://www.acnestudios.com/dw/image/v2/AAXV_PRD/on/demandware.static/-/Sites-acne-product-catalog/default/dw3a753248/images/A*/A*0922-/2000x/A*0922-290_A.jpg?sw=750&sh=1125",
      sourceUrl: "https://www.acnestudios.com/cn/en/ac-wn-shoe000023/AD0922-290.html",
      source: "Acne Studios · Kitten Heel Sandal",
      alt: "Altın renkli, ince topuklu deri parmak arası sandalet",
      caption: "Topuklu parmak arası ürün örneği; kare burun alt türünü temsil etmez.",
      type: "product",
    },
    evidence: [
      { label: "Future Snoops · yükseltilmiş parmak arası", url: "https://www.futuresnoops.com/en/report/footwear-seasonal-takeaways-women-accessories-ss-27-runway-key-items", kind: "Öngörü", published: "8 Ekim 2026", scope: "SS27 podyum özeti" },
      { label: "Fashion Field Notes · parmak arası payı", url: "https://www.fashionfieldnotes.com/trends/footwear", kind: "Defile", published: "SS27 sayımı", scope: "SS26 %1,9 → SS27 %3,3 look payı; satış değil" },
      { label: "MICAM × Livetrend · SS27 rehberi", url: "https://micam.it/wp-content/uploads/2026/07/LIVETREND__BUYERGUIDE_MICAM102_ITA.pdf", kind: "Öngörü", published: "2026", scope: "s.26–32; rehberdeki ürün görselleri yapay zekâ üretimi" },
    ],
  },
  {
    id: "ss27-woven-sandal",
    season: "summer",
    title: "Örgü, rafya ve doğal dokulu sandalet",
    detail: "Örgü yüzey, rafya etkisi ve doğal dokulu malzeme; ayağa temas, dayanım ve temizlenebilirlik ayrı test edilir.",
    assessment: "Malzeme ve fuar öngörüsü var · satış teyidi bekliyor",
    limitation: "Malzeme yönü, tek bir sandalet kalıbının veya topuk yüksekliğinin kazanan olacağını göstermez.",
    nextCheck: "Gerçek marka ürünlerinde örgü konstrüksiyonunu ve Türkiye kullanımına uygunluğu doğrula.",
    visual: {
      imageUrl: "https://api-frontassets.inwink.com/community/3fdfb6e8-a7ff-ed11-907c-6045bd8c1ae7/asset/94b06cb8-a405-f111-8333-000d3a2973d4/file?o=webp",
      sourceUrl: "https://www.premierevision.com/en/articles/5ae7cea9-a205-f111-8333-000d3a2973d4/spring-summer-27-decodings-leather",
      source: "Première Vision · SS27 deri yüzeyleri",
      alt: "Première Vision'ın SS27 için gösterdiği örgü ve sepet dokulu deri malzeme örnekleri",
      caption: "SS27 malzeme yönü; bitmiş sandalet modeli değildir.",
      type: "material",
    },
    evidence: [
      { label: "Première Vision · SS27 deri ve örgü", url: "https://www.premierevision.com/en/articles/5ae7cea9-a205-f111-8333-000d3a2973d4/spring-summer-27-decodings-leather", kind: "Malzeme", published: "9 Şubat 2026", scope: "Malzeme ve yüzey yönü; siluet/satış verisi değil" },
      { label: "MICAM × Livetrend · SS27 rehberi", url: "https://micam.it/wp-content/uploads/2026/07/LIVETREND__BUYERGUIDE_MICAM102_ITA.pdf", kind: "Öngörü", published: "2026", scope: "Macramé ve boho sandalet; görseller yapay zekâ üretimi" },
      { label: "İTKİB/İMA · Hedef 391", url: "https://ihkib.org.tr/content/files/uploads/13761/hedef-391-cift.pdf", kind: "Öngörü", published: "2026", scope: "s.28–31; Türkiye tasarım yorumu, satış sayımı değil" },
    ],
  },
  {
    id: "aw27-city-weather",
    season: "autumn",
    title: "Şehir ve hava koşulu hibritleri",
    detail: "Daha zarif üst yapı ile tutuş/iklim işlevi olan taban birleşimi araştırılır; belirli bir model henüz seçilmez.",
    assessment: "Erken öngörü · AW27/28 kadın defilesi bekleniyor",
    limitation: "Açık raporlar bot boyu, kalıp veya topuk için yeterli ürün kanıtı vermiyor.",
    nextCheck: "2027 Şubat/Mart kadın defileleri ve ardından resmî ürünlerle siluet düzeyini yeniden değerlendir.",
    visual: {
      imageUrl: "https://cloud.camper.com/is/image/JGVzaG9wMDNtYmlnZ3JleSQ=/K400231-001_LF.jpg",
      sourceUrl: "https://www.camper.com/en_TR/women/shoes/wanda/camper-wanda-K400231-001",
      source: "Camper · Wanda GORE-TEX",
      alt: "Siyah deri, hava koşullarına uygun kadın bilek botu",
      caption: "Zarif üst yapı ve su geçirmezlik için mevcut ürün örneği; AW27/28 modeli değildir.",
      type: "product",
    },
    evidence: [
      { label: "AEC × Trendstop · AW27/28", url: "https://componentescalzado.com/aec-presenta-las-tendencias-otono-invierno-2027-2028-con-una-mirada-que-une-nostalgia-innovacion-y-diseno-sensorial/", kind: "Öngörü", published: "11 Mart 2026", scope: "Ayakkabı bileşen ve üretim yönü" },
      { label: "Trendalytics · FW27 açık özet", url: "https://trendalytics.co/insights/fw27-womenswear-trend-forecast-data-driven-intelligence", kind: "Öngörü", published: "FW27 ön izleme", scope: "İklime uyumlu ayakkabı ifadesi; ürün kırılımı açık değil" },
    ],
  },
  {
    id: "aw27-character-leather",
    season: "autumn",
    title: "Karakterli deri, nubuk ve görünür detay",
    detail: "Grenli/parlak deri ile mat nubuk, patina, metal ve bağcık; her yüzey için üretim dayanımı ayrı incelenir.",
    assessment: "Malzeme yönü var · ürün ve talep teyidi bekliyor",
    limitation: "Malzeme fuarı ve bileşen öngörüsü doğrudan ayakkabı modeli veya satış rakamı değildir.",
    nextCheck: "AW27/28 resmî koleksiyonlarında malzeme ve detayın gerçek ürünlere geçip geçmediğini kontrol et.",
    visual: {
      imageUrl: "https://www.premierevision.com/images/community/3fdfb6e8-a7ff-ed11-907c-6045bd8c1ae7/asset/51291147-84c1-f111-a6a9-6045bdf5ca6d/file/image.webp?mw=1024",
      sourceUrl: "https://www.premierevision.com/en/articles/2ba9d745-83c1-f111-a6a9-6045bdf5ca6d/aw-27-28-leather-focus-key-materials-for-bags-shoes-and-apparel",
      source: "Première Vision · AW27/28 deri",
      alt: "AW27/28 kadifemsi ve nubuk deri yüzey örnekleri",
      caption: "AW27/28 malzeme yönü; bitmiş ayakkabı modeli değildir.",
      type: "material",
    },
    evidence: [
      { label: "Première Vision · AW27/28 deri", url: "https://www.premierevision.com/en/articles/2ba9d745-83c1-f111-a6a9-6045bdf5ca6d/aw-27-28-leather-focus-key-materials-for-bags-shoes-and-apparel", kind: "Malzeme", published: "6 Ekim 2026", scope: "Deri yüzeyi ve doku yönü" },
      { label: "AEC × Trendstop · AW27/28", url: "https://componentescalzado.com/aec-presenta-las-tendencias-otono-invierno-2027-2028-con-una-mirada-que-une-nostalgia-innovacion-y-diseno-sensorial/", kind: "Öngörü", published: "11 Mart 2026", scope: "Metal, bağcık ve üst yapı öngörüsü" },
    ],
  },
  {
    id: "aw27-weather-boot",
    season: "winter",
    title: "Kışa uygun hafif bot hipotezi",
    detail: "Hava koşuluna uyum, tutuş, ağırlık ve iç konforu birlikte incelenir; bot boyu ve topuk henüz belirlenmez.",
    assessment: "Erken öngörü · model önerisi için veri yetersiz",
    limitation: "AW27/28 kadın defilesi ve sezonun gerçek perakende ürünleri henüz görülmedi.",
    nextCheck: "2027 defile ve fuarlardan sonra bot siluetini; ardından konfor ve iklim kullanımını doğrula.",
    visual: {
      imageUrl: "https://cloud.camper.com/is/image/JGVzaG9wMDNtYmlnZ3JleSQ=/K400649-003_LF.jpg",
      sourceUrl: "https://www.camper.com/en_TR/women/shoes/peu/camper-peu_pista_gore_tex-K400649-003",
      source: "Camper · Peu Pista GORE-TEX",
      alt: "Siyah deri, hafif tabanlı ve tutuşlu kadın kış botu",
      caption: "İklim ve hafif taban için mevcut ürün örneği; AW27/28 modeli değildir.",
      type: "product",
    },
    evidence: [
      { label: "AEC × Trendstop · AW27/28", url: "https://componentescalzado.com/aec-presenta-las-tendencias-otono-invierno-2027-2028-con-una-mirada-que-une-nostalgia-innovacion-y-diseno-sensorial/", kind: "Öngörü", published: "11 Mart 2026", scope: "Şehir/iklim hibriti ve teknik taban yönü" },
      { label: "Trendalytics · FW27 açık özet", url: "https://trendalytics.co/insights/fw27-womenswear-trend-forecast-data-driven-intelligence", kind: "Öngörü", published: "FW27 ön izleme", scope: "Ayakkabı model ayrıntısı açık raporda yok" },
    ],
  },
  {
    id: "aw27-dark-texture",
    season: "winter",
    title: "Koyu ton ve dokulu yüzey",
    detail: "Patinalı deri, mat nubuk ve koyu tonların kış ürününe uygulanabilirliği incelenir; renk tek başına model seçtirmez.",
    assessment: "Malzeme yönü var · ürün doğrulaması bekliyor",
    limitation: "Kış bot/çizme formu veya Türkiye talebi için bu kaynaklarda doğrudan sayı yok.",
    nextCheck: "Gerçek AW27/28 ayakkabı koleksiyonlarında yüzey, renk ve bakım gereksinimini karşılaştır.",
    visual: {
      imageUrl: "https://www.premierevision.com/images/community/3fdfb6e8-a7ff-ed11-907c-6045bdf5ca6d/asset/e1e02ca5-83c1-f111-a6a9-6045bdf5ca6d/file/image.webp?mw=1024",
      sourceUrl: "https://www.premierevision.com/en/articles/2ba9d745-83c1-f111-a6a9-6045bdf5ca6d/aw-27-28-leather-focus-key-materials-for-bags-shoes-and-apparel",
      source: "Première Vision · AW27/28 koyu deri",
      alt: "AW27/28 için koyu tonlu parlak ve dokulu deri malzeme örnekleri",
      caption: "AW27/28 renk ve deri yüzeyi; bitmiş bot modeli değildir.",
      type: "material",
    },
    evidence: [
      { label: "Première Vision · AW27/28 deri", url: "https://www.premierevision.com/en/articles/2ba9d745-83c1-f111-a6a9-6045bdf5ca6d/aw-27-28-leather-focus-key-materials-for-bags-shoes-and-apparel", kind: "Malzeme", published: "6 Ekim 2026", scope: "Patina, nubuk ve koyu yüzey yönü" },
      { label: "AEC × Trendstop · AW27/28", url: "https://componentescalzado.com/aec-presenta-las-tendencias-otono-invierno-2027-2028-con-una-mirada-que-une-nostalgia-innovacion-y-diseno-sensorial/", kind: "Öngörü", published: "11 Mart 2026", scope: "Mikro doku ve yüzey öngörüsü" },
    ],
  },
];
