export type SeasonId = "spring" | "summer" | "autumn" | "winter";

export type Visual = {
  image: string;
  url: string;
  label: string;
  type: "SS27 ürün" | "Güncel yapı örneği" | "Sezon malzemesi";
  note: string;
};

export type Source = {
  label: string;
  url: string;
  type: "Defile" | "Öngörü" | "Malzeme" | "Ürün" | "Sosyal keşif";
  scope: string;
};

export type Story = {
  number: string;
  title: string;
  thesis: string;
  shape: string;
  colors: string;
  styling: string;
  prototype: string;
  caution: string;
  visuals: Visual[];
  sources: Source[];
};

export type Season = {
  id: SeasonId;
  title: string;
  period: string;
  status: string;
  intro: string;
  editorial: string;
  decisions: string[];
  palette: { name: string; hex: string }[];
  stories: Story[];
};

export type ResearchPayload = { seasons: Season[]; researchSources: Source[] };
