import type { SeasonId } from "./trends";

export const SEASON_REPORT_BUCKET = "capone-season-reports";

export interface SeasonReport {
  id: SeasonId;
  path: string;
  filename: string;
  pages: number;
  lead: string;
  focus: string[];
  evidence: string;
}

export const seasonReports: readonly SeasonReport[] = [
  {
    id: "spring", path: "2027/spring.pdf",
    filename: "CAPONE_LAB_Ilkbahar_2027_Gorsel_Ayakkabi_Arastirmasi.pdf", pages: 24,
    lead: "Yumuşak loafer, Mary Jane, ince sneaker, büzgülü babet ve geçiş kalıpları.",
    focus: ["Gerçek SS27 ürünleri", "Büzgülü loafer / babet ayrı yapı", "Renk, kombin ve numune kararı"],
    evidence: "SS27 ürün + defile; yerel talep ayrıca doğrulanacak",
  },
  {
    id: "summer", path: "2027/summer.pdf",
    filename: "CAPONE_LAB_Yaz_2027_Gorsel_Ayakkabi_Arastirmasi.pdf", pages: 11,
    lead: "Sandalet oranları, örgü mule, parmak arası alt türleri ve yazlık malzeme.",
    focus: ["SS27 marka ve podyum görselleri", "APLF / Première Vision malzemesi", "Üç kalıp denemesi"],
    evidence: "SS27 ürün + malzeme; Türkiye satış teyidi yok",
  },
  {
    id: "autumn", path: "2027/autumn.pdf",
    filename: "CAPONE_LAB_Sonbahar_2027_Gorsel_Ayakkabi_Arastirmasi.pdf", pages: 8,
    lead: "Karakterli deri, şehir ve hava koşulu geçişi, loafer ile bağcıklı yapı.",
    focus: ["AW27/28 malzeme fotoğrafları", "Mevcut ürünler yapı örneği", "2027 kadın ürünleri bekleniyor"],
    evidence: "Erken AW27/28 öngörüsü; model teyidi bekliyor",
  },
  {
    id: "winter", path: "2027/winter.pdf",
    filename: "CAPONE_LAB_Kis_2027_28_Gorsel_Ayakkabi_Arastirmasi.pdf", pages: 8,
    lead: "Kuru şehir ve yağış için ayrı bot yapıları, koyu yüzey ve test planı.",
    focus: ["AW27/28 malzeme yönü", "Botlar mevcut yapı örneği", "Tutuş, su ve bakım testi"],
    evidence: "Erken AW27/28 hipotezi; bot silueti teyitsiz",
  },
];
