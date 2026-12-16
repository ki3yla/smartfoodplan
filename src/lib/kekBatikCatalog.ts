export interface KekBatikSizeTier {
  id: string;
  label: string;
  sizeNote: string;
  minPrice: number;
  maxPrice: number;
  suggestedPrice: number;
  scaleFactor: number;
  overheadPerUnit: number;
}

export interface KekBatikVariantSpec {
  id: string;
  name: string;
  aliases: string[];
  category: string;
  yieldUnit: string;
  description: string;
  layersSummary: Array<{ layer: string; ingredientsText: string }>;
  optionalNotes: string;
  tiers: KekBatikSizeTier[];
  baseItems: Array<{ ingredientName: string; qtyPerUnit: number }>;
}

export const KEK_BATIK_CATALOG: KekBatikVariantSpec[] = [
  {
    id: 'kek-batik-klasik',
    name: 'Kek Batik Biasa / Klasik',
    aliases: ['Kek Batik Classic', 'Kek Batik Biasa', 'Kek Batik Klasik'],
    category: 'Signature Cake',
    yieldUnit: 'bekas',
    description:
      'Versi asal yang ringkas dan padat dengan rasa biskut Marie serta Milo atau coklat.',
    layersSummary: [
      {
        layer: 'Adunan Utama',
        ingredientsText: 'Biskut Marie, mentega (butter), susu pekat manis, dan serbuk Milo',
      },
    ],
    optionalNotes:
      'Pilihan tambahan: serbuk koko, sedikit air panas, atau telur bergantung pada resipi.',
    tiers: [
      {
        id: 'klasik-mini',
        label: 'Bekas Kecil / Loyang Mini (5"x5")',
        sizeNote: 'Bekas makan kecil atau loyang ~5"x5"',
        minPrice: 8,
        maxPrice: 24,
        suggestedPrice: 15,
        scaleFactor: 1,
        overheadPerUnit: 0.75,
      },
      {
        id: 'klasik-besar',
        label: 'Loyang Besar (8"–10")',
        sizeNote: 'Loyang keluarga 8"–10"',
        minPrice: 30,
        maxPrice: 45,
        suggestedPrice: 38,
        scaleFactor: 2.8,
        overheadPerUnit: 1.6,
      },
    ],
    baseItems: [
      { ingredientName: 'Biskut Marie', qtyPerUnit: 95 },
      { ingredientName: 'Butter (Salted)', qtyPerUnit: 45 },
      { ingredientName: 'Susu Pekat Manis', qtyPerUnit: 65 },
      { ingredientName: 'Milo Chocolate Malt', qtyPerUnit: 40 },
      { ingredientName: 'Serbuk Koko', qtyPerUnit: 12 },
      { ingredientName: 'Bekas Plastik 500ml + Sudu', qtyPerUnit: 1 },
    ],
  },
  {
    id: 'kek-batik-ganache',
    name: 'Kek Batik Ganache',
    aliases: ['Kek Batik Ganache'],
    category: 'Signature Cake',
    yieldUnit: 'bekas',
    description:
      'Kek batik klasik yang ditambah lapisan chocolate ganache di bahagian atas supaya lebih berkilat dan "banjir" coklat.',
    layersSummary: [
      {
        layer: 'Lapisan Kek',
        ingredientsText:
          'Biskut Marie, mentega, susu pekat manis, serbuk Milo, serbuk koko, esen vanila',
      },
      {
        layer: 'Lapisan Ganache',
        ingredientsText:
          'Coklat masakan (dark / milk chocolate), whipping cream atau susu cair, dan sedikit mentega',
      },
    ],
    optionalNotes: 'Pilihan lapisan kek: telur atau air panas; ganache boleh guna susu cair.',
    tiers: [
      {
        id: 'ganache-mini',
        label: 'Bekas Kecil / Kotak',
        sizeNote: 'Bekas kecil / kotak makan standard',
        minPrice: 10,
        maxPrice: 20,
        suggestedPrice: 16,
        scaleFactor: 1,
        overheadPerUnit: 0.85,
      },
      {
        id: 'ganache-medium',
        label: 'Saiz 4"–6"',
        sizeNote: 'Loyang / kotak kek saiz 4"–6"',
        minPrice: 15,
        maxPrice: 32,
        suggestedPrice: 24,
        scaleFactor: 1.6,
        overheadPerUnit: 1.25,
      },
      {
        id: 'ganache-large',
        label: 'Saiz 8"',
        sizeNote: 'Loyang penuh saiz 8"',
        minPrice: 45,
        maxPrice: 64,
        suggestedPrice: 54,
        scaleFactor: 3.4,
        overheadPerUnit: 1.9,
      },
    ],
    baseItems: [
      { ingredientName: 'Biskut Marie', qtyPerUnit: 90 },
      { ingredientName: 'Butter (Salted)', qtyPerUnit: 50 },
      { ingredientName: 'Susu Pekat Manis', qtyPerUnit: 60 },
      { ingredientName: 'Milo Chocolate Malt', qtyPerUnit: 35 },
      { ingredientName: 'Serbuk Koko', qtyPerUnit: 14 },
      { ingredientName: 'Esen Vanila', qtyPerUnit: 2 },
      { ingredientName: 'Coklat Masakan (Dark Compound)', qtyPerUnit: 50 },
      { ingredientName: 'Whipping Cream', qtyPerUnit: 45 },
      { ingredientName: 'Bekas Plastik 500ml + Sudu', qtyPerUnit: 1 },
    ],
  },
  {
    id: 'kek-batik-horlicks',
    name: 'Kek Batik Horlicks',
    aliases: ['Kek Batik Horlicks'],
    category: 'Signature Cake',
    yieldUnit: 'bekas',
    description:
      'Variasi dengan aroma berlemak manis Horlicks, adakalanya ditambah pewarna hijau atau topping ganache.',
    layersSummary: [
      {
        layer: 'Adunan Horlicks',
        ingredientsText:
          'Biskut Marie, mentega, susu pekat manis, serbuk Horlicks, esen vanila, dan telur',
      },
    ],
    optionalNotes: 'Pilihan tambahan: tepung gandum, pewarna hijau, atau topping ganache.',
    tiers: [
      {
        id: 'horlicks-mini',
        label: 'Bekas Kecil / Saiz 4"',
        sizeNote: 'Bekas kecil atau loyang mini saiz 4"',
        minPrice: 10,
        maxPrice: 17,
        suggestedPrice: 14,
        scaleFactor: 1,
        overheadPerUnit: 0.75,
      },
      {
        id: 'horlicks-large',
        label: 'Saiz 6"–8"',
        sizeNote: 'Loyang saiz 6"–8" (RM30–RM50+ ikut topping)',
        minPrice: 30,
        maxPrice: 55,
        suggestedPrice: 40,
        scaleFactor: 2.7,
        overheadPerUnit: 1.65,
      },
    ],
    baseItems: [
      { ingredientName: 'Biskut Marie', qtyPerUnit: 90 },
      { ingredientName: 'Butter (Salted)', qtyPerUnit: 45 },
      { ingredientName: 'Susu Pekat Manis', qtyPerUnit: 60 },
      { ingredientName: 'Serbuk Horlicks', qtyPerUnit: 45 },
      { ingredientName: 'Esen Vanila', qtyPerUnit: 2 },
      { ingredientName: 'Telur Gred A', qtyPerUnit: 1 },
      { ingredientName: 'Tepung Gandum', qtyPerUnit: 10 },
      { ingredientName: 'Bekas Plastik 500ml + Sudu', qtyPerUnit: 1 },
    ],
  },
  {
    id: 'kek-batik-indulgence',
    name: 'Kek Batik Indulgence',
    aliases: ['Kek Batik Indulgence'],
    category: 'Premium Cake',
    yieldUnit: 'bekas',
    description:
      'Versi berlapis yang lebih mewah — menggabungkan lapisan kek batik, lapisan cream cheese atau mousse, dan chocolate ganache.',
    layersSummary: [
      {
        layer: 'Lapisan Kek',
        ingredientsText: 'Biskut Marie, mentega, susu pekat manis, serbuk Milo, dan serbuk koko',
      },
      {
        layer: 'Lapisan Cheese',
        ingredientsText: 'Cream cheese, gula atau susu pekat, esen vanila, dan whipping cream',
      },
      {
        layer: 'Lapisan Ganache',
        ingredientsText: 'Coklat masakan gelap / susu, whipping cream, dan mentega',
      },
    ],
    optionalNotes:
      '3 lapisan penuh (Kek Batik + Cream Cheese Mousse + Dark Chocolate Ganache).',
    tiers: [
      {
        id: 'indulgence-mini',
        label: 'Bekas / Potongan Mini',
        sizeNote: 'Bekas kecil / potongan mini',
        minPrice: 8,
        maxPrice: 14,
        suggestedPrice: 12,
        scaleFactor: 1,
        overheadPerUnit: 0.75,
      },
      {
        id: 'indulgence-medium',
        label: 'Saiz 5"–6"',
        sizeNote: 'Kotak / loyang premium saiz ~5"–6"',
        minPrice: 40,
        maxPrice: 50,
        suggestedPrice: 45,
        scaleFactor: 3.5,
        overheadPerUnit: 1.65,
      },
      {
        id: 'indulgence-large',
        label: 'Loyang Besar 8"',
        sizeNote: 'Loyang besar premium saiz 8"',
        minPrice: 60,
        maxPrice: 110,
        suggestedPrice: 85,
        scaleFactor: 6.0,
        overheadPerUnit: 2.5,
      },
    ],
    baseItems: [
      { ingredientName: 'Biskut Marie', qtyPerUnit: 55 },
      { ingredientName: 'Butter (Salted)', qtyPerUnit: 24 },
      { ingredientName: 'Susu Pekat Manis', qtyPerUnit: 35 },
      { ingredientName: 'Milo Chocolate Malt', qtyPerUnit: 20 },
      { ingredientName: 'Serbuk Koko', qtyPerUnit: 8 },
      { ingredientName: 'Cream Cheese', qtyPerUnit: 35 },
      { ingredientName: 'Gula Kastor', qtyPerUnit: 10 },
      { ingredientName: 'Esen Vanila', qtyPerUnit: 2 },
      { ingredientName: 'Whipping Cream', qtyPerUnit: 35 },
      { ingredientName: 'Coklat Masakan (Dark Compound)', qtyPerUnit: 30 },
      { ingredientName: 'Bekas Plastik 500ml + Sudu', qtyPerUnit: 1 },
    ],
  },
];

export function matchKekBatikVariant(recipeName: string): KekBatikVariantSpec | undefined {
  const norm = recipeName.trim().toLowerCase();
  return KEK_BATIK_CATALOG.find(
    (v) =>
      v.name.toLowerCase() === norm || v.aliases.some((alias) => alias.toLowerCase() === norm)
  );
}
