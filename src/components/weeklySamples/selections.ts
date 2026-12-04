export interface SampleIdea {
  season: "İlkbahar 2027" | "Yaz 2027";
  model: string;
  detail: string;
  colors: [string, string];
  brand: string;
  sourceUrl: string;
  imageUrl: string;
}

export interface WeeklySelection {
  date: string;
  title: string;
  ideas: SampleIdea[];
}

export const weeklySelections: WeeklySelection[] = [
  {
    date: "2026-12-02",
    title: "2 Aralık 2026",
    ideas: [
      {
        season: "İlkbahar 2027", model: "İnce tabanlı tekne ayakkabısı",
        detail: "Burun çevresinde mokasen dikişi, yassı deri bağcık ve esnek kauçuk taban.",
        colors: ["Konyak", "Lacivert"], brand: "ATP Atelier Nesso",
        sourceUrl: "https://atpatelier.com/products/nesso-black-grained-leather-boat-shoes",
        imageUrl: "https://cdn.shopify.com/s/files/1/0630/4540/2861/files/Nesso_Black_Grained_Leather_Boat_Shoes_Fall_25_ATP_Atelier_Front-kopiera.jpg?v=1746798351",
      },
      {
        season: "İlkbahar 2027", model: "Ayağı saran kapalı topuklu",
        detail: "Yumuşak napa, ağız kenarında gizli lastik ve yaklaşık 45 mm topuk.",
        colors: ["Siyah", "Vişne"], brand: "Margaux Augusta",
        sourceUrl: "https://margauxny.com/products/the-augusta-glove-pump-black-nappa",
        imageUrl: "https://cdn.shopify.com/s/files/1/1342/4137/files/augusta-glove-pump-black-nappa-profile.jpg?v=1789144856",
      },
      {
        season: "İlkbahar 2027", model: "Yanı açık bağcıklı sneaker",
        detail: "İç yanda açıklık, yumuşak kenar biyesi ve dolgulu topuk yakası.",
        colors: ["Pudra", "Taş beji"], brand: "Freda Salvador Eda",
        sourceUrl: "https://fredasalvador.com/products/eda-blush-suede",
        imageUrl: "https://cdn.shopify.com/s/files/1/0226/2693/files/001_A_9a8f0738-5deb-47db-9282-49b802c3357f.jpg?v=1742852308",
      },
      {
        season: "İlkbahar 2027", model: "Yuvarlak burunlu fiyonklu babet",
        detail: "Dekoltesi açık saya, ince deri fiyonk ve dolgulu fuspet.",
        colors: ["Kemik", "Bordo"], brand: "St. Agni Bow Ballet Flat",
        sourceUrl: "https://www.st-agni.com/products/bow-ballet-flat-black",
        imageUrl: "https://cdn.shopify.com/s/files/1/1139/4362/files/Ghost_S280-R27-43605BLK-26221-St_Agni-C-0247_a623cf21-d229-419a-a931-d03d764af7b0.jpg?v=1791419987",
      },
      {
        season: "İlkbahar 2027", model: "Fermuarlı kısa bot",
        detail: "Yumuşak deri saya ve hafif dişli taban. Bilek açıklığı ilk provada kontrol edilir.",
        colors: ["Siyah", "Bitter kahve"], brand: "Hereu Andreu R Sport",
        sourceUrl: "https://hereustudio.com/products/andreu-r-sport-polished-low-calf-zipped-boot-black",
        imageUrl: "https://cdn.shopify.com/s/files/1/0637/5794/3000/files/ANRSPOWFA26_Black_1.jpg?v=1776951243",
      },
      {
        season: "Yaz 2027", model: "Kapalı burunlu balıkçı sandalet",
        detail: "Önü kafes bantlı, arkası ayarlı. Daha ince bir tabanla denenir.",
        colors: ["Kum", "Taba"], brand: "Margaux Calypso",
        sourceUrl: "https://margauxny.com/products/the-calypso-fisherman-biscotti-suede",
        imageUrl: "https://cdn.shopify.com/s/files/1/1342/4137/files/calypso-biscotti-suede-3-quarter.jpg?v=1773866396",
      },
      {
        season: "Yaz 2027", model: "Rafya dokulu dolgu topuk",
        detail: "Bileğe dolanan bağ ve yaklaşık 55 mm hafif dolgu taban.",
        colors: ["Hasır beji", "Koyu kahve"], brand: "Cult Gaia Tobi",
        sourceUrl: "https://cultgaia.com/products/tobi-sandal-natural",
        imageUrl: "https://cdn.shopify.com/s/files/1/0336/7793/files/TOBISANDAL_NAT_260420_CultGaia_Product-PF2619728_WEBBED_fe118a7a-d38a-4634-9738-d4eff8156e6d.jpg?v=1778619623",
      },
      {
        season: "Yaz 2027", model: "Pencereli, kontrast dikişli sandalet",
        detail: "Tek parça deride geniş yan açıklıklar, belirgin kenar dikişi ve yaklaşık 45 mm topuk.",
        colors: ["Tarçın", "Ekru"], brand: "ATP Atelier Rosate",
        sourceUrl: "https://atpatelier.com/products/rosate-cannella-contrast-stitch-leather-cutout-heeled-sandals",
        imageUrl: "https://cdn.shopify.com/s/files/1/0630/4540/2861/files/Rosate_Cannella_Leather_Cutout-Heeled-Sandals_Summer-26_ATP_Atelier_Front.jpg?v=1775077565",
      },
      {
        season: "Yaz 2027", model: "Tek düğümlü düz terlik",
        detail: "İki yumuşak napa bandı yan tarafa doğru düğümlenir. Düğümün baskısı provada kontrol edilir.",
        colors: ["Siyah", "Tereyağı sarısı"], brand: "Emme Parsons Knot Pool Slide",
        sourceUrl: "https://www.emmeparsons.com/products/knot-pool-slide-in-black-nappa-and-rubber",
        imageUrl: "https://cdn.shopify.com/s/files/1/2246/7919/files/KNOT_POOL_SLIDE_BLACK_SIDE_9d84ffae-3c79-4562-bc9f-e49fb55298d1.jpg?v=1741376394",
      },
      {
        season: "Yaz 2027", model: "Çift tokalı spor sandalet",
        detail: "Dokulu iki ayarlı bant, dolgulu fuspet ve esnek kauçuk taban.",
        colors: ["Haki", "Sütlü kahve"], brand: "Larroudé Milan Sport",
        sourceUrl: "https://larroude.com/products/milan-sport-sandal-rain",
        imageUrl: "https://cdn.shopify.com/s/files/1/0425/9810/5254/files/L569-MILA-RAIN-3159.webp?v=1789678720",
      },
    ],
  },
];
