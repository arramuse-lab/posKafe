import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { execSql, getPool, queryOne, queryRows, withTransaction } from "../../config/db.js";
import { authenticateSession, requireAnyPermission, requirePermission } from "../../middleware/auth.js";
import { factorStr, idrStr, qtyStr } from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { parseBody } from "../../utils/validation.js";
import { writeAuditLog } from "../audit/audit.service.js";

export const catalogRouter = Router();

// --- UNITS ---
catalogRouter.get("/units", authenticateSession, async (_req, res, next) => {
  try {
    const rows = await queryRows<RowDataPacket>(getPool(), `SELECT * FROM units ORDER BY dimension, code`);
    res.json({ data: rows.map((r) => ({ ...r, id: String(r.id) })) });
  } catch (err) {
    next(err);
  }
});

// --- DINING TABLES ---
catalogRouter.get("/tables", authenticateSession, async (_req, res, next) => {
  try {
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT t.*,
              o.id AS active_order_id,
              o.order_no AS active_order_no,
              o.status AS active_order_status,
              o.payment_status AS active_payment_status,
              o.opened_at AS active_order_opened_at,
              u.full_name AS opened_by_name,
              COALESCE((SELECT SUM(f.net_amount) FROM fulfillments f WHERE f.order_id = o.id), 0) AS billed_total,
              COALESCE((SELECT SUM(p.amount_applied) FROM payments p WHERE p.order_id = o.id AND p.status = 'SUCCEEDED'), 0) AS paid_total
       FROM dining_tables t
       LEFT JOIN orders o ON o.active_table_id = t.id
       LEFT JOIN users u ON u.id = o.opened_by
       ORDER BY t.table_no ASC`
    );
    res.json({
      data: rows.map((r) => {
        const billed = BigInt(String(r.billed_total ?? "0"));
        const paid = BigInt(String(r.paid_total ?? "0"));
        return {
          id: String(r.id),
          table_no: String(r.table_no),
          area: String(r.area),
          capacity: Number(r.capacity),
          is_active: Boolean(r.is_active),
          row_version: Number(r.row_version),
          active_order: r.active_order_id
            ? {
                id: String(r.active_order_id),
                order_no: String(r.active_order_no),
                status: String(r.active_order_status),
                payment_status: String(r.active_payment_status),
                opened_at: String(r.active_order_opened_at),
                opened_by_name: String(r.opened_by_name),
                billed_total: billed.toString(),
                paid_total: paid.toString(),
                remaining_bill: (billed > paid ? billed - paid : 0n).toString()
              }
            : null
        };
      })
    });
  } catch (err) {
    next(err);
  }
});

const tableSchema = z.object({
  table_no: z.string().min(1, "Nomor meja wajib diisi").max(24),
  area: z.string().min(1, "Area meja wajib diisi").max(64).default("Ruang Utama"),
  capacity: z.number().int().positive("Kapasitas harus lebih dari 0").max(50).default(4),
  is_active: z.boolean().optional(),
  row_version: z.number().int().positive().optional()
});

catalogRouter.post("/tables", authenticateSession, requirePermission("settings.manage"), async (req, res, next) => {
  try {
    const body = parseBody(tableSchema, req.body);
    const cleanNo = body.table_no.trim().toUpperCase();
    const id = await withTransaction(async (conn) => {
      const dup = await queryOne<RowDataPacket>(conn, `SELECT id FROM dining_tables WHERE table_no = ?`, [cleanNo]);
      if (dup) throw conflict(`Nomor meja '${cleanNo}' sudah terdaftar.`, "TABLE_NO_EXISTS");
      const ins = await execSql(
        conn,
        `INSERT INTO dining_tables (table_no, area, capacity, is_active) VALUES (?, ?, ?, ?)`,
        [cleanNo, body.area.trim(), body.capacity, body.is_active === false ? 0 : 1]
      );
      await writeAuditLog(conn, {
        actorId: req.user!.id,
        action: "TABLE_CREATED",
        entityType: "dining_tables",
        entityId: String(ins.insertId),
        requestId: req.requestId,
        after: { ...body, table_no: cleanNo },
        clientIp: req.clientIp
      });
      return String(ins.insertId);
    });
    res.status(201).json({ data: { id } });
  } catch (err) {
    next(err);
  }
});

catalogRouter.put("/tables/:id", authenticateSession, requirePermission("settings.manage"), async (req, res, next) => {
  try {
    const body = parseBody(tableSchema, req.body);
    const cleanNo = body.table_no.trim().toUpperCase();
    const nextActive = body.is_active === false ? false : true;
    await withTransaction(async (conn) => {
      const cur = await queryOne<RowDataPacket>(conn, `SELECT * FROM dining_tables WHERE id = ? FOR UPDATE`, [req.params.id]);
      if (!cur) throw notFound("Meja tidak ditemukan");
      if (body.row_version !== undefined && Number(cur.row_version) !== body.row_version) {
        throw conflict("Data meja telah diubah oleh petugas lain. Muat ulang halaman sebelum menyimpan.", "ROW_VERSION_CONFLICT");
      }
      const dup = await queryOne<RowDataPacket>(
        conn,
        `SELECT id FROM dining_tables WHERE table_no = ? AND id <> ?`,
        [cleanNo, req.params.id]
      );
      if (dup) throw conflict(`Nomor meja '${cleanNo}' sudah digunakan meja lain.`, "TABLE_NO_EXISTS");
      if (!nextActive) {
        const activeOrd = await queryOne<RowDataPacket>(
          conn,
          `SELECT order_no FROM orders WHERE active_table_id = ? LIMIT 1`,
          [req.params.id]
        );
        if (activeOrd) {
          throw conflict(
            `Meja tidak dapat dinonaktifkan karena masih memiliki pesanan aktif (${String(activeOrd.order_no)}).`,
            "TABLE_HAS_ACTIVE_ORDER"
          );
        }
      }
      await execSql(
        conn,
        `UPDATE dining_tables SET table_no = ?, area = ?, capacity = ?, is_active = ?, row_version = row_version + 1 WHERE id = ?`,
        [cleanNo, body.area.trim(), body.capacity, nextActive ? 1 : 0, req.params.id]
      );
      await writeAuditLog(conn, {
        actorId: req.user!.id,
        action: "TABLE_UPDATED",
        entityType: "dining_tables",
        entityId: req.params.id,
        requestId: req.requestId,
        before: cur,
        after: { ...body, table_no: cleanNo, is_active: nextActive },
        clientIp: req.clientIp
      });
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// --- MENU CATEGORIES ---
catalogRouter.get("/menu-categories", authenticateSession, async (_req, res, next) => {
  try {
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT * FROM menu_categories ORDER BY display_order ASC, name ASC`
    );
    res.json({ data: rows.map((r) => ({ ...r, id: String(r.id), is_active: Boolean(r.is_active) })) });
  } catch (err) {
    next(err);
  }
});

const categorySchema = z.object({
  name: z.string().min(2).max(100),
  display_order: z.number().int().default(0),
  is_active: z.boolean().optional()
});

catalogRouter.post("/menu-categories", authenticateSession, requirePermission("catalog.manage"), async (req, res, next) => {
  try {
    const body = parseBody(categorySchema, req.body);
    const id = await withTransaction(async (conn) => {
      const ins = await execSql(
        conn,
        `INSERT INTO menu_categories (name, display_order, is_active) VALUES (?, ?, 1)`,
        [body.name.trim(), body.display_order]
      );
      return String(ins.insertId);
    });
    res.status(201).json({ data: { id } });
  } catch (err) {
    next(err);
  }
});

// --- INGREDIENTS ---
catalogRouter.get(
  "/ingredients",
  authenticateSession,
  requireAnyPermission(["catalog.view", "inventory.view", "recipes.view"]),
  async (_req, res, next) => {
    try {
      const pool = getPool();
      const rows = await queryRows<RowDataPacket>(
        pool,
        `SELECT i.*, u.code AS base_unit_code, u.name AS base_unit_name, u.dimension,
                ib.on_hand_qty, ib.reserved_qty, (ib.on_hand_qty - ib.reserved_qty) AS available_qty, ib.stock_value
         FROM ingredients i
         JOIN units u ON u.id = i.base_unit_id
         LEFT JOIN inventory_balances ib ON ib.ingredient_id = i.id
         ORDER BY i.name ASC`
      );
      const unitRows = await queryRows<RowDataPacket>(
        pool,
        `SELECT iu.id, iu.ingredient_id, iu.unit_id, iu.factor_to_base, iu.is_active, u.code, u.name, u.dimension
         FROM ingredient_units iu JOIN units u ON u.id = iu.unit_id
         WHERE iu.is_active = 1`
      );
      const unitsByIng = new Map<string, any[]>();
      for (const ur of unitRows) {
        const key = String(ur.ingredient_id);
        if (!unitsByIng.has(key)) unitsByIng.set(key, []);
        unitsByIng.get(key)!.push({
          id: String(ur.id),
          unit_id: String(ur.unit_id),
          code: String(ur.code),
          name: String(ur.name),
          dimension: String(ur.dimension),
          factor_to_base: String(ur.factor_to_base)
        });
      }

      const canViewCost = _req.user!.permissions.has("inventory.cost_view");
      res.json({
        data: rows.map((r) => ({
          id: String(r.id),
          sku: String(r.sku),
          name: String(r.name),
          base_unit_id: String(r.base_unit_id),
          base_unit_code: String(r.base_unit_code),
          base_unit_name: String(r.base_unit_name),
          dimension: String(r.dimension),
          minimum_qty: String(r.minimum_qty),
          is_active: Boolean(r.is_active),
          on_hand_qty: String(r.on_hand_qty ?? "0.000000"),
          reserved_qty: String(r.reserved_qty ?? "0.000000"),
          available_qty: String(r.available_qty ?? "0.000000"),
          ...(canViewCost ? { stock_value: String(r.stock_value ?? "0") } : {}),
          units: unitsByIng.get(String(r.id)) ?? []
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);

const createIngredientSchema = z.object({
  sku: z.string().min(2).max(40),
  name: z.string().min(2).max(150),
  base_unit_id: z.string().min(1),
  minimum_qty: z.union([z.string(), z.number()]).default("0"),
  purchase_units: z
    .array(
      z.object({
        unit_id: z.string().min(1),
        factor_to_base: z.union([z.string(), z.number()])
      })
    )
    .optional()
});

catalogRouter.post("/ingredients", authenticateSession, requirePermission("catalog.manage"), async (req, res, next) => {
  try {
    const body = parseBody(createIngredientSchema, req.body);
    const created = await withTransaction(async (conn) => {
      const baseUnit = await queryOne<RowDataPacket>(conn, `SELECT * FROM units WHERE id = ?`, [body.base_unit_id]);
      if (!baseUnit) throw unprocessable("Satuan dasar tidak ditemukan", "UNIT_NOT_FOUND");

      const ins = await execSql(
        conn,
        `INSERT INTO ingredients (sku, name, base_unit_id, minimum_qty, is_active) VALUES (?, ?, ?, ?, 1)`,
        [body.sku.trim().toUpperCase(), body.name.trim(), body.base_unit_id, qtyStr(body.minimum_qty)]
      );
      const ingId = String(ins.insertId);

      // Always initialize zero inventory balance row (Section 6.3)
      await execSql(
        conn,
        `INSERT INTO inventory_balances (ingredient_id, on_hand_qty, reserved_qty, stock_value)
         VALUES (?, 0, 0, 0)`,
        [ingId]
      );

      // Register base unit conversion = 1
      await execSql(
        conn,
        `INSERT INTO ingredient_units (ingredient_id, unit_id, factor_to_base, is_active)
         VALUES (?, ?, 1.00000000, 1)`,
        [ingId, body.base_unit_id]
      );

      // Auto-register kg->g (1000) or l->ml (1000) standard same-dimension unit if applicable
      if (baseUnit.code === "g") {
        const kg = await queryOne<RowDataPacket>(conn, `SELECT id FROM units WHERE code = 'kg'`);
        if (kg) {
          await execSql(
            conn,
            `INSERT IGNORE INTO ingredient_units (ingredient_id, unit_id, factor_to_base, is_active) VALUES (?, ?, 1000.00000000, 1)`,
            [ingId, kg.id]
          );
        }
      } else if (baseUnit.code === "ml") {
        const liter = await queryOne<RowDataPacket>(conn, `SELECT id FROM units WHERE code = 'l'`);
        if (liter) {
          await execSql(
            conn,
            `INSERT IGNORE INTO ingredient_units (ingredient_id, unit_id, factor_to_base, is_active) VALUES (?, ?, 1000.00000000, 1)`,
            [ingId, liter.id]
          );
        }
      }

      if (body.purchase_units) {
        for (const pu of body.purchase_units) {
          const u = await queryOne<RowDataPacket>(conn, `SELECT * FROM units WHERE id = ?`, [pu.unit_id]);
          if (!u) throw unprocessable(`Satuan beli ID ${pu.unit_id} tidak ditemukan`, "UNIT_NOT_FOUND");
          if (String(u.dimension) !== String(baseUnit.dimension)) {
            throw unprocessable(
              `Konversi lintas dimensi (${u.dimension} ke ${baseUnit.dimension}) tidak diizinkan tanpa aturan khusus`,
              "CROSS_DIMENSION_UNIT_FORBIDDEN"
            );
          }
          await execSql(
            conn,
            `INSERT INTO ingredient_units (ingredient_id, unit_id, factor_to_base, is_active)
             VALUES (?, ?, ?, 1)
             ON DUPLICATE KEY UPDATE factor_to_base = VALUES(factor_to_base), is_active = 1`,
            [ingId, pu.unit_id, factorStr(pu.factor_to_base)]
          );
        }
      }

      await writeAuditLog(conn, {
        actorId: req.user!.id,
        action: "INGREDIENT_CREATED",
        entityType: "ingredients",
        entityId: ingId,
        requestId: req.requestId,
        after: body,
        clientIp: req.clientIp
      });

      return { id: ingId, sku: body.sku.trim().toUpperCase(), name: body.name.trim() };
    });

    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

// --- MENU ITEMS ---
catalogRouter.get("/menu-items", authenticateSession, async (req, res, next) => {
  try {
    const pool = getPool();
    const activeOnly = req.query.active === "true";
    const rows = await queryRows<RowDataPacket>(
      pool,
      `SELECT m.*, c.name AS category_name,
              rv.id AS active_recipe_id, rv.version_no AS active_recipe_version
       FROM menu_items m
       JOIN menu_categories c ON c.id = m.category_id
       LEFT JOIN recipe_versions rv ON rv.menu_item_id = m.id AND rv.status = 'ACTIVE'
       ${activeOnly ? "WHERE m.is_active = 1" : ""}
       ORDER BY c.display_order ASC, m.name ASC`
    );

    // Compute live max available portions from limiting ingredient for each menu item
    const recipeIds = rows.map((r) => r.active_recipe_id).filter(Boolean);
    const maxPortionsByRecipe = new Map<string, number>();
    const recipeLinesByRecipe = new Map<string, any[]>();

    if (recipeIds.length > 0) {
      const ph = recipeIds.map(() => "?").join(",");
      const rlRows = await queryRows<RowDataPacket>(
        pool,
        `SELECT rl.recipe_version_id, rl.ingredient_id, rl.qty_base_per_portion,
                i.name AS ingredient_name, u.code AS unit_code,
                ib.on_hand_qty, ib.reserved_qty, ib.stock_value
         FROM recipe_lines rl
         JOIN ingredients i ON i.id = rl.ingredient_id
         JOIN units u ON u.id = i.base_unit_id
         JOIN inventory_balances ib ON ib.ingredient_id = rl.ingredient_id
         WHERE rl.recipe_version_id IN (${ph})`,
        recipeIds
      );
      for (const rl of rlRows) {
        const rid = String(rl.recipe_version_id);
        if (!recipeLinesByRecipe.has(rid)) recipeLinesByRecipe.set(rid, []);
        recipeLinesByRecipe.get(rid)!.push(rl);
      }
      for (const [rid, lines] of recipeLinesByRecipe.entries()) {
        let maxP = Number.POSITIVE_INFINITY;
        for (const l of lines) {
          const avail = Number(l.on_hand_qty) - Number(l.reserved_qty);
          const reqQty = Number(l.qty_base_per_portion);
          const portions = reqQty > 0 ? Math.floor(avail / reqQty) : 0;
          if (portions < maxP) maxP = portions;
        }
        maxPortionsByRecipe.set(rid, Number.isFinite(maxP) ? Math.max(0, maxP) : 0);
      }
    }

    const canViewCost = req.user!.permissions.has("inventory.cost_view");
    res.json({
      data: rows.map((r) => {
        const rid = r.active_recipe_id ? String(r.active_recipe_id) : null;
        const lines = rid ? recipeLinesByRecipe.get(rid) ?? [] : [];
        let estimatedCogs: number | undefined;
        if (canViewCost && lines.length > 0) {
          estimatedCogs = Math.round(
            lines.reduce((acc, l) => {
              const onHand = Number(l.on_hand_qty);
              const val = Number(l.stock_value);
              const avg = onHand > 0 ? val / onHand : 0;
              return acc + Number(l.qty_base_per_portion) * avg;
            }, 0)
          );
        }
        return {
          id: String(r.id),
          sku: String(r.sku),
          category_id: String(r.category_id),
          category_name: String(r.category_name),
          name: String(r.name),
          description: r.description ? String(r.description) : null,
          sale_price: String(r.sale_price),
          image_file_id: r.image_file_id ? String(r.image_file_id) : null,
          image_url: r.image_url ? String(r.image_url) : null,
          is_active: Boolean(r.is_active),
          row_version: Number(r.row_version),
          active_recipe_id: rid,
          active_recipe_version: r.active_recipe_version ? Number(r.active_recipe_version) : null,
          available_portions: rid ? (maxPortionsByRecipe.get(rid) ?? 0) : 0,
          ...(canViewCost ? { estimated_cogs: estimatedCogs !== undefined ? String(estimatedCogs) : null } : {})
        };
      })
    });
  } catch (err) {
    next(err);
  }
});

const createMenuItemSchema = z.object({
  sku: z.string().min(2).max(40),
  category_id: z.string().min(1),
  name: z.string().min(2).max(150),
  description: z.string().max(255).nullable().optional(),
  sale_price: z.union([z.string(), z.number()]),
  image_file_id: z.string().nullable().optional(),
  image_url: z.string().max(255).nullable().optional()
});

catalogRouter.post("/menu-items", authenticateSession, requirePermission("catalog.manage"), async (req, res, next) => {
  try {
    const body = parseBody(createMenuItemSchema, req.body);
    const id = await withTransaction(async (conn) => {
      const ins = await execSql(
        conn,
        `INSERT INTO menu_items (sku, category_id, name, description, sale_price, image_file_id, image_url, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          body.sku.trim().toUpperCase(),
          body.category_id,
          body.name.trim(),
          body.description ? body.description.trim() : null,
          idrStr(body.sale_price),
          body.image_file_id ?? null,
          body.image_url ? body.image_url.trim() : null
        ]
      );
      const mid = String(ins.insertId);
      await writeAuditLog(conn, {
        actorId: req.user!.id,
        action: "MENU_ITEM_CREATED",
        entityType: "menu_items",
        entityId: mid,
        requestId: req.requestId,
        after: body,
        clientIp: req.clientIp
      });
      return mid;
    });
    res.status(201).json({ data: { id } });
  } catch (err) {
    next(err);
  }
});

const updateMenuItemSchema = z.object({
  category_id: z.string().min(1).optional(),
  name: z.string().min(2).max(150).optional(),
  description: z.string().max(255).nullable().optional(),
  sale_price: z.union([z.string(), z.number()]).optional(),
  image_url: z.string().max(255).nullable().optional(),
  is_active: z.boolean().optional(),
  row_version: z.number().int().positive().optional()
});

catalogRouter.put("/menu-items/:id", authenticateSession, requirePermission("catalog.manage"), async (req, res, next) => {
  try {
    const body = parseBody(updateMenuItemSchema, req.body);
    await withTransaction(async (conn) => {
      const cur = await queryOne<RowDataPacket>(conn, `SELECT * FROM menu_items WHERE id = ? FOR UPDATE`, [req.params.id]);
      if (!cur) throw notFound("Menu tidak ditemukan");
      if (body.row_version !== undefined && Number(cur.row_version) !== body.row_version) {
        throw conflict("Data menu telah diubah oleh pengguna lain", "VERSION_CONFLICT");
      }
      await execSql(
        conn,
        `UPDATE menu_items
         SET category_id = ?, name = ?, description = ?, sale_price = ?, image_url = ?, is_active = ?, row_version = row_version + 1
         WHERE id = ?`,
        [
          body.category_id ?? cur.category_id,
          body.name ? body.name.trim() : cur.name,
          body.description !== undefined ? (body.description ? body.description.trim() : null) : cur.description,
          body.sale_price !== undefined ? idrStr(body.sale_price) : cur.sale_price,
          body.image_url !== undefined ? (body.image_url ? body.image_url.trim() : null) : cur.image_url,
          body.is_active !== undefined ? (body.is_active ? 1 : 0) : cur.is_active,
          req.params.id
        ]
      );
      await writeAuditLog(conn, {
        actorId: req.user!.id,
        action: "MENU_ITEM_UPDATED",
        entityType: "menu_items",
        entityId: req.params.id,
        requestId: req.requestId,
        before: { name: cur.name, sale_price: String(cur.sale_price), is_active: Boolean(cur.is_active) },
        after: body,
        clientIp: req.clientIp
      });
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// --- SUPPLIERS ---
catalogRouter.get("/suppliers", authenticateSession, async (_req, res, next) => {
  try {
    const rows = await queryRows<RowDataPacket>(getPool(), `SELECT * FROM suppliers ORDER BY name ASC`);
    res.json({ data: rows.map((r) => ({ ...r, id: String(r.id), is_active: Boolean(r.is_active) })) });
  } catch (err) {
    next(err);
  }
});

const supplierSchema = z.object({
  code: z.string().min(2).max(32),
  name: z.string().min(2).max(150),
  contact_name: z.string().max(120).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  payment_terms_days: z.number().int().min(0).max(365).default(0)
});

catalogRouter.post("/suppliers", authenticateSession, requirePermission("catalog.manage"), async (req, res, next) => {
  try {
    const body = parseBody(supplierSchema, req.body);
    const id = await withTransaction(async (conn) => {
      const ins = await execSql(
        conn,
        `INSERT INTO suppliers (code, name, contact_name, phone, address, payment_terms_days, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [body.code.trim().toUpperCase(), body.name.trim(), body.contact_name ?? null, body.phone ?? null, body.address ?? null, body.payment_terms_days]
      );
      return String(ins.insertId);
    });
    res.status(201).json({ data: { id } });
  } catch (err) {
    next(err);
  }
});

// --- ACCOUNTS ---
catalogRouter.get("/accounts", authenticateSession, async (_req, res, next) => {
  try {
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT a.*, am.business_key
       FROM accounts a
       LEFT JOIN account_mappings am ON am.account_id = a.id
       ORDER BY a.code ASC`
    );
    res.json({
      data: rows.map((r) => ({
        ...r,
        id: String(r.id),
        parent_id: r.parent_id ? String(r.parent_id) : null,
        is_postable: Boolean(r.is_postable),
        is_cash_equivalent: Boolean(r.is_cash_equivalent),
        is_control: Boolean(r.is_control),
        is_active: Boolean(r.is_active)
      }))
    });
  } catch (err) {
    next(err);
  }
});
