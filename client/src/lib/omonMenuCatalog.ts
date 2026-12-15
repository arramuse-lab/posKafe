export interface OmonMenuCategorySeed {
  id: string;
  name: string;
  display_order: number;
  is_active: boolean;
}

export interface OmonRecipeLineSeed {
  ingredient_id: "1" | "2" | "3"; // 1=BHN-AYAM, 2=BHN-BERAS, 3=BHN-BUMBU
  qty_base_per_portion: number;
}

export interface OmonMenuItemSeed {
  id: string;
  sku: string;
  category_id: string;
  name: string;
  description: string;
  sale_price: number;
  image_url: string | null;
  demo_recipe: OmonRecipeLineSeed[];
}

export function resolvePublicAssetUrl(assetPath: string | null | undefined): string | null {
  if (!assetPath) return null;
  const trimmed = assetPath.trim();
  if (!trimmed) return null;
  if (/^(https?:|data:|blob:)/i.test(trimmed)) return trimmed;
  const base = (import.meta.env.BASE_URL || "/").replace(/\/+$/, "");
  const clean = trimmed.replace(/^\/+/, "");
  return `${base}/${clean}`;
}

export const OMON_POSTER_IMAGE_PATH = "menu-images/menu-asli.jpg";

export const OMON_MENU_IMAGE_PRESETS: Array<{ value: string; label: string }> = [
  { value: "", label: "Tanpa Foto" },
  { value: "menu-images/ayam-bakar-bbq.jpg", label: "Ayam Bakar BBQ / Penyet" },
  { value: "menu-images/sop-iga.jpg", label: "Sop Iga / Iga Bakar" },
  { value: "menu-images/nila-cobek.jpg", label: "Ikan Nila Goreng / Bakar / Cobek" },
  { value: "menu-images/nasi-goreng.jpg", label: "Nasi Goreng" },
  { value: "menu-images/paket-ayam.jpg", label: "Paket Ayam" },
  { value: "menu-images/paket-ikan-nila.jpg", label: "Paket Ikan Nila" },
  { value: "menu-images/paket-hemat.jpg", label: "Paket Hemat & Pelengkap" },
  { value: "menu-images/kentang-goreng.jpg", label: "Kentang Goreng / Cireng" },
  { value: "menu-images/pisang-goreng.jpg", label: "Pisang / Roti Bakar Coklat Keju" },
  { value: "menu-images/mix-platter.jpg", label: "Mix Platter / Cemilan" },
  { value: "menu-images/cappucino.jpg", label: "Kopi Hot / Es & Cappucino" },
  { value: "menu-images/es-teh-manis.jpg", label: "Non Kopi & Teh Manis" },
  { value: "menu-images/milkshake.jpg", label: "Milkshake & Es Krim" }
];

export const OMON_DEMO_CATEGORIES: OmonMenuCategorySeed[] = [
  { id: "101", name: "Ayam", display_order: 1, is_active: true },
  { id: "102", name: "Iga", display_order: 2, is_active: true },
  { id: "103", name: "Ikan Nila", display_order: 3, is_active: true },
  { id: "104", name: "Sate", display_order: 4, is_active: true },
  { id: "105", name: "Nasi Goreng", display_order: 5, is_active: true },
  { id: "106", name: "Paket Spesial", display_order: 6, is_active: true },
  { id: "107", name: "Paket Hemat & Pelengkap", display_order: 7, is_active: true },
  { id: "108", name: "Cemilan", display_order: 8, is_active: true },
  { id: "109", name: "Kopi Hot / Es", display_order: 9, is_active: true },
  { id: "110", name: "Non Kopi", display_order: 10, is_active: true },
  { id: "111", name: "Milkshake", display_order: 11, is_active: true },
  { id: "1", name: "Makanan Utama", display_order: 12, is_active: true }
];

export const OMON_DEMO_MENU_ITEMS: OmonMenuItemSeed[] = [
  // AYAM
  {
    id: "101",
    sku: "MNU-AYM-01",
    category_id: "101",
    name: "Ayam Bakar BBQ",
    description: "Ayam bakar bumbu barbekyu disajikan dengan lalapan dan sambal",
    sale_price: 20000,
    image_url: "menu-images/ayam-bakar-bbq.jpg",
    demo_recipe: [
      { ingredient_id: "1", qty_base_per_portion: 150 },
      { ingredient_id: "3", qty_base_per_portion: 1 }
    ]
  },
  {
    id: "102",
    sku: "MNU-AYM-02",
    category_id: "101",
    name: "Ayam Goreng Penyet Sambal Bawang",
    description: "Ayam goreng penyet dengan sambal bawang pedas dan lalapan",
    sale_price: 20000,
    image_url: "menu-images/ayam-bakar-bbq.jpg",
    demo_recipe: [
      { ingredient_id: "1", qty_base_per_portion: 150 },
      { ingredient_id: "3", qty_base_per_portion: 1 }
    ]
  },
  {
    id: "103",
    sku: "MNU-AYM-03",
    category_id: "101",
    name: "Cobek Ayam",
    description: "Ayam goreng dengan siraman sambal cobek khas Omon Omon",
    sale_price: 25000,
    image_url: "menu-images/ayam-bakar-bbq.jpg",
    demo_recipe: [
      { ingredient_id: "1", qty_base_per_portion: 150 },
      { ingredient_id: "3", qty_base_per_portion: 1 }
    ]
  },

  // IGA
  {
    id: "104",
    sku: "MNU-IGA-01",
    category_id: "102",
    name: "Iga Bakar",
    description: "Iga sapi bakar bumbu manis gurih dengan sambal dan lalapan",
    sale_price: 25000,
    image_url: "menu-images/sop-iga.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 2 }]
  },
  {
    id: "105",
    sku: "MNU-IGA-02",
    category_id: "102",
    name: "Sop Iga",
    description: "Semangkuk sop iga sapi hangat dengan kuah kaldu dan sayuran",
    sale_price: 25000,
    image_url: "menu-images/sop-iga.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 2 }]
  },

  // IKAN NILA
  {
    id: "106",
    sku: "MNU-NIL-01",
    category_id: "103",
    name: "Nila Goreng",
    description: "Ikan nila goreng garing dengan sambal dan lalapan",
    sale_price: 20000,
    image_url: "menu-images/nila-cobek.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1.5 }]
  },
  {
    id: "107",
    sku: "MNU-NIL-02",
    category_id: "103",
    name: "Nila Bakar BBQ",
    description: "Ikan nila bakar olesan bumbu barbekyu dengan lalapan dan sambal",
    sale_price: 25000,
    image_url: "menu-images/nila-cobek.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 2 }]
  },
  {
    id: "108",
    sku: "MNU-NIL-03",
    category_id: "103",
    name: "Cobek Nila",
    description: "Ikan nila dengan sambal cobek segar dan lalapan",
    sale_price: 25000,
    image_url: "menu-images/nila-cobek.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 2 }]
  },

  // SATE
  {
    id: "109",
    sku: "MNU-SAT-01",
    category_id: "104",
    name: "Sate Maranggi Daging Sapi Barbekyu",
    description: "Sate maranggi daging sapi empuk dibakar dengan bumbu barbekyu",
    sale_price: 35000,
    image_url: null,
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 2.5 }]
  },

  // NASI GORENG
  {
    id: "110",
    sku: "MNU-NSG-01",
    category_id: "105",
    name: "Nasi Goreng Original",
    description: "Nasi goreng bumbu original khas Omon Omon",
    sale_price: 15000,
    image_url: "menu-images/nasi-goreng.jpg",
    demo_recipe: [
      { ingredient_id: "2", qty_base_per_portion: 100 },
      { ingredient_id: "3", qty_base_per_portion: 1 }
    ]
  },
  {
    id: "111",
    sku: "MNU-NSG-02",
    category_id: "105",
    name: "Nasi Goreng Telor Dadar/Ceplok",
    description: "Nasi goreng dengan pilihan telur dadar atau telur ceplok",
    sale_price: 17000,
    image_url: "menu-images/nasi-goreng.jpg",
    demo_recipe: [
      { ingredient_id: "2", qty_base_per_portion: 100 },
      { ingredient_id: "3", qty_base_per_portion: 1 }
    ]
  },
  {
    id: "112",
    sku: "MNU-NSG-03",
    category_id: "105",
    name: "Nasi Goreng Sosis & Baso",
    description: "Nasi goreng dengan topping potongan sosis dan bakso",
    sale_price: 20000,
    image_url: "menu-images/nasi-goreng.jpg",
    demo_recipe: [
      { ingredient_id: "2", qty_base_per_portion: 100 },
      { ingredient_id: "3", qty_base_per_portion: 1.5 }
    ]
  },

  // PAKET SPESIAL
  {
    id: "113",
    sku: "MNU-PKT-01",
    category_id: "106",
    name: "Paket Ayam",
    description: "Nasi, Ayam Penyet/Bakar BBQ, Tahu/Tempe, Teh Tawar Panas/Dingin",
    sale_price: 25000,
    image_url: "menu-images/paket-ayam.jpg",
    demo_recipe: [
      { ingredient_id: "1", qty_base_per_portion: 150 },
      { ingredient_id: "2", qty_base_per_portion: 100 },
      { ingredient_id: "3", qty_base_per_portion: 1 }
    ]
  },
  {
    id: "114",
    sku: "MNU-PKT-02",
    category_id: "106",
    name: "Paket Ikan Nila",
    description: "Nasi, Ikan Nila Goreng BBQ, Tahu/Tempe, Teh Tawar Panas/Dingin",
    sale_price: 25000,
    image_url: "menu-images/paket-ikan-nila.jpg",
    demo_recipe: [
      { ingredient_id: "2", qty_base_per_portion: 100 },
      { ingredient_id: "3", qty_base_per_portion: 2 }
    ]
  },

  // PAKET HEMAT BERSAHABAT & PELENGKAP
  {
    id: "115",
    sku: "MNU-HMT-01",
    category_id: "107",
    name: "Paket A",
    description: "Ayam Goreng, Nasi, Sambel & lalapan, Air tawar",
    sale_price: 15000,
    image_url: "menu-images/paket-hemat.jpg",
    demo_recipe: [
      { ingredient_id: "1", qty_base_per_portion: 100 },
      { ingredient_id: "2", qty_base_per_portion: 100 },
      { ingredient_id: "3", qty_base_per_portion: 0.5 }
    ]
  },
  {
    id: "116",
    sku: "MNU-HMT-02",
    category_id: "107",
    name: "Paket B",
    description: "Telor Dadar Bandung, Nasi, Sambel & lalapan, Air tawar",
    sale_price: 15000,
    image_url: "menu-images/paket-hemat.jpg",
    demo_recipe: [
      { ingredient_id: "2", qty_base_per_portion: 100 },
      { ingredient_id: "3", qty_base_per_portion: 1 }
    ]
  },
  {
    id: "117",
    sku: "MNU-HMT-03",
    category_id: "107",
    name: "Nasi Putih",
    description: "Nasi putih pulen hangat 1 porsi",
    sale_price: 5000,
    image_url: "menu-images/paket-hemat.jpg",
    demo_recipe: [{ ingredient_id: "2", qty_base_per_portion: 100 }]
  },
  {
    id: "118",
    sku: "MNU-HMT-04",
    category_id: "107",
    name: "Cah Kangkung",
    description: "Tumis cah kangkung segar bumbu gurih",
    sale_price: 12000,
    image_url: "menu-images/paket-hemat.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1 }]
  },
  {
    id: "119",
    sku: "MNU-HMT-05",
    category_id: "107",
    name: "Tahu",
    description: "Tahu goreng pelengkap (1 pcs)",
    sale_price: 2000,
    image_url: "menu-images/paket-hemat.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.25 }]
  },
  {
    id: "120",
    sku: "MNU-HMT-06",
    category_id: "107",
    name: "Tempe",
    description: "Tempe goreng pelengkap (1 pcs)",
    sale_price: 2000,
    image_url: "menu-images/paket-hemat.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.25 }]
  },

  // CEMILAN
  {
    id: "121",
    sku: "MNU-CML-01",
    category_id: "108",
    name: "Kentang Goreng",
    description: "Kentang goreng renyah disajikan hangat dengan saus",
    sale_price: 12000,
    image_url: "menu-images/kentang-goreng.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1 }]
  },
  {
    id: "122",
    sku: "MNU-CML-02",
    category_id: "108",
    name: "Roti Bakar Coklat Keju Susu",
    description: "Roti bakar topping coklat, keju parut, dan susu kental manis",
    sale_price: 15000,
    image_url: "menu-images/pisang-goreng.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1 }]
  },
  {
    id: "123",
    sku: "MNU-CML-03",
    category_id: "108",
    name: "Pisang Goreng Coklat Keju Susu",
    description: "Pisang goreng krispi dengan coklat, keju, dan susu",
    sale_price: 12000,
    image_url: "menu-images/pisang-goreng.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1 }]
  },
  {
    id: "124",
    sku: "MNU-CML-04",
    category_id: "108",
    name: "Cireng Saos Rujak (isi 6)",
    description: "Cireng goreng renyah isi 6 pcs dengan saus rujak",
    sale_price: 12000,
    image_url: "menu-images/kentang-goreng.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1 }]
  },
  {
    id: "125",
    sku: "MNU-CML-05",
    category_id: "108",
    name: "Dimsum Kukus/Goreng (isi 4)",
    description: "Dimsum pilihan kukus atau goreng isi 4 pcs",
    sale_price: 12000,
    image_url: "menu-images/mix-platter.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1 }]
  },
  {
    id: "126",
    sku: "MNU-CML-06",
    category_id: "108",
    name: "Sosis Goreng (isi 6)",
    description: "Sosis goreng isi 6 pcs disajikan dengan saus",
    sale_price: 12000,
    image_url: "menu-images/mix-platter.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1 }]
  },
  {
    id: "127",
    sku: "MNU-CML-07",
    category_id: "108",
    name: "Sosis Bakar Barbekyu (1 pcs ukuran JUMBO)",
    description: "Sosis ukuran jumbo dibakar dengan saus barbekyu",
    sale_price: 12000,
    image_url: "menu-images/mix-platter.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1 }]
  },
  {
    id: "128",
    sku: "MNU-CML-08",
    category_id: "108",
    name: "Nugget Goreng (isi 5)",
    description: "Nugget goreng renyah isi 5 pcs",
    sale_price: 12000,
    image_url: "menu-images/mix-platter.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1 }]
  },
  {
    id: "129",
    sku: "MNU-CML-09",
    category_id: "108",
    name: "Fishroll Goreng (isi 5)",
    description: "Fishroll goreng gurih isi 5 pcs",
    sale_price: 12000,
    image_url: "menu-images/mix-platter.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1 }]
  },
  {
    id: "130",
    sku: "MNU-CML-10",
    category_id: "108",
    name: "Mix Platter",
    description: "Kentang, Sosis, Nugget, Dimsum",
    sale_price: 35000,
    image_url: "menu-images/mix-platter.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 2.5 }]
  },

  // KOPI HOT / ES
  {
    id: "131",
    sku: "MNU-KOP-01",
    category_id: "109",
    name: "Kopi Hitam Kapal Api",
    description: "Kopi hitam Kapal Api sajian panas atau es",
    sale_price: 7000,
    image_url: "menu-images/cappucino.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.5 }]
  },
  {
    id: "132",
    sku: "MNU-KOP-02",
    category_id: "109",
    name: "Kopi Susu",
    description: "Kopi susu manis lembut panas atau es",
    sale_price: 7000,
    image_url: "menu-images/cappucino.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.5 }]
  },
  {
    id: "133",
    sku: "MNU-KOP-03",
    category_id: "109",
    name: "Kopi Susu Gula Aren",
    description: "Kopi susu racikan gula aren panas atau es",
    sale_price: 7000,
    image_url: "menu-images/cappucino.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.5 }]
  },
  {
    id: "134",
    sku: "MNU-KOP-04",
    category_id: "109",
    name: "Kopi Luwak",
    description: "Kopi luwak panas atau es",
    sale_price: 7000,
    image_url: "menu-images/cappucino.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.5 }]
  },
  {
    id: "135",
    sku: "MNU-KOP-05",
    category_id: "109",
    name: "Cappucino",
    description: "Cappucino panas atau es",
    sale_price: 7000,
    image_url: "menu-images/cappucino.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.5 }]
  },
  {
    id: "136",
    sku: "MNU-KOP-06",
    category_id: "109",
    name: "Moccacino",
    description: "Moccacino coklat kopi panas atau es",
    sale_price: 7000,
    image_url: "menu-images/cappucino.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.5 }]
  },
  {
    id: "137",
    sku: "MNU-KOP-07",
    category_id: "109",
    name: "Susu Putih/Coklat",
    description: "Susu putih atau coklat panas/es",
    sale_price: 7000,
    image_url: "menu-images/cappucino.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.5 }]
  },

  // NON KOPI
  {
    id: "138",
    sku: "MNU-MIN-01",
    category_id: "110",
    name: "Air Mineral",
    description: "Air mineral botol dingin atau biasa",
    sale_price: 5000,
    image_url: "menu-images/es-teh-manis.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.25 }]
  },
  {
    id: "139",
    sku: "MNU-MIN-02",
    category_id: "110",
    name: "Teh Manis Hot/Ice",
    description: "Teh manis panas atau es",
    sale_price: 5000,
    image_url: "menu-images/es-teh-manis.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.25 }]
  },
  {
    id: "140",
    sku: "MNU-MIN-03",
    category_id: "110",
    name: "Susu Jahe Panas",
    description: "Minuman hangat susu jahe",
    sale_price: 10000,
    image_url: "menu-images/es-teh-manis.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.5 }]
  },
  {
    id: "141",
    sku: "MNU-MIN-04",
    category_id: "110",
    name: "Jeruk Hot/Ice",
    description: "Minuman jeruk peras panas atau es",
    sale_price: 12000,
    image_url: "menu-images/es-teh-manis.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.5 }]
  },
  {
    id: "142",
    sku: "MNU-MIN-05",
    category_id: "110",
    name: "Es Kuwut Bali Soda",
    description: "Es kuwut segar khas Bali dengan soda",
    sale_price: 12000,
    image_url: "menu-images/es-teh-manis.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.5 }]
  },
  {
    id: "143",
    sku: "MNU-MIN-06",
    category_id: "110",
    name: "Lemon Squish",
    description: "Minuman lemon squish segar dingin",
    sale_price: 15000,
    image_url: "menu-images/es-teh-manis.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.75 }]
  },

  // MILKSHAKE
  {
    id: "144",
    sku: "MNU-MSH-01",
    category_id: "111",
    name: "Vanilla Milkshake",
    description: "Milkshake rasa vanila creamy",
    sale_price: 12000,
    image_url: "menu-images/milkshake.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.75 }]
  },
  {
    id: "145",
    sku: "MNU-MSH-02",
    category_id: "111",
    name: "Strawberry Milkshake",
    description: "Milkshake rasa stroberi segar",
    sale_price: 12000,
    image_url: "menu-images/milkshake.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.75 }]
  },
  {
    id: "146",
    sku: "MNU-MSH-03",
    category_id: "111",
    name: "Matcha Green Latte Milkshake",
    description: "Milkshake rasa matcha green latte",
    sale_price: 12000,
    image_url: "menu-images/milkshake.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 0.75 }]
  },
  {
    id: "147",
    sku: "MNU-MSH-04",
    category_id: "111",
    name: "Milkshake + Ice Cream",
    description: "Pilihan rasa Vanila, Strawberry, atau Matcha dengan es krim",
    sale_price: 15000,
    image_url: "menu-images/milkshake.jpg",
    demo_recipe: [{ ingredient_id: "3", qty_base_per_portion: 1 }]
  }
];
