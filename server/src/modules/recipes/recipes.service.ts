import { PoolConnection, RowDataPacket } from "mysql2/promise";
import { DbConn, execSql, queryOne, queryRows } from "../../config/db.js";
import { dec, Decimal, NumericInput, qtyStr } from "../../utils/decimal.js";
import { conflict, notFound, unprocessable } from "../../utils/errors.js";
import { writeAuditLog } from "../audit/audit.service.js";

export async function createRecipeVersion(
  conn: PoolConnection,
  params: {
    menuItemId: string;
    effectiveFrom: string;
    effectiveUntil?: string | null;
    lines: Array<{ ingredientId: string; qtyBasePerPortion: NumericInput }>;
    actorId: string;
    activateImmediately?: boolean;
    requestId?: string | null;
    clientIp?: string | null;
  }
): Promise<{ id: string; versionNo: number; status: string }> {
  if (params.lines.length === 0) {
    throw unprocessable("Resep harus memuat minimal satu bahan", "RECIPE_EMPTY");
  }

  const menu = await queryOne<RowDataPacket>(
    conn,
    `SELECT id, name FROM menu_items WHERE id = ? FOR UPDATE`,
    [params.menuItemId]
  );
  if (!menu) throw notFound("Menu tidak ditemukan");

  const maxRow = await queryOne<RowDataPacket>(
    conn,
    `SELECT COALESCE(MAX(version_no), 0) AS max_ver FROM recipe_versions WHERE menu_item_id = ?`,
    [params.menuItemId]
  );
  const nextVer = Number(maxRow!.max_ver) + 1;

  const ins = await execSql(
    conn,
    `INSERT INTO recipe_versions (menu_item_id, version_no, effective_from, effective_until, status, approved_by)
     VALUES (?, ?, ?, ?, 'DRAFT', NULL)`,
    [params.menuItemId, nextVer, params.effectiveFrom, params.effectiveUntil ?? null]
  );
  const recipeVersionId = String(ins.insertId);

  const seenIng = new Set<string>();
  for (const line of params.lines) {
    const ingId = String(line.ingredientId);
    if (seenIng.has(ingId)) {
      throw unprocessable("Bahan duplikat di dalam satu versi resep", "DUPLICATE_RECIPE_INGREDIENT");
    }
    seenIng.add(ingId);
    const qty = dec(line.qtyBasePerPortion);
    if (qty.lte(0)) {
      throw unprocessable("Takaran bahan per porsi harus lebih besar dari nol", "INVALID_RECIPE_QTY");
    }
    await execSql(
      conn,
      `INSERT INTO recipe_lines (recipe_version_id, ingredient_id, qty_base_per_portion)
       VALUES (?, ?, ?)`,
      [recipeVersionId, ingId, qtyStr(qty)]
    );
  }

  if (params.activateImmediately) {
    await activateRecipeVersion(conn, {
      recipeVersionId,
      actorId: params.actorId,
      requestId: params.requestId,
      clientIp: params.clientIp
    });
    return { id: recipeVersionId, versionNo: nextVer, status: "ACTIVE" };
  }

  return { id: recipeVersionId, versionNo: nextVer, status: "DRAFT" };
}

/**
 * Activates a recipe version while retiring previous active versions so active effective ranges
 * never overlap (Section 6.3).
 */
export async function activateRecipeVersion(
  conn: PoolConnection,
  params: {
    recipeVersionId: string;
    actorId: string;
    requestId?: string | null;
    clientIp?: string | null;
  }
): Promise<void> {
  const recipe = await queryOne<RowDataPacket>(
    conn,
    `SELECT * FROM recipe_versions WHERE id = ? FOR UPDATE`,
    [params.recipeVersionId]
  );
  if (!recipe) throw notFound("Versi resep tidak ditemukan");
  if (recipe.status === "ACTIVE") return;

  const lineCount = await queryOne<RowDataPacket>(
    conn,
    `SELECT COUNT(*) AS cnt FROM recipe_lines WHERE recipe_version_id = ?`,
    [recipe.id]
  );
  if (Number(lineCount!.cnt) === 0) {
    throw unprocessable("Versi resep kosong tidak dapat diaktifkan", "RECIPE_EMPTY");
  }

  // Retire any currently active version for the same menu_item_id cleanly
  await execSql(
    conn,
    `UPDATE recipe_versions
     SET status = 'RETIRED',
         effective_until = CASE
           WHEN effective_until IS NULL OR effective_until >= ? THEN DATE_SUB(?, INTERVAL 1 DAY)
           ELSE effective_until
         END,
         row_version = row_version + 1
     WHERE menu_item_id = ? AND status = 'ACTIVE' AND id <> ?`,
    [recipe.effective_from, recipe.effective_from, recipe.menu_item_id, recipe.id]
  );

  await execSql(
    conn,
    `UPDATE recipe_versions
     SET status = 'ACTIVE', approved_by = ?, row_version = row_version + 1
     WHERE id = ?`,
    [params.actorId, recipe.id]
  );

  await writeAuditLog(conn, {
    actorId: params.actorId,
    action: "RECIPE_ACTIVATED",
    entityType: "recipe_versions",
    entityId: String(recipe.id),
    requestId: params.requestId,
    after: { menu_item_id: String(recipe.menu_item_id), version_no: Number(recipe.version_no) },
    clientIp: params.clientIp
  });
}

export async function getActiveRecipeLines(
  conn: DbConn,
  menuItemId: string
): Promise<{ recipeVersionId: string; lines: Array<{ ingredientId: string; qtyBasePerPortion: Decimal }> }> {
  const rv = await queryOne<RowDataPacket>(
    conn,
    `SELECT id FROM recipe_versions WHERE menu_item_id = ? AND status = 'ACTIVE' ORDER BY version_no DESC LIMIT 1`,
    [menuItemId]
  );
  if (!rv) {
    throw conflict(
      `Menu ID ${menuItemId} belum memiliki versi resep aktif`,
      "ACTIVE_RECIPE_MISSING"
    );
  }
  const rows = await queryRows<RowDataPacket>(
    conn,
    `SELECT ingredient_id, qty_base_per_portion FROM recipe_lines WHERE recipe_version_id = ? ORDER BY ingredient_id ASC`,
    [rv.id]
  );
  return {
    recipeVersionId: String(rv.id),
    lines: rows.map((r) => ({
      ingredientId: String(r.ingredient_id),
      qtyBasePerPortion: dec(r.qty_base_per_portion)
    }))
  };
}

export async function getRecipeLinesByVersionId(
  conn: DbConn,
  recipeVersionId: string
): Promise<Array<{ ingredientId: string; qtyBasePerPortion: Decimal }>> {
  const rows = await queryRows<RowDataPacket>(
    conn,
    `SELECT ingredient_id, qty_base_per_portion FROM recipe_lines WHERE recipe_version_id = ? ORDER BY ingredient_id ASC`,
    [recipeVersionId]
  );
  return rows.map((r) => ({
    ingredientId: String(r.ingredient_id),
    qtyBasePerPortion: dec(r.qty_base_per_portion)
  }));
}

/**
 * Checks combined ingredient availability across a full cart (multiple menu items can share ingredients!).
 */
export async function checkCombinedCartAvailability(
  conn: DbConn,
  cartItems: Array<{ menuItemId: string; qty: number }>
): Promise<{
  available: boolean;
  shortages: Array<{
    ingredient_id: string;
    ingredient_name: string;
    required_qty: string;
    available_qty: string;
    unit: string;
  }>;
}> {
  const needed = new Map<string, Decimal>();

  for (const item of cartItems) {
    if (item.qty <= 0) continue;
    const { lines } = await getActiveRecipeLines(conn, item.menuItemId);
    for (const l of lines) {
      const prev = needed.get(l.ingredientId) ?? dec(0);
      needed.set(l.ingredientId, prev.plus(l.qtyBasePerPortion.mul(item.qty)));
    }
  }

  const ingIds = [...needed.keys()];
  if (ingIds.length === 0) return { available: true, shortages: [] };

  const ph = ingIds.map(() => "?").join(",");
  const rows = await queryRows<RowDataPacket>(
    conn,
    `SELECT ib.ingredient_id, ib.on_hand_qty, ib.reserved_qty, i.name AS ingredient_name, u.code AS unit_code
     FROM inventory_balances ib
     JOIN ingredients i ON i.id = ib.ingredient_id
     JOIN units u ON u.id = i.base_unit_id
     WHERE ib.ingredient_id IN (${ph})`,
    ingIds
  );

  const shortages: Array<{
    ingredient_id: string;
    ingredient_name: string;
    required_qty: string;
    available_qty: string;
    unit: string;
  }> = [];

  for (const r of rows) {
    const id = String(r.ingredient_id);
    const reqQty = needed.get(id)!;
    const avail = dec(r.on_hand_qty).minus(dec(r.reserved_qty));
    if (avail.lt(reqQty)) {
      shortages.push({
        ingredient_id: id,
        ingredient_name: String(r.ingredient_name),
        required_qty: qtyStr(reqQty),
        available_qty: qtyStr(avail),
        unit: String(r.unit_code)
      });
    }
  }

  return { available: shortages.length === 0, shortages };
}
