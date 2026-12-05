import { DbManager } from './db';
import { hashPassword } from './auth';

interface SeedCategory {
  slug: string;
  name: string;
  sortOrder: number;
}

interface SeedMenuItem {
  categorySlug: string;
  slug: string;
  name: string;
  description: string;
  imageUrl: string;
  hasPortions: boolean;
  singlePricePaise: number | null;
  halfPricePaise: number | null;
  fullPricePaise: number | null;
  sortOrder: number;
}

export const AUTHORITATIVE_CATEGORIES: SeedCategory[] = [
  { slug: 'crispy-chicken', name: 'Crispy Chicken', sortOrder: 1 },
  { slug: 'rolls', name: 'Rolls', sortOrder: 2 },
  { slug: 'fries', name: 'Fries', sortOrder: 3 },
  { slug: 'tikka', name: 'Tikka', sortOrder: 4 },
  { slug: 'pav', name: 'Pav', sortOrder: 5 },
  { slug: 'pasta', name: 'Pasta', sortOrder: 6 },
];

export const AUTHORITATIVE_CATEGORY_SLUGS = AUTHORITATIVE_CATEGORIES.map((c) => c.slug);

export const AUTHORITATIVE_MENU_ITEMS: SeedMenuItem[] = [
  {
    categorySlug: 'crispy-chicken',
    slug: 'chicken-popcorn',
    name: 'Chicken Popcorn',
    description: 'Crunchy golden bite-sized chicken tossed in our house spice dust.',
    imageUrl: '/src/assets/images/chicken_popcorn_1796023630013.jpg',
    hasPortions: true,
    singlePricePaise: null,
    halfPricePaise: 8900,
    fullPricePaise: 16900,
    sortOrder: 1,
  },
  {
    categorySlug: 'crispy-chicken',
    slug: 'chicken-strips',
    name: 'Chicken Strips',
    description: 'Juicy hand-breaded tenders fried crisp with fiery house dip.',
    imageUrl: '/src/assets/images/chicken_strips_1796023630722.jpg',
    hasPortions: true,
    singlePricePaise: null,
    halfPricePaise: 9900,
    fullPricePaise: 17900,
    sortOrder: 2,
  },
  {
    categorySlug: 'crispy-chicken',
    slug: 'cheesy-chicken-popcorn',
    name: 'Cheesy Chicken Popcorn',
    description: 'Crispy chicken popcorn drenched in warm melted cheddar sauce.',
    imageUrl: '/src/assets/images/cheesy_chicken_popcorn_1796023631317.jpg',
    hasPortions: true,
    singlePricePaise: null,
    halfPricePaise: 11900,
    fullPricePaise: 19900,
    sortOrder: 3,
  },
  {
    categorySlug: 'rolls',
    slug: 'chicken-tikka-roll',
    name: 'Chicken Tikka Roll',
    description: 'Charred tandoori chicken tikka, crisp onions, and mint sauce in flaky paratha.',
    imageUrl: '/src/assets/images/menu_chicken_tikka_roll.jpg',
    hasPortions: false,
    singlePricePaise: 16900,
    halfPricePaise: null,
    fullPricePaise: null,
    sortOrder: 1,
  },
  {
    categorySlug: 'rolls',
    slug: 'chicken-tikka-cheese-roll',
    name: 'Chicken Tikka Cheese Roll',
    description: 'Smoky chicken tikka wrap loaded with gooey melted cheese and house chutney.',
    imageUrl: '/src/assets/images/menu_chicken_tikka_cheese_roll.jpg',
    hasPortions: false,
    singlePricePaise: 18900,
    halfPricePaise: null,
    fullPricePaise: null,
    sortOrder: 2,
  },
  {
    categorySlug: 'rolls',
    slug: 'paneer-tikka-roll',
    name: 'Paneer Tikka Roll',
    description: 'Smoky tandoori paneer cubes, crisp red onions, and mint chutney in flaky paratha.',
    imageUrl: '/src/assets/images/paneer_tikka_roll_1796135867272.jpg',
    hasPortions: false,
    singlePricePaise: 16900,
    halfPricePaise: null,
    fullPricePaise: null,
    sortOrder: 3,
  },
  {
    categorySlug: 'rolls',
    slug: 'paneer-malai-tikka-roll',
    name: 'Paneer Malai Tikka Roll',
    description: 'Creamy charred malai paneer tikka wrapped in toasted paratha with subtle spices.',
    imageUrl: '/src/assets/images/paneer_malai_tikka_roll_1796135868189.jpg',
    hasPortions: false,
    singlePricePaise: 17900,
    halfPricePaise: null,
    fullPricePaise: null,
    sortOrder: 4,
  },
  {
    categorySlug: 'rolls',
    slug: 'chicken-keema-roll',
    name: 'Chicken Keema Roll',
    description:
      'Juicy spiced minced chicken keema, crisp red onions, and mint chutney wrapped in a charred flaky paratha.',
    imageUrl: '/src/assets/images/chicken_keema_roll_1796483364914.jpg',
    hasPortions: false,
    singlePricePaise: 17900,
    halfPricePaise: null,
    fullPricePaise: null,
    sortOrder: 5,
  },
  {
    categorySlug: 'fries',
    slug: 'salted-fries',
    name: 'Salted Fries',
    description: 'Double-fried golden shoestring fries finished with flaky sea salt.',
    imageUrl: '/src/assets/images/menu_salted_fries.jpg',
    hasPortions: false,
    singlePricePaise: 13900,
    halfPricePaise: null,
    fullPricePaise: null,
    sortOrder: 1,
  },
  {
    categorySlug: 'fries',
    slug: 'peri-peri-fries',
    name: 'Peri Peri Fries',
    description: 'Hot crisp fries shaken in bold crimson peri peri spice blend.',
    imageUrl: '/src/assets/images/peri_peri_fries_1796023633354.jpg',
    hasPortions: false,
    singlePricePaise: 14900,
    halfPricePaise: null,
    fullPricePaise: null,
    sortOrder: 2,
  },
  {
    categorySlug: 'fries',
    slug: 'loaded-peri-peri-fries',
    name: 'Loaded Peri Peri Fries',
    description: 'Peri peri fries topped with rich warm cheese drizzle and smoky spice.',
    imageUrl: '/src/assets/images/regenerated_image_1796040735040.png',
    hasPortions: false,
    singlePricePaise: 17900,
    halfPricePaise: null,
    fullPricePaise: null,
    sortOrder: 3,
  },
  {
    categorySlug: 'tikka',
    slug: 'chicken-tikka',
    name: 'Chicken Tikka',
    description: 'Flame-charred spiced chicken chunks served hot with pickled onions.',
    imageUrl: '/src/assets/images/menu_chicken_tikka.jpg',
    hasPortions: true,
    singlePricePaise: null,
    halfPricePaise: 10900,
    fullPricePaise: 19900,
    sortOrder: 1,
  },
  {
    categorySlug: 'tikka',
    slug: 'paneer-malai-tikka-half',
    name: 'Paneer Malai Tikka (Half)',
    description: 'Velvety grilled malai cottage cheese cubes finished with cream, char, and lemon.',
    imageUrl: '/src/assets/images/paneer_malai_tikka_1796135868860.jpg',
    hasPortions: false,
    singlePricePaise: 11900,
    halfPricePaise: null,
    fullPricePaise: null,
    sortOrder: 2,
  },
  {
    categorySlug: 'pav',
    slug: 'chicken-keema-pav',
    name: 'Chicken Keema Pav',
    description:
      'Slow-cooked spiced minced chicken keema finished with coriander and lime, served with two butter-toasted pavs.',
    imageUrl: '/src/assets/images/chicken_keema_pav_1796483366260.jpg',
    hasPortions: false,
    singlePricePaise: 16900,
    halfPricePaise: null,
    fullPricePaise: null,
    sortOrder: 1,
  },
  {
    categorySlug: 'pasta',
    slug: 'veg-firecracker-pasta',
    name: 'Veg Firecracker Pasta',
    description:
      'Peanut butter chilli oil spaghetti tossed with roasted garlic, crunchy crushed peanuts, bell peppers, and fiery chilli flakes.',
    imageUrl: '/src/assets/images/veg_firecracker_spaghetti_1796485806627.jpg',
    hasPortions: false,
    singlePricePaise: 14900,
    halfPricePaise: null,
    fullPricePaise: null,
    sortOrder: 1,
  },
];

export const AUTHORITATIVE_ITEM_SLUGS = AUTHORITATIVE_MENU_ITEMS.map((m) => m.slug);

export async function seedDatabase(db: DbManager): Promise<void> {
  await db.transaction(async (tx) => {
    // Seed default settings without overwriting operator changes
    const defaultSettings: Array<[string, string]> = [
      ['accepting_orders', 'true'],
      ['hours_label', '10:30 PM–2:00 AM'],
      ['next_order_number', '101'],
    ];

    for (const [key, value] of defaultSettings) {
      const existing = await tx.queryOne<{ key: string }>(
        `SELECT key FROM settings WHERE key = $1`,
        [key]
      );
      if (!existing) {
        await tx.execute(`INSERT INTO settings (key, value) VALUES ($1, $2)`, [key, value]);
      }
    }

    // Upsert categories
    const categoryIdBySlug = new Map<string, number>();
    for (const cat of AUTHORITATIVE_CATEGORIES) {
      const existing = await tx.queryOne<{ id: number }>(
        `SELECT id FROM categories WHERE slug = $1`,
        [cat.slug]
      );
      if (existing) {
        await tx.execute(
          `UPDATE categories SET name = $1, sort_order = $2 WHERE id = $3`,
          [cat.name, cat.sortOrder, existing.id]
        );
        categoryIdBySlug.set(cat.slug, Number(existing.id));
      } else {
        await tx.execute(
          `INSERT INTO categories (slug, name, sort_order) VALUES ($1, $2, $3)`,
          [cat.slug, cat.name, cat.sortOrder]
        );
        const inserted = await tx.queryOne<{ id: number }>(
          `SELECT id FROM categories WHERE slug = $1`,
          [cat.slug]
        );
        if (inserted) {
          categoryIdBySlug.set(cat.slug, Number(inserted.id));
        }
      }
    }

    // Upsert authoritative menu items while preserving operator availability toggles
    for (const item of AUTHORITATIVE_MENU_ITEMS) {
      const categoryId = categoryIdBySlug.get(item.categorySlug);
      if (!categoryId) continue;

      const existing = await tx.queryOne<{ id: number }>(
        `SELECT id FROM menu_items WHERE slug = $1`,
        [item.slug]
      );

      if (existing) {
        await tx.execute(
          `UPDATE menu_items
           SET category_id = $1,
               name = $2,
               description = $3,
               image_url = $4,
               has_portions = $5,
               single_price_paise = $6,
               half_price_paise = $7,
               full_price_paise = $8,
               sort_order = $9
           WHERE id = $10`,
          [
            categoryId,
            item.name,
            item.description,
            item.imageUrl,
            item.hasPortions,
            item.singlePricePaise,
            item.halfPricePaise,
            item.fullPricePaise,
            item.sortOrder,
            existing.id,
          ]
        );
      } else {
        await tx.execute(
          `INSERT INTO menu_items (
             category_id, slug, name, description, image_url,
             has_portions, single_price_paise, half_price_paise, full_price_paise,
             is_available, sort_order
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            categoryId,
            item.slug,
            item.name,
            item.description,
            item.imageUrl,
            item.hasPortions,
            item.singlePricePaise,
            item.halfPricePaise,
            item.fullPricePaise,
            true,
            item.sortOrder,
          ]
        );
      }
    }

    // Sync env operator account if OPERATOR_EMAIL & OPERATOR_PASSWORD are configured
    const envEmail = process.env.OPERATOR_EMAIL?.trim().toLowerCase();
    const envPassword = process.env.OPERATOR_PASSWORD;
    const envName = process.env.OPERATOR_NAME?.trim() || 'HOT MESS Operator';
    if (envEmail && envPassword && envPassword.length > 0) {
      const passwordHash = hashPassword(envPassword);
      const existingOp = await tx.queryOne<{ id: number }>(
        `SELECT id FROM users WHERE email = $1`,
        [envEmail]
      );
      if (existingOp) {
        await tx.execute(
          `UPDATE users SET name = $1, password_hash = $2, role = 'operator' WHERE id = $3`,
          [envName, passwordHash, existingOp.id]
        );
      } else {
        await tx.execute(
          `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'operator')`,
          [envEmail, envName, passwordHash]
        );
      }
    }
  });
}
