export interface OmonMenuCategorySeed {
  name: string;
  displayOrder: number;
}

export interface OmonRecipeLineSeed {
  ingredientSku: "BHN-AYAM" | "BHN-BERAS" | "BHN-BUMBU";
  qtyBasePerPortion: string;
}

export interface OmonMenuItemSeed {
  sku: string;
  categoryName: string;
  name: string;
  description: string;
  salePrice: number;
  imageUrl: string | null;
  demoRecipe: OmonRecipeLineSeed[];
}

export const OMON_MENU_CATEGORIES: OmonMenuCategorySeed[] = [
  { name: "Ayam", displayOrder: 1 },
  { name: "Iga", displayOrder: 2 },
  { name: "Ikan Nila", displayOrder: 3 },
  { name: "Sate", displayOrder: 4 },
  { name: "Nasi Goreng", displayOrder: 5 },
  { name: "Paket Spesial", displayOrder: 6 },
  { name: "Paket Hemat & Pelengkap", displayOrder: 7 },
  { name: "Cemilan", displayOrder: 8 },
  { name: "Kopi Hot / Es", displayOrder: 9 },
  { name: "Non Kopi", displayOrder: 10 },
  { name: "Milkshake", displayOrder: 11 },
  { name: "Makanan Utama", displayOrder: 12 }
];

export const OMON_REAL_MENU_ITEMS: OmonMenuItemSeed[] = [
  // AYAM
  {
    sku: "MNU-AYM-01",
    categoryName: "Ayam",
    name: "Ayam Bakar BBQ",
    description: "Ayam bakar bumbu barbekyu disajikan dengan lalapan dan sambal",
    salePrice: 20000,
    imageUrl: "menu-images/ayam-bakar-bbq.jpg",
    demoRecipe: [
      { ingredientSku: "BHN-AYAM", qtyBasePerPortion: "150" },
      { ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }
    ]
  },
  {
    sku: "MNU-AYM-02",
    categoryName: "Ayam",
    name: "Ayam Goreng Penyet Sambal Bawang",
    description: "Ayam goreng penyet dengan sambal bawang pedas dan lalapan",
    salePrice: 20000,
    imageUrl: "menu-images/ayam-bakar-bbq.jpg",
    demoRecipe: [
      { ingredientSku: "BHN-AYAM", qtyBasePerPortion: "150" },
      { ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }
    ]
  },
  {
    sku: "MNU-AYM-03",
    categoryName: "Ayam",
    name: "Cobek Ayam",
    description: "Ayam goreng dengan siraman sambal cobek khas Omon Omon",
    salePrice: 25000,
    imageUrl: "menu-images/ayam-bakar-bbq.jpg",
    demoRecipe: [
      { ingredientSku: "BHN-AYAM", qtyBasePerPortion: "150" },
      { ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }
    ]
  },

  // IGA
  {
    sku: "MNU-IGA-01",
    categoryName: "Iga",
    name: "Iga Bakar",
    description: "Iga sapi bakar bumbu manis gurih dengan sambal dan lalapan",
    salePrice: 25000,
    imageUrl: "menu-images/sop-iga.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "2" }]
  },
  {
    sku: "MNU-IGA-02",
    categoryName: "Iga",
    name: "Sop Iga",
    description: "Semangkuk sop iga sapi hangat dengan kuah kaldu dan sayuran",
    salePrice: 25000,
    imageUrl: "menu-images/sop-iga.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "2" }]
  },

  // IKAN NILA
  {
    sku: "MNU-NIL-01",
    categoryName: "Ikan Nila",
    name: "Nila Goreng",
    description: "Ikan nila goreng garing dengan sambal dan lalapan",
    salePrice: 20000,
    imageUrl: "menu-images/nila-cobek.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1.5" }]
  },
  {
    sku: "MNU-NIL-02",
    categoryName: "Ikan Nila",
    name: "Nila Bakar BBQ",
    description: "Ikan nila bakar olesan bumbu barbekyu dengan lalapan dan sambal",
    salePrice: 25000,
    imageUrl: "menu-images/nila-cobek.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "2" }]
  },
  {
    sku: "MNU-NIL-03",
    categoryName: "Ikan Nila",
    name: "Cobek Nila",
    description: "Ikan nila dengan sambal cobek segar dan lalapan",
    salePrice: 25000,
    imageUrl: "menu-images/nila-cobek.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "2" }]
  },

  // SATE
  {
    sku: "MNU-SAT-01",
    categoryName: "Sate",
    name: "Sate Maranggi Daging Sapi Barbekyu",
    description: "Sate maranggi daging sapi empuk dibakar dengan bumbu barbekyu",
    salePrice: 35000,
    imageUrl: null,
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "2.5" }]
  },

  // NASI GORENG
  {
    sku: "MNU-NSG-01",
    categoryName: "Nasi Goreng",
    name: "Nasi Goreng Original",
    description: "Nasi goreng bumbu original khas Omon Omon",
    salePrice: 15000,
    imageUrl: "menu-images/nasi-goreng.jpg",
    demoRecipe: [
      { ingredientSku: "BHN-BERAS", qtyBasePerPortion: "100" },
      { ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }
    ]
  },
  {
    sku: "MNU-NSG-02",
    categoryName: "Nasi Goreng",
    name: "Nasi Goreng Telor Dadar/Ceplok",
    description: "Nasi goreng dengan pilihan telur dadar atau telur ceplok",
    salePrice: 17000,
    imageUrl: "menu-images/nasi-goreng.jpg",
    demoRecipe: [
      { ingredientSku: "BHN-BERAS", qtyBasePerPortion: "100" },
      { ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }
    ]
  },
  {
    sku: "MNU-NSG-03",
    categoryName: "Nasi Goreng",
    name: "Nasi Goreng Sosis & Baso",
    description: "Nasi goreng dengan topping potongan sosis dan bakso",
    salePrice: 20000,
    imageUrl: "menu-images/nasi-goreng.jpg",
    demoRecipe: [
      { ingredientSku: "BHN-BERAS", qtyBasePerPortion: "100" },
      { ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1.5" }
    ]
  },

  // PAKET SPESIAL
  {
    sku: "MNU-PKT-01",
    categoryName: "Paket Spesial",
    name: "Paket Ayam",
    description: "Nasi, Ayam Penyet/Bakar BBQ, Tahu/Tempe, Teh Tawar Panas/Dingin",
    salePrice: 25000,
    imageUrl: "menu-images/paket-ayam.jpg",
    demoRecipe: [
      { ingredientSku: "BHN-AYAM", qtyBasePerPortion: "150" },
      { ingredientSku: "BHN-BERAS", qtyBasePerPortion: "100" },
      { ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }
    ]
  },
  {
    sku: "MNU-PKT-02",
    categoryName: "Paket Spesial",
    name: "Paket Ikan Nila",
    description: "Nasi, Ikan Nila Goreng BBQ, Tahu/Tempe, Teh Tawar Panas/Dingin",
    salePrice: 25000,
    imageUrl: "menu-images/paket-ikan-nila.jpg",
    demoRecipe: [
      { ingredientSku: "BHN-BERAS", qtyBasePerPortion: "100" },
      { ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "2" }
    ]
  },

  // PAKET HEMAT BERSAHABAT & PELENGKAP
  {
    sku: "MNU-HMT-01",
    categoryName: "Paket Hemat & Pelengkap",
    name: "Paket A",
    description: "Ayam Goreng, Nasi, Sambel & lalapan, Air tawar",
    salePrice: 15000,
    imageUrl: "menu-images/paket-hemat.jpg",
    demoRecipe: [
      { ingredientSku: "BHN-AYAM", qtyBasePerPortion: "100" },
      { ingredientSku: "BHN-BERAS", qtyBasePerPortion: "100" },
      { ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.5" }
    ]
  },
  {
    sku: "MNU-HMT-02",
    categoryName: "Paket Hemat & Pelengkap",
    name: "Paket B",
    description: "Telor Dadar Bandung, Nasi, Sambel & lalapan, Air tawar",
    salePrice: 15000,
    imageUrl: "menu-images/paket-hemat.jpg",
    demoRecipe: [
      { ingredientSku: "BHN-BERAS", qtyBasePerPortion: "100" },
      { ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }
    ]
  },
  {
    sku: "MNU-HMT-03",
    categoryName: "Paket Hemat & Pelengkap",
    name: "Nasi Putih",
    description: "Nasi putih pulen hangat 1 porsi",
    salePrice: 5000,
    imageUrl: "menu-images/paket-hemat.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BERAS", qtyBasePerPortion: "100" }]
  },
  {
    sku: "MNU-HMT-04",
    categoryName: "Paket Hemat & Pelengkap",
    name: "Cah Kangkung",
    description: "Tumis cah kangkung segar bumbu gurih",
    salePrice: 12000,
    imageUrl: "menu-images/paket-hemat.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }]
  },
  {
    sku: "MNU-HMT-05",
    categoryName: "Paket Hemat & Pelengkap",
    name: "Tahu",
    description: "Tahu goreng pelengkap (1 pcs)",
    salePrice: 2000,
    imageUrl: "menu-images/paket-hemat.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.25" }]
  },
  {
    sku: "MNU-HMT-06",
    categoryName: "Paket Hemat & Pelengkap",
    name: "Tempe",
    description: "Tempe goreng pelengkap (1 pcs)",
    salePrice: 2000,
    imageUrl: "menu-images/paket-hemat.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.25" }]
  },

  // CEMILAN
  {
    sku: "MNU-CML-01",
    categoryName: "Cemilan",
    name: "Kentang Goreng",
    description: "Kentang goreng renyah disajikan hangat dengan saus",
    salePrice: 12000,
    imageUrl: "menu-images/kentang-goreng.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }]
  },
  {
    sku: "MNU-CML-02",
    categoryName: "Cemilan",
    name: "Roti Bakar Coklat Keju Susu",
    description: "Roti bakar topping coklat, keju parut, dan susu kental manis",
    salePrice: 15000,
    imageUrl: "menu-images/pisang-goreng.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }]
  },
  {
    sku: "MNU-CML-03",
    categoryName: "Cemilan",
    name: "Pisang Goreng Coklat Keju Susu",
    description: "Pisang goreng krispi dengan coklat, keju, dan susu",
    salePrice: 12000,
    imageUrl: "menu-images/pisang-goreng.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }]
  },
  {
    sku: "MNU-CML-04",
    categoryName: "Cemilan",
    name: "Cireng Saos Rujak (isi 6)",
    description: "Cireng goreng renyah isi 6 pcs dengan saus rujak",
    salePrice: 12000,
    imageUrl: "menu-images/kentang-goreng.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }]
  },
  {
    sku: "MNU-CML-05",
    categoryName: "Cemilan",
    name: "Dimsum Kukus/Goreng (isi 4)",
    description: "Dimsum pilihan kukus atau goreng isi 4 pcs",
    salePrice: 12000,
    imageUrl: "menu-images/mix-platter.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }]
  },
  {
    sku: "MNU-CML-06",
    categoryName: "Cemilan",
    name: "Sosis Goreng (isi 6)",
    description: "Sosis goreng isi 6 pcs disajikan dengan saus",
    salePrice: 12000,
    imageUrl: "menu-images/mix-platter.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }]
  },
  {
    sku: "MNU-CML-07",
    categoryName: "Cemilan",
    name: "Sosis Bakar Barbekyu (1 pcs ukuran JUMBO)",
    description: "Sosis ukuran jumbo dibakar dengan saus barbekyu",
    salePrice: 12000,
    imageUrl: "menu-images/mix-platter.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }]
  },
  {
    sku: "MNU-CML-08",
    categoryName: "Cemilan",
    name: "Nugget Goreng (isi 5)",
    description: "Nugget goreng renyah isi 5 pcs",
    salePrice: 12000,
    imageUrl: "menu-images/mix-platter.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }]
  },
  {
    sku: "MNU-CML-09",
    categoryName: "Cemilan",
    name: "Fishroll Goreng (isi 5)",
    description: "Fishroll goreng gurih isi 5 pcs",
    salePrice: 12000,
    imageUrl: "menu-images/mix-platter.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }]
  },
  {
    sku: "MNU-CML-10",
    categoryName: "Cemilan",
    name: "Mix Platter",
    description: "Kentang, Sosis, Nugget, Dimsum",
    salePrice: 35000,
    imageUrl: "menu-images/mix-platter.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "2.5" }]
  },

  // KOPI HOT / ES
  {
    sku: "MNU-KOP-01",
    categoryName: "Kopi Hot / Es",
    name: "Kopi Hitam Kapal Api",
    description: "Kopi hitam Kapal Api sajian panas atau es",
    salePrice: 7000,
    imageUrl: "menu-images/cappucino.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.5" }]
  },
  {
    sku: "MNU-KOP-02",
    categoryName: "Kopi Hot / Es",
    name: "Kopi Susu",
    description: "Kopi susu manis lembut panas atau es",
    salePrice: 7000,
    imageUrl: "menu-images/cappucino.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.5" }]
  },
  {
    sku: "MNU-KOP-03",
    categoryName: "Kopi Hot / Es",
    name: "Kopi Susu Gula Aren",
    description: "Kopi susu racikan gula aren panas atau es",
    salePrice: 7000,
    imageUrl: "menu-images/cappucino.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.5" }]
  },
  {
    sku: "MNU-KOP-04",
    categoryName: "Kopi Hot / Es",
    name: "Kopi Luwak",
    description: "Kopi luwak panas atau es",
    salePrice: 7000,
    imageUrl: "menu-images/cappucino.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.5" }]
  },
  {
    sku: "MNU-KOP-05",
    categoryName: "Kopi Hot / Es",
    name: "Cappucino",
    description: "Cappucino panas atau es",
    salePrice: 7000,
    imageUrl: "menu-images/cappucino.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.5" }]
  },
  {
    sku: "MNU-KOP-06",
    categoryName: "Kopi Hot / Es",
    name: "Moccacino",
    description: "Moccacino coklat kopi panas atau es",
    salePrice: 7000,
    imageUrl: "menu-images/cappucino.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.5" }]
  },
  {
    sku: "MNU-KOP-07",
    categoryName: "Kopi Hot / Es",
    name: "Susu Putih/Coklat",
    description: "Susu putih atau coklat panas/es",
    salePrice: 7000,
    imageUrl: "menu-images/cappucino.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.5" }]
  },

  // NON KOPI
  {
    sku: "MNU-MIN-01",
    categoryName: "Non Kopi",
    name: "Air Mineral",
    description: "Air mineral botol dingin atau biasa",
    salePrice: 5000,
    imageUrl: "menu-images/es-teh-manis.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.25" }]
  },
  {
    sku: "MNU-MIN-02",
    categoryName: "Non Kopi",
    name: "Teh Manis Hot/Ice",
    description: "Teh manis panas atau es",
    salePrice: 5000,
    imageUrl: "menu-images/es-teh-manis.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.25" }]
  },
  {
    sku: "MNU-MIN-03",
    categoryName: "Non Kopi",
    name: "Susu Jahe Panas",
    description: "Minuman hangat susu jahe",
    salePrice: 10000,
    imageUrl: "menu-images/es-teh-manis.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.5" }]
  },
  {
    sku: "MNU-MIN-04",
    categoryName: "Non Kopi",
    name: "Jeruk Hot/Ice",
    description: "Minuman jeruk peras panas atau es",
    salePrice: 12000,
    imageUrl: "menu-images/es-teh-manis.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.5" }]
  },
  {
    sku: "MNU-MIN-05",
    categoryName: "Non Kopi",
    name: "Es Kuwut Bali Soda",
    description: "Es kuwut segar khas Bali dengan soda",
    salePrice: 12000,
    imageUrl: "menu-images/es-teh-manis.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.5" }]
  },
  {
    sku: "MNU-MIN-06",
    categoryName: "Non Kopi",
    name: "Lemon Squish",
    description: "Minuman lemon squish segar dingin",
    salePrice: 15000,
    imageUrl: "menu-images/es-teh-manis.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.75" }]
  },

  // MILKSHAKE
  {
    sku: "MNU-MSH-01",
    categoryName: "Milkshake",
    name: "Vanilla Milkshake",
    description: "Milkshake rasa vanila creamy",
    salePrice: 12000,
    imageUrl: "menu-images/milkshake.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.75" }]
  },
  {
    sku: "MNU-MSH-02",
    categoryName: "Milkshake",
    name: "Strawberry Milkshake",
    description: "Milkshake rasa stroberi segar",
    salePrice: 12000,
    imageUrl: "menu-images/milkshake.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.75" }]
  },
  {
    sku: "MNU-MSH-03",
    categoryName: "Milkshake",
    name: "Matcha Green Latte Milkshake",
    description: "Milkshake rasa matcha green latte",
    salePrice: 12000,
    imageUrl: "menu-images/milkshake.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "0.75" }]
  },
  {
    sku: "MNU-MSH-04",
    categoryName: "Milkshake",
    name: "Milkshake + Ice Cream",
    description: "Pilihan rasa Vanila, Strawberry, atau Matcha dengan es krim",
    salePrice: 15000,
    imageUrl: "menu-images/milkshake.jpg",
    demoRecipe: [{ ingredientSku: "BHN-BUMBU", qtyBasePerPortion: "1" }]
  }
];
