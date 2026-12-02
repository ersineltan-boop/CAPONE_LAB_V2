export const hispanitasListingHtml = `
<h1>WOMEN SHOES</h1>
<h2>2 products in Women Shoes</h2>
<a href="https://www.hispanitas.com/en/shoes/ladies/ankle-boot">Ankle boot</a>
<a href="https://www.hispanitas.com/en/shoes/ladies/ankle-boot/hi265085-62172" onclick="itemListClick('HI265085-62172', 'Botin BANGKOK CHOCOLATE', 'ZAPATOS', 'Mujer', 'Botin', 'HI265085', 'I', 'chocolate', '159.90', '159.90', 'zapatos/mujer')">Ankle boot Bangkok Chocolate</a>
`;

export const hispanitasSitemapXml = `<?xml version="1.0"?>
<urlset>
<url><loc>https://www.hispanitas.com/en/shoes/ladies/ankle-boot/hi265085-62172</loc></url>
<url><loc>https://www.hispanitas.com/en/shoes/ladies/ankle-boot/hi265178-62217</loc></url>
<url><loc>https://www.hispanitas.com/en/shoes/ladies/flat-sandal/chv264765-60043</loc></url>
<url><loc>https://www.hispanitas.com/en/shoes/men/sneaker/hi000001-1</loc></url>
</urlset>`;

export function hispanitasProductHtml(input: {
  model: string;
  variantId: string;
  slug?: string;
  name?: string;
  audience?: string;
  category?: string;
  images?: string[];
}): string {
  const slug = input.slug ?? "ankle-boot";
  const category = input.category ?? "Ankle-boot";
  const name = input.name ?? "Ankle boot Bangkok Chocolate";
  const images = input.images ?? [`${input.model}-C001_1`, `${input.model}-C001_2`];
  const gallery = images
    .map(
      (image) =>
        `<a href="https://cdn.hispanitas.com/images/${image}/w=1900,fit=scale-down,format=auto" class="pdp-galeria-enlace"></a>`,
    )
    .join("");
  return `<h1>${name}</h1>
<div class="pdp-galeria" id="fotosFichaD">${gallery}
<a href="https://cdn.hispanitas.com/images/OTHER-C001_1/w=1900,fit=scale-down,format=auto" class="pdp-galeria-enlace"></a>
</div>
<script>view_item", ecommerce: { items: [{
item_id: "${input.model}-${input.variantId}",
item_name: "${name}",
item_category: "SHOES",
item_category2: "${input.audience ?? "Ladies"}",
item_category3: "${category}",
item_category4: "${input.model}",
item_variant: "CHOCOLATE",
}]}</script>`;
}
