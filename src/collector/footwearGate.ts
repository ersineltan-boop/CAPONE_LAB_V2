import type { FootwearCategory } from "./types";

export type FootwearGateDecision =
  | "ACCEPT_FOOTWEAR"
  | "EXCLUDE_NON_FOOTWEAR"
  | "EXCLUDE_UNCERTAIN_PRODUCT_TYPE";

export type FootwearValidationMethod =
  | "VERIFIED_FOOTWEAR_COLLECTION"
  | "PRODUCT_TYPE"
  | "TAGS"
  | "TITLE_HANDLE_SUPPORT"
  | "STORED_PRODUCT_REVIEW"
  | "NONE";

export interface FootwearGateInput {
  title: string;
  productType?: string;
  tags?: string[];
  handle?: string;
  officialProductUrl?: string;
  collectionPath?: string;
  fromVerifiedFootwearCollection?: boolean;
}

export interface FootwearGateResult {
  decision: FootwearGateDecision;
  category: FootwearCategory | null;
  validationMethod: FootwearValidationMethod;
  matchedSignals: string[];
}

const STRONG_NON_FOOTWEAR_TERMS = [
  "BAG",
  "HANDBAG",
  "TOTE",
  "CLUTCH",
  "WALLET",
  "BELT",
  "SCARF",
  "HAT",
  "CAP",
  "JEWELRY",
  "JEWELLERY",
  "EARRING",
  "NECKLACE",
  "BRACELET",
  "SUNGLASSES",
  "EYEWEAR",
  "PERFUME",
  "FRAGRANCE",
  "CANDLE",
  "BEAUTY",
  "DRESS",
  "SKIRT",
  "TROUSER",
  "TROUSERS",
  "PANTS",
  "JEANS",
  "SHIRT",
  "TOP",
  "T-SHIRT",
  "TSHIRT",
  "KNITWEAR",
  "SWEATER",
  "JUMPER",
  "HOODIE",
  "CARDIGAN",
  "SWEATSHIRT",
  "BLOUSE",
  "BODYSUIT",
  "SHORTS",
  "JACKET",
  "COAT",
  "BLAZER",
  "SWIMWEAR",
  "UNDERWEAR",
  "SOCKS",
  "CROSSBODY",
  "POUCH",
  "KEYCHAIN",
  "ACCESSOR",
  "LIPSTICK",
  "MAKEUP",
  "COSMETIC",
  "GIFT CARD",
];

const FOOTWEAR_ALLOWLIST_TERMS = [
  "SHOES",
  "FOOTWEAR",
  "PUMPS",
  "PUMP",
  "HEELS",
  "HEEL",
  "SANDALS",
  "SANDAL",
  "BALLET FLATS",
  "BALLET FLAT",
  "FLATS",
  "FLAT SHOE",
  "LOAFERS",
  "LOAFER",
  "MULES",
  "MULE",
  "BOOTS",
  "BOOT",
  "ANKLE BOOTS",
  "ANKLE BOOT",
  "SNEAKERS",
  "SNEAKER",
  "SLIDES",
  "SLIDE",
  "SLIPPERS",
  "SLIPPER",
  "ESPADRILLES",
  "ESPADRILLE",
  "MARY JANES",
  "MARY JANE",
  "CLOGS",
  "CLOG",
  "WEDGES",
  "WEDGE",
  "SLINGBACK",
  "THONG",
  "FLIP FLOP",
  "SAPATO",
  "SAPATOS",
  "SAPATILHA",
  "BOTA",
  "BOTAS",
  "SANDALIA",
  "SANDÁLIA",
  "SANDALIAS",
  "SOCA",
  "SOCAS",
  "SALTO",
  "SALTOS",
  "RASTEIRA",
  "RASTEIRAS",
  "TENIS",
  "TÉNIS",
  "CHINELO",
  "CHINELOS",
  "MOCASSIM",
  "MOCASSINS",
  "CHAUSSURE",
  "CHAUSSURES",
  "BOTTINE",
  "BOTTINES",
  "ESCARPIN",
  "ESCARPINS",
  "BALLERINE",
  "BALLERINA",
  "SABOT",
];

const NON_FOOTWEAR_PATTERNS = [
  /\bhandbag/i,
  /\bclutch/i,
  /\bbag\b/i,
  /\btote\b/i,
  /\bcrossbody/i,
  /\bshoe care/i,
  /\bfoot care\b/i,
  /\bcare kit/i,
  /\baccessories\b/i,
  /\bjewell?ery/i,
  /\bearring/i,
  /\bnecklace/i,
  /\bracelet/i,
  /\bring\b/i,
  /\bwallet\b/i,
  /\bpouch\b/i,
  /\bkeychain/i,
  /\bsock/i,
  /\bperfume/i,
  /\bfragrance/i,
  /\bcandle/i,
  /\bbeauty\b/i,
  /\bdress\b/i,
  /\bskirt\b/i,
  /\btrouser/i,
  /\bpants\b/i,
  /\bjeans\b/i,
  /\bshirt\b/i,
  /\btop\b/i,
  /\bt-?shirt/i,
  /\bknitwear/i,
  /\bsweater/i,
  /\bjumper\b/i,
  /\bhoodie/i,
  /\bcardigan/i,
  /\bsweatshirt/i,
  /\bbodysuit/i,
  /\bblouse/i,
  /\bshorts\b/i,
  /\bjacket\b/i,
  /\bcoat\b/i,
  /\bblazer/i,
  /\bswimwear/i,
  /\bunderwear/i,
  /\bscarf/i,
  /\bbelt\b/i,
  /\bhat\b/i,
  /\bsunglasses/i,
  /\beyewear/i,
  /\blipstick/i,
  /\bmakeup/i,
  /\bcosmetic/i,
  /\bshipping protection\b/i,
  /\bprotection by route\b/i,
  /\brouteins\b/i,
  /\bthermal tights\b/i,
  /\btights\b/i,
  /\bhosiery\b/i,
  /\bgift[- ]card/i,
  /\beau de parfum/i,
  /\bedp\b/i,
  /\bcologne/i,
  /Category~Handbags/i,
  /dept:Accessories/i,
  /StyleName~BAG-/i,
];

const FOOTWEAR_COLLECTION_HINT =
  /shoe|footwear|heel|sandal|boot|flat|pump|mule|loafer|sneaker|sapato|sapatos|soca|socas|salto|bota|botas|sapatilha|rasteira|chinelo|mocassim|t[eêé]nis|tamanco|clog|escarpin|chaussure|bottine|ballerine/i;

const MENS_ONLY_HINT = /\bmen\b|\bmen'?s\b|\bmens\b|\bhomme\b|\bman\b|\bboy?s\b/i;
const WOMENS_HINT = /\bwomen\b|\bwomen'?s\b|\bwomens\b|\bfemme\b|\bladies\b|\bwoman\b|\bgirl?s\b/i;

function normalizeToken(value: string): string {
  return value.trim().toUpperCase();
}

function containsTerm(haystack: string, terms: string[]): string | null {
  const upper = normalizeToken(haystack);
  for (const term of terms) {
    const pattern = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (pattern.test(upper)) return term;
  }
  return null;
}

function joinSignals(parts: Array<string | undefined | null>): string {
  return parts.filter(Boolean).join(" ");
}

export function isFootwearCollectionPath(path: string): boolean {
  return FOOTWEAR_COLLECTION_HINT.test(path);
}

export function isVerifiedFootwearCollectionPath(path: string): boolean {
  const normalized = path.toLowerCase();
  if (!isFootwearCollectionPath(normalized)) return false;
  if (/\ball\b|\bnew-arrivals\b|\bshop-all\b|\bbest-sellers\b/.test(normalized)) {
    return false;
  }
  return true;
}

export function extractHandleFromProductUrl(productUrl: string): string {
  try {
    const pathname = new URL(productUrl).pathname;
    const match = pathname.match(/\/products\/([^/?#]+)/i);
    return match?.[1] ?? "";
  } catch {
    return "";
  }
}

export function isMerchandisingTag(tag: string): boolean {
  return /^top (?:sku|ventas)$/i.test(tag.trim()) ||
    /^(collection|badge|color|colour|size|recommended-product|complementary-product)\s*:/i.test(tag.trim());
}

function isOfficialJilSanderRingBallerina(title: string, url: string): boolean {
  return /^ring ballerina$/i.test(title.trim()) &&
    /^https:\/\/www\.jilsander\.com\/en-us\/ring-ballerina\/J15WZ\d{4}[A-Za-z0-9]+\.html$/i.test(url);
}

function officialCoperniBeltCategory(title: string, url: string): FootwearCategory | null {
  if (!/^https:\/\/(?:www\.)?coperni\.com\/products\/copsh\d+[a-z0-9-]+$/i.test(url)) return null;
  if (/^belt ballerinas$/i.test(title.trim())) return "BALLERINA";
  if (/^belt flip flops$/i.test(title.trim())) return "SANDAL";
  if (/^belt cavalier$/i.test(title.trim())) return "BOOT";
  return null;
}

export function hasStrongNonFootwearSignal(input: FootwearGateInput): string | null {
  // Some official stores place actual SHOES under the ACCESSORIES department.
  // Ignore only that exact broad tag when the product type independently proves
  // footwear. Specific bag/clothing/care evidence still takes precedence.
  const explicitShoeType = /^shoes$/i.test(input.productType?.trim() ?? "");
  const evidenceTags = (input.tags ?? []).filter((tag) =>
    !isMerchandisingTag(tag) && !(explicitShoeType && /^accessories$/i.test(tag.trim())),
  );
  const officialTrainers = explicitShoeType && input.fromVerifiedFootwearCollection === true &&
    /^(?:https:\/\/www\.farfetch\.com)?\/uk\/shopping\/women\/trainers-1\/items\.aspx$/.test(input.collectionPath ?? '');
  let reviewTitle=input.title,reviewHandle=input.handle??'';
  if (/^https:\/\/www\.unisa-europa\.com\/en-GB\//i.test(reviewHandle)) {
    reviewHandle = reviewHandle.replace(/\?color=[^&#]*/i, "");
  }
  if(officialTrainers&&/\b(?:sneakers?|trainers?)\s*$/i.test(input.title)){
    // A quoted model/colorway nickname is not its product type. Remove only
    // that quoted span and its unambiguous URL slug; outside evidence stays.
    for(const match of input.title.matchAll(/"([^"]+)"/g)){
      reviewTitle=reviewTitle.replace(match[0],'');
      const slug=match[1]!.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
        .replace(/['"/]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
      if(!slug)continue;
      const pattern=`(^|[-/])${slug}(?=[-./?#]|$)`;
      if([...reviewHandle.matchAll(new RegExp(pattern,'gi'))].length===1)
        reviewHandle=reviewHandle.replace(new RegExp(pattern,'i'),'$1');
    }
  }
  const rawSignals = joinSignals([
    reviewTitle,
    input.productType,
    ...evidenceTags,
    reviewHandle,
  ]);
  // A bag-shaped ornament on an explicitly named pump is construction detail.
  // Remove only that modifier; any other bag signal still excludes the item.
  const bagEmbellishedPump = explicitShoeType && input.fromVerifiedFootwearCollection === true &&
    /\bbag[- ]embellished\b/i.test(input.title) && /\bpumps?\s*$/i.test(input.title);
  // Observed official Boots styles name attached pouches, bag details and
  // sweater-letter uppers. Strip only those construction phrases; independent
  // bag, pouch or clothing evidence still excludes the product.
  const officialBoots = explicitShoeType && input.fromVerifiedFootwearCollection === true &&
    /^(?:https:\/\/www\.farfetch\.com)?\/uk\/shopping\/women\/boots-1\/items\.aspx$/.test(input.collectionPath ?? '');
  let constructionSignals = rawSignals;
  const officialPetiteJolieFootwear = input.fromVerifiedFootwearCollection === true &&
    /^https:\/\/(?:www\.)?petitejolie\.com\.br\/[a-z0-9-]+\/p(?:[?#]|$)/i.test(input.officialProductUrl || input.handle || "") &&
    /^(?:BOOT|ANKLE BOOT|PUMP|SLINGBACK|BALLERINA|MARY JANE|LOAFER|MULE|SANDAL|THONG|WEDGE|SNEAKER|OTHER FOOTWEAR)$/i.test(input.productType?.trim() ?? "") &&
    /^(?:Chinelo|Sandália|Bota|Tamanco|Tênis|Sapatilha|Mocassim)\b/i.test(input.title.trim());
  if (officialPetiteJolieFootwear && /\bjeans blue\b/i.test(input.title)) {
    constructionSignals = constructionSignals.replace(/\bjeans[ -]+blue\b/gi, "denim-blue");
  }
  if (officialBoots && /\b(?:boots?|booties) with pouch\s*$/i.test(input.title))
    constructionSignals = constructionSignals.replace(/\b(boots?|booties)[ -]+with[ -]+pouch\b/gi,'$1');
  if (officialBoots && /\b\d+(?:\.\d+)?mm pouch boots?\s*$/i.test(input.title))
    constructionSignals = constructionSignals.replace(/\bpouch([ -]+boots?)\b/gi,'$1');
  if (officialBoots && /\bsweater letter boots?\s*$/i.test(input.title))
    constructionSignals = constructionSignals.replace(/\bsweater([ -]+letter[ -]+boots?)\b/gi,'$1');
  if (officialBoots && /\bbag[- ]detail\b/i.test(input.title) && /\bboots?\s*$/i.test(input.title))
    constructionSignals = constructionSignals.replace(/\bbag[- ]detail\b/gi,'detail');
  if(officialTrainers){
    // Height and sock-upper descriptions are not tops or standalone socks.
    constructionSignals=constructionSignals.replace(/\b(low|mid|high|hi)[ -]+top\b/gi,'$1');
    if(/\bhigh[- ]sock sneaks?\b/i.test(input.title))
      constructionSignals=constructionSignals.replace(/\bhigh[- ]sock([ -]+sneaks?)\b/gi,'high$1');
    // Observed model/collaboration names need a terminal footwear noun.
    // Any independent dress, blazer, makeup or handbag signal remains intact.
    if(/\bsneakers?\s*$/i.test(input.title)){
      if(/\bdress[- ]up\b/i.test(input.title))constructionSignals=constructionSignals.replace(/\bdress[- ]up\b/gi,'style');
      if(/\bblazer (?:low|mid)\b/i.test(input.title))constructionSignals=constructionSignals.replace(/\bblazer([ -]+(?:low|mid))\b/gi,'$1');
      if(/\bblack[- ]jeans sneakers?\s*$/i.test(input.title))constructionSignals=constructionSignals.replace(/\bblack[- ]jeans\b/gi,'denim');
      if(/^Tommy Jeans\b/i.test(input.title))constructionSignals=constructionSignals.replace(/\btommy[ -]+jeans\b/gi,'brand');
      if(/^Bape Clutch Sta sneakers?\s*$/i.test(input.title))constructionSignals=constructionSignals.replace(/\bclutch[ -]+sta\b/gi,'style');
    }
  }
  const haystack = bagEmbellishedPump ? constructionSignals.replace(/\bbag[- ]embellished\b/gi,'embellished') : constructionSignals;

  const footwearOverride = hasTitleHandleFootwearSupport(input) ??
    (/^ballerina$/i.test(input.productType ?? "") && isOfficialJilSanderRingBallerina(input.title, input.handle ?? "")
      ? "official-jil-sander-ring-ballerina" : null);
  // "Lipstick" names real loafer and ballet-flat styles. Require
  // the footwear collection, explicit shoe type and terminal shoe noun; a
  // lipstick with a footwear-print name remains cosmetics.
  const lipstickFootwearStyle = explicitShoeType && input.fromVerifiedFootwearCollection === true &&
    /\blipstick\b/i.test(input.title) && /\b(?:loafers?|ballet flats?)\s*$/i.test(input.title);
  const officialUnisaDressFootwear =
    /^https:\/\/www\.unisa-europa\.com\/en-GB\/[a-z0-9-]+-\d+(?:\?|#|$)/i.test(input.officialProductUrl || input.handle || "") &&
    /^dress\s+(?:sandals?|shoes?|boots?|loafers?|pumps?|mules?|wedges?|sneakers?|espadrilles?|ballerinas?|flats?|slingbacks?)\b/i.test(input.title.trim());

  if (input.handle && /^bag/i.test(input.handle)) return "handle:bag";
  if (input.handle && /^b-/i.test(input.handle) && /\bbag\b/i.test(haystack)) {
    return "handle:bag-prefix";
  }
  if (/\bshipping protection\b/i.test(haystack) || /\bprotection by route\b/i.test(haystack)) {
    return "shipping-protection";
  }
  if (/\brouteins\b/i.test(haystack)) return "route-protection";
  if (/\bgift[- ]card/i.test(haystack)) return "gift-card";
  if (/\blipstick/i.test(haystack) && !lipstickFootwearStyle) return "lipstick";
  if (/\bmakeup/i.test(haystack)) return "makeup";

  for (const pattern of NON_FOOTWEAR_PATTERNS) {
    if (pattern.test(haystack)) {
      const source = pattern.source;
      const overrideSafe =
        (lipstickFootwearStyle && source.includes("lipstick")) ||
        source.includes("scarf") ||
        source.includes("belt") ||
        source.includes("cap") ||
        source.includes("hat") ||
        source.includes("top") ||
        source.includes("ring") ||
        source.includes("sock");
      if (footwearOverride && overrideSafe) {
        continue;
      }
      if (officialUnisaDressFootwear && source.includes("dress")) continue;
      return source;
    }
  }

  const typeHit = containsTerm(input.productType ?? "", STRONG_NON_FOOTWEAR_TERMS);
  if (typeHit) return `product_type:${typeHit}`;

  for (const tag of evidenceTags) {
    const tagHit = containsTerm(tag, STRONG_NON_FOOTWEAR_TERMS);
    // "cap toe" describes shoe construction; an actual "cap" tag still excludes.
    if (tagHit === "CAP" && /^cap[- ]toe$/i.test(tag.trim())) continue;
    if (tagHit) return `tag:${tagHit}`;
  }

  return null;
}

export function hasStrongFootwearSignal(input: FootwearGateInput): {
  method: FootwearValidationMethod;
  signal: string;
} | null {
  const typeHit = containsTerm(input.productType ?? "", FOOTWEAR_ALLOWLIST_TERMS);
  if (typeHit) return { method: "PRODUCT_TYPE", signal: typeHit };

  const evidenceTags = (input.tags ?? []).filter((tag) => !isMerchandisingTag(tag));
  for (const tag of evidenceTags) {
    const tagHit = containsTerm(tag, FOOTWEAR_ALLOWLIST_TERMS);
    if (tagHit) return { method: "TAGS", signal: tagHit };
  }

  return null;
}

function categoryEvidenceText(input: FootwearGateInput): string {
  return joinSignals([
    input.title,
    input.productType,
    ...(input.tags ?? []),
    input.collectionPath,
  ]).toLowerCase();
}

function productTitleEvidence(input: FootwearGateInput): string {
  return joinSignals([input.title, input.productType, input.handle]).toLowerCase();
}

function hasExplicitSneakerEvidence(text: string): boolean {
  return /\bsneaker|\btrainer|\btenis\b|\bt[eé]nis\b|\btennis shoe|\bcupsole|\brunning shoe|\bskate shoe\b/.test(
    text,
  );
}

function hasExplicitBalletEvidence(text: string): boolean {
  return /\bballerin|\bballet flat|\bflat shoe|\bcasual flat|\bballerine|\bmary[- ]?janes?\b/.test(text);
}

function hasMixedSapatilhaTenisCollection(text: string): boolean {
  return /sapatilhas?\s*e\s*t[eé]nis|t[eé]nis\s*e\s*sapatilhas?/.test(text);
}

export function inferFootwearCategoryFromSignals(input: FootwearGateInput): FootwearCategory | null {
  const collectionText = categoryEvidenceText(input);
  const titleType = productTitleEvidence(input);

  if (/\bthong\b|\bflip[- ]flops?\b|\bchinelo\b/.test(collectionText)) return "THONG";
  if (/\bankle boot|\bankle-boot/.test(collectionText)) return "ANKLE_BOOT";
  if (/\bknee[- ]high boot|\bknee boot|\bboots?\b|\bbota\b|\bbotas\b|\bbottine/.test(collectionText)) {
    return "BOOT";
  }
  if (/\bsling[- ]?back|\bslingback/.test(titleType)) return "SLINGBACK";

  // Product-title sneaker / Portuguese ténis evidence beats generic "sapatilha".
  // Do not treat collection-only "SAPATILHAS E TÉNIS" as proof every item is a sneaker.
  if (hasExplicitSneakerEvidence(titleType)) return "SNEAKER";

  if (hasExplicitBalletEvidence(titleType)) return "BALLERINA";
  if (/\bmary jane/.test(titleType)) return "MARY_JANE";

  if (/\bsapatilha/.test(titleType)) {
    if (hasMixedSapatilhaTenisCollection(collectionText)) return "OTHER_FOOTWEAR";
    return "BALLERINA";
  }

  if (/\bloafer|\bmocassim|\bmoccasin|\bmocassin/.test(collectionText)) return "LOAFER";
  // The legacy taxonomy has no dedicated slipper bucket.  Keep the existing
  // project convention and map an explicit retailer slipper category to the
  // closest supported silhouette instead of leaving it unresolved.
  if (/\bslippers?\b/.test(collectionText)) return "LOAFER";
  if (/\bmule/.test(collectionText)) return "MULE";
  if (/\bwedge/.test(collectionText)) return "WEDGE";
  if (/\bsandal|\bslide|\bsandalia|\bsandália|\brasteira/.test(collectionText)) return "SANDAL";
  if (/\bpump|\bheel|\bstiletto|\bkitten|\bsalto|\bescarpin/.test(collectionText)) return "PUMP";
  if (/\bclog|\bsoca\b|\bsocas\b|\bsabot/.test(collectionText)) return "MULE";

  const strong = hasStrongFootwearSignal(input);
  if (strong) return "OTHER_FOOTWEAR";

  return null;
}

function hasTitleHandleFootwearSupport(input: FootwearGateInput): string | null {
  // The terminal shoe noun distinguishes "ring ballerinas" from a
  // "ballerina ring" without weakening the jewellery exclusion.
  if (input.fromVerifiedFootwearCollection && /^shoes$/i.test(input.productType ?? '') &&
      /\bballerinas?\s*$/i.test(input.title)) return "terminal-ballerina";
  const text = joinSignals([input.title, input.handle]).toLowerCase();
  const hits = [
    /\bshoe/i,
    /\bfootwear/i,
    /\bsandal/i,
    /\bboot/i,
    /\bpump/i,
    /\bheel/i,
    /\bflat/i,
    /\bloafer/i,
    /\bmule/i,
    /\bsneaker/i,
    /\bslide/i,
    /\bflip[- ]flops?\b/i,
    /\bslipper/i,
    /\bwedge/i,
    /\bespar/i,
    /\bespadrille/i,
    /\bmoccasin/i,
    /\bmocassin/i,
    /\bmary[- ]?janes?\b/i,
    /\bslingback/i,
    /\bclog/i,
    /\bcreepers?\b/i,
  ];
  for (const pattern of hits) {
    if (pattern.test(text)) return pattern.source;
  }
  return null;
}

export function isMensOnlyProduct(input: FootwearGateInput): boolean {
  const text = joinSignals([input.title, input.productType, ...(input.tags ?? []), input.handle]);
  if (WOMENS_HINT.test(text)) return false;
  return MENS_ONLY_HINT.test(text);
}

export function evaluateFootwearProduct(input: FootwearGateInput): FootwearGateResult {
  const matchedSignals: string[] = [];

  const coperniCategory = officialCoperniBeltCategory(input.title, input.officialProductUrl ?? input.handle ?? "");
  const expectedCoperniType = coperniCategory === "BALLERINA" ? /^ballerinas?$/i : coperniCategory === "SANDAL" ? /^sandals?$/i : /^boots?$/i;
  const coperniType = input.productType?.match(/^(?:AW\d+|PF\d+|SS\d+|CARRYOVER) \(([^)]+)\)$/i)?.[1] ?? input.productType ?? "";
  if (coperniCategory && expectedCoperniType.test(coperniType)) {
    return { decision: "ACCEPT_FOOTWEAR", category: coperniCategory, validationMethod: "PRODUCT_TYPE", matchedSignals: ["official-coperni-belt-footwear"] };
  }

  const nonFootwear = hasStrongNonFootwearSignal(input);
  if (nonFootwear) {
    return {
      decision: "EXCLUDE_NON_FOOTWEAR",
      category: null,
      validationMethod: "NONE",
      matchedSignals: [nonFootwear],
    };
  }

  if (isMensOnlyProduct(input)) {
    return {
      decision: "EXCLUDE_NON_FOOTWEAR",
      category: null,
      validationMethod: "NONE",
      matchedSignals: ["mens-only"],
    };
  }

  const strongFootwear = hasStrongFootwearSignal(input);
  if (strongFootwear) {
    matchedSignals.push(`${strongFootwear.method}:${strongFootwear.signal}`);
    const category = inferFootwearCategoryFromSignals(input);
    if (category) {
      return {
        decision: "ACCEPT_FOOTWEAR",
        category,
        validationMethod: strongFootwear.method,
        matchedSignals,
      };
    }
  }

  if (input.fromVerifiedFootwearCollection) {
    const category = inferFootwearCategoryFromSignals(input) ?? "OTHER_FOOTWEAR";
    matchedSignals.push("verified-footwear-collection");
    return {
      decision: "ACCEPT_FOOTWEAR",
      category,
      validationMethod: "VERIFIED_FOOTWEAR_COLLECTION",
      matchedSignals,
    };
  }

  const titleSupport = hasTitleHandleFootwearSupport(input);
  if (titleSupport && strongFootwear) {
    matchedSignals.push(`title:${titleSupport}`);
    const category = inferFootwearCategoryFromSignals(input);
    if (category) {
      return {
        decision: "ACCEPT_FOOTWEAR",
        category,
        validationMethod: "TITLE_HANDLE_SUPPORT",
        matchedSignals,
      };
    }
  }

  return {
    decision: "EXCLUDE_UNCERTAIN_PRODUCT_TYPE",
    category: null,
    validationMethod: "NONE",
    matchedSignals,
  };
}

export function evaluateStoredPilotProduct(input: {
  sourceDescription?: string;
  sourceProductType?: string;
  collectionPath?: string | null;
  sourceCategoryPath?: string | null;
  sourceCategoryUrl?: string | null;
  productName: string;
  productUrl: string;
  category: FootwearCategory | null;
}): FootwearGateResult {
  const coperniCategory = officialCoperniBeltCategory(input.productName, input.productUrl);
  if (coperniCategory && input.category === coperniCategory) {
    return { decision: "ACCEPT_FOOTWEAR", category: coperniCategory, validationMethod: "STORED_PRODUCT_REVIEW", matchedSignals: ["official-coperni-belt-footwear"] };
  }
  const officialRingBallerina = input.category === "BALLERINA" && isOfficialJilSanderRingBallerina(input.productName, input.productUrl);
  const handle = officialRingBallerina ? input.productUrl : extractHandleFromProductUrl(input.productUrl);
  const verifiedFarfetchCollection = /^https:\/\/www\.farfetch\.com\/uk\/shopping\/women\/[^/?#]+-item-\d+\.aspx$/.test(input.productUrl) &&
    /^https:\/\/www\.farfetch\.com\/uk\/shopping\/women\/(?:trainers|boots|pumps|sandals|ballerinas|loafers|mules|espadrilles|derby-oxford-shoes|flip-flops-slides|slippers)-1\/items\.aspx$/.test(input.sourceCategoryUrl ?? '');
  const verifiedPetiteJolieCollection = input.category !== null && input.category !== "OTHER_FOOTWEAR" &&
    /^https:\/\/(?:www\.)?petitejolie\.com\.br\/[a-z0-9-]+\/p(?:[?#]|$)/i.test(input.productUrl) &&
    /^\/Calçados\/[^/]+\//i.test(input.sourceCategoryPath ?? input.collectionPath ?? "");

  const nonFootwearGate = evaluateFootwearProduct({
    title: input.productName,
    productType: officialRingBallerina ? "Ballerina" : verifiedFarfetchCollection ? "Shoes" : verifiedPetiteJolieCollection ? input.category!.replaceAll("_", " ") : "",
    tags: verifiedFarfetchCollection ? ['women'] : verifiedPetiteJolieCollection ? ["Feminino", "Calçados"] : [],
    handle,
    officialProductUrl: input.productUrl,
    fromVerifiedFootwearCollection: verifiedFarfetchCollection || verifiedPetiteJolieCollection,
    collectionPath: verifiedFarfetchCollection
      ? input.sourceCategoryPath ?? input.sourceCategoryUrl ?? undefined
      : verifiedPetiteJolieCollection ? input.sourceCategoryPath ?? input.collectionPath ?? undefined : undefined,
  });

  if (nonFootwearGate.decision === "EXCLUDE_NON_FOOTWEAR") {
    return {
      ...nonFootwearGate,
      validationMethod: "STORED_PRODUCT_REVIEW",
    };
  }

  // Pedro's collector verifies this translation against the product's own
  // description. Laces alone do not establish Oxford or Derby construction.
  if (input.category === "OTHER_FOOTWEAR" &&
      input.collectionPath === "/collections/ver-todo-calzado" &&
      /^https:\/\/pedromiralles\.com\/products\/[a-z0-9-]+$/.test(input.productUrl) &&
      /^(?:Lace-up footwear|ZAPATOS PLANOS\s+\(Lace-up footwear\))$/i.test(input.sourceProductType?.trim() ?? "")) {
    return {
      decision: "ACCEPT_FOOTWEAR",
      category: input.category,
      validationMethod: "STORED_PRODUCT_REVIEW",
      matchedSignals: ["official-pedro-lace-up-footwear"],
    };
  }

  const exactProductFootwearCategory=/\/women\/shoes\/(?:ballet-pumps|oxfords-derbies|sneakers|loafers)(?:\/|\s|$)|\/uk\/shopping\/women\/(?:espadrilles|derby-oxford-shoes|slippers|flip-flops-slides)-1\/items\.aspx(?:\s|$)/
    .test(`${input.sourceCategoryPath??''} ${input.sourceCategoryUrl??''}`);
  const exactNetAPorterEspadrilles = input.sourceCategoryUrl === 'https://www.net-a-porter.com/en-gb/shop/shoes/espadrilles' &&
    /^https:\/\/www\.net-a-porter\.com\/en-gb\/shop\/product\//.test(input.productUrl);
  if(input.category==='OTHER_FOOTWEAR'&&(exactProductFootwearCategory || exactNetAPorterEspadrilles))return {
    decision:'ACCEPT_FOOTWEAR',category:input.category,validationMethod:'STORED_PRODUCT_REVIEW',
    matchedSignals:['exact-source-product-category'],
  };

  // Hispanitas publishes Derby and Transitional Barefoot as their own women's
  // shoe categories. The shared taxonomy has no silhouette for either name.
  const hispanitasPath = input.sourceCategoryPath ?? input.collectionPath ?? "";
  const hispanitasOpaque = input.category === "OTHER_FOOTWEAR" &&
    /^https:\/\/www\.hispanitas\.com\/en\/shoes\/ladies\/(?:derby|transitional-barefoot)\/[a-z0-9]+-\d+$/i.test(input.productUrl) &&
    hispanitasPath.startsWith("/en/shoes/ladies/") &&
    input.productUrl.startsWith(`https://www.hispanitas.com${hispanitasPath}/`);
  if (hispanitasOpaque) {
    return {
      decision: "ACCEPT_FOOTWEAR",
      category: "OTHER_FOOTWEAR",
      validationMethod: "STORED_PRODUCT_REVIEW",
      matchedSignals: ["official-hispanitas-category"],
    };
  }

  // Gianvito Rossi women's shoes whose own text names no single silhouette.
  // The official PDP path is the evidence; another host or department is not.
  const gianvitoOpaque = input.category === "OTHER_FOOTWEAR" &&
    input.collectionPath === "/mt_en/woman/shoes/" &&
    /^https:\/\/www\.gianvitorossi\.com\/mt_en\/woman\/shoes\/[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9.]+\.html$/i.test(input.productUrl);
  if (gianvitoOpaque) {
    return {
      decision: "ACCEPT_FOOTWEAR",
      category: "OTHER_FOOTWEAR",
      validationMethod: "STORED_PRODUCT_REVIEW",
      matchedSignals: ["official-gianvito-rossi-womens-shoes"],
    };
  }

  const titleSupport = hasTitleHandleFootwearSupport({
    title: input.productName,
    handle,
  });

  if (input.category && input.category !== "OTHER_FOOTWEAR") {
    return {
      decision: "ACCEPT_FOOTWEAR",
      category: input.category,
      validationMethod: "STORED_PRODUCT_REVIEW",
      matchedSignals: ["stored-footwear-category"],
    };
  }

  if (input.category === "OTHER_FOOTWEAR" && titleSupport) {
    return {
      decision: "ACCEPT_FOOTWEAR",
      category: input.category,
      validationMethod: "STORED_PRODUCT_REVIEW",
      matchedSignals: [`stored-category-with-title:${titleSupport}`],
    };
  }

  // Opaque names require independent physical construction evidence, not a
  // generic "Shoes" type/tag that can be copied from collection membership.
  const description = (input.sourceDescription ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  if (input.category === "OTHER_FOOTWEAR" &&
      /\btoe\b/i.test(description) &&
      /\b(?:rubber|leather) (?:out)?sole\b/i.test(description) &&
      /\blace[- ]up\b/i.test(description)) {
    return {
      decision: "ACCEPT_FOOTWEAR",
      category: "OTHER_FOOTWEAR",
      validationMethod: "STORED_PRODUCT_REVIEW",
      matchedSignals: ["description:toe+sole+lace-up"],
    };
  }

  if (!titleSupport) {
    return {
      decision: "EXCLUDE_UNCERTAIN_PRODUCT_TYPE",
      category: null,
      validationMethod: "STORED_PRODUCT_REVIEW",
      matchedSignals: ["insufficient-footwear-evidence"],
    };
  }

  return {
    decision: "ACCEPT_FOOTWEAR",
    category: input.category,
    validationMethod: "STORED_PRODUCT_REVIEW",
    matchedSignals: [`title:${titleSupport}`],
  };
}

// Backward-compatible helpers used by legacy imports/tests.
export function isNonFootwear(input: {
  title: string;
  productType: string;
  tags: string[];
  handle: string;
}): boolean {
  return (
    evaluateFootwearProduct({
      title: input.title,
      productType: input.productType,
      tags: input.tags,
      handle: input.handle,
    }).decision === "EXCLUDE_NON_FOOTWEAR"
  );
}

export function normalizeFootwearCategory(input: {
  title: string;
  productType: string;
  tags: string[];
}): FootwearCategory | null {
  return evaluateFootwearProduct({
    title: input.title,
    productType: input.productType,
    tags: input.tags,
    handle: "",
  }).category;
}
