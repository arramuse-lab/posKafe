import { Router } from "express";
import { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { getPool, queryOne, queryRows, withTransaction } from "../../config/db.js";
import { authenticateSession, requireAnyPermission, requirePermission } from "../../middleware/auth.js";
import { dec } from "../../utils/decimal.js";
import { notFound } from "../../utils/errors.js";
import { businessDateJakarta } from "../../utils/time.js";
import { parseBody } from "../../utils/validation.js";
import {
  activateRecipeVersion,
  checkCombinedCartAvailability,
  createRecipeVersion
} from "./recipes.service.js";

export const recipesRouter = Router();

recipesRouter.get(
  "/menu-items/:id/recipes",
  authenticateSession,
  requireAnyPermission(["recipes.view", "catalog.view"]),
  async (req, res, next) => {
    try {
      const pool = getPool();
      const versions = await queryRows<RowDataPacket>(
        pool,
        `SELECT rv.*, u.full_name AS approved_by_name
         FROM recipe_versions rv
         LEFT JOIN users u ON u.id = rv.approved_by
         WHERE rv.menu_item_id = ?
         ORDER BY rv.version_no DESC`,
        [req.params.id]
      );

      const verIds = versions.map((v) => v.id);
      const linesByVer = new Map<string, any[]>();
      if (verIds.length > 0) {
        const ph = verIds.map(() => "?").join(",");
        const lines = await queryRows<RowDataPacket>(
          pool,
          `SELECT rl.*, i.sku, i.name AS ingredient_name, u.code AS unit_code
           FROM recipe_lines rl
           JOIN ingredients i ON i.id = rl.ingredient_id
           JOIN units u ON u.id = i.base_unit_id
           WHERE rl.recipe_version_id IN (${ph})
           ORDER BY i.name ASC`,
          verIds
        );
        for (const l of lines) {
          const vid = String(l.recipe_version_id);
          if (!linesByVer.has(vid)) linesByVer.set(vid, []);
          linesByVer.get(vid)!.push({
            id: String(l.id),
            ingredient_id: String(l.ingredient_id),
            sku: String(l.sku),
            ingredient_name: String(l.ingredient_name),
            unit_code: String(l.unit_code),
            qty_base_per_portion: String(l.qty_base_per_portion)
          });
        }
      }

      res.json({
        data: versions.map((v) => ({
          id: String(v.id),
          menu_item_id: String(v.menu_item_id),
          version_no: Number(v.version_no),
          effective_from: String(v.effective_from),
          effective_until: v.effective_until ? String(v.effective_until) : null,
          status: String(v.status),
          approved_by_name: v.approved_by_name ? String(v.approved_by_name) : null,
          lines: linesByVer.get(String(v.id)) ?? []
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);

const createRecipeSchema = z.object({
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  effective_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  activate_immediately: z.boolean().optional(),
  lines: z
    .array(
      z.object({
        ingredient_id: z.string().min(1),
        qty_base_per_portion: z.union([z.string(), z.number()])
      })
    )
    .min(1)
});

recipesRouter.post(
  "/menu-items/:id/recipes",
  authenticateSession,
  requirePermission("recipes.manage"),
  async (req, res, next) => {
    try {
      const body = parseBody(createRecipeSchema, req.body);
      const result = await withTransaction(async (conn) =>
        createRecipeVersion(conn, {
          menuItemId: req.params.id,
          effectiveFrom: body.effective_from ?? businessDateJakarta(),
          effectiveUntil: body.effective_until ?? null,
          activateImmediately: body.activate_immediately ?? false,
          lines: body.lines.map((l) => ({
            ingredientId: l.ingredient_id,
            qtyBasePerPortion: l.qty_base_per_portion
          })),
          actorId: req.user!.id,
          requestId: req.requestId,
          clientIp: req.clientIp
        })
      );
      res.status(201).json({ data: result });
    } catch (err) {
      next(err);
    }
  }
);

recipesRouter.post(
  "/recipes/:id/activate",
  authenticateSession,
  requirePermission("recipes.manage"),
  async (req, res, next) => {
    try {
      await withTransaction(async (conn) =>
        activateRecipeVersion(conn, {
          recipeVersionId: req.params.id,
          actorId: req.user!.id,
          requestId: req.requestId,
          clientIp: req.clientIp
        })
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

recipesRouter.get("/menu-items/:id/availability", authenticateSession, async (req, res, next) => {
  try {
    const pool = getPool();
    const menu = await queryOne<RowDataPacket>(pool, `SELECT id, name, sale_price FROM menu_items WHERE id = ?`, [
      req.params.id
    ]);
    if (!menu) throw notFound("Menu tidak ditemukan");

    const rv = await queryOne<RowDataPacket>(
      pool,
      `SELECT id, version_no FROM recipe_versions WHERE menu_item_id = ? AND status = 'ACTIVE' ORDER BY version_no DESC LIMIT 1`,
      [req.params.id]
    );
    if (!rv) {
      res.json({
        data: {
          menu_item_id: String(menu.id),
          menu_name: String(menu.name),
          has_active_recipe: false,
          max_portions: 0,
          limiting_ingredient: null,
          ingredients: []
        }
      });
      return;
    }

    const lines = await queryRows<RowDataPacket>(
      pool,
      `SELECT rl.ingredient_id, rl.qty_base_per_portion, i.name AS ingredient_name, u.code AS unit_code,
              ib.on_hand_qty, ib.reserved_qty
       FROM recipe_lines rl
       JOIN ingredients i ON i.id = rl.ingredient_id
       JOIN units u ON u.id = i.base_unit_id
       JOIN inventory_balances ib ON ib.ingredient_id = rl.ingredient_id
       WHERE rl.recipe_version_id = ?`,
      [rv.id]
    );

    let maxPortions = Number.POSITIVE_INFINITY;
    let limiting: string | null = null;
    const details = lines.map((l) => {
      const avail = dec(l.on_hand_qty).minus(dec(l.reserved_qty));
      const perPortion = dec(l.qty_base_per_portion);
      const portions = Math.max(0, Math.floor(avail.div(perPortion).toNumber()));
      if (portions < maxPortions) {
        maxPortions = portions;
        limiting = String(l.ingredient_name);
      }
      return {
        ingredient_id: String(l.ingredient_id),
        ingredient_name: String(l.ingredient_name),
        unit: String(l.unit_code),
        qty_per_portion: String(l.qty_base_per_portion),
        available_qty: avail.toFixed(6),
        max_portions: portions
      };
    });

    res.json({
      data: {
        menu_item_id: String(menu.id),
        menu_name: String(menu.name),
        has_active_recipe: true,
        recipe_version_id: String(rv.id),
        recipe_version_no: Number(rv.version_no),
        max_portions: Number.isFinite(maxPortions) ? maxPortions : 0,
        limiting_ingredient: limiting,
        ingredients: details
      }
    });
  } catch (err) {
    next(err);
  }
});

const cartCheckSchema = z.object({
  items: z.array(z.object({ menu_item_id: z.string().min(1), qty: z.number().int().positive() }))
});

recipesRouter.post("/menu-items/availability-check", authenticateSession, async (req, res, next) => {
  try {
    const body = parseBody(cartCheckSchema, req.body);
    const result = await checkCombinedCartAvailability(
      getPool(),
      body.items.map((i) => ({ menuItemId: i.menu_item_id, qty: i.qty }))
    );
    res.json({ data: result });
  } catch (err) {
    next(err);
  }
});
