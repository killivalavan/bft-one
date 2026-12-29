import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { redactCost, redactMaterials } from "@/lib/auth/financialRedaction";
import { readPrivateStoreKey } from "@/lib/auth/serverCostSheet";
import { toLocalIsoDate } from "@/lib/utils/bakerUtils";
import {
  applyMaterialRestock,
  computeWasteDeductions,
  normalizeChannelMaterial,
  normalizeChannelRecipe,
  serializeRecipeIngredients,
  type ChannelMaterial,
  type ChannelProductRecipe,
  type ChannelWasteLog,
  type InventoryChannel,
} from "@/lib/services/channelInventoryEngine";
import {
  getChannelInventoryFallbackKey,
  getChannelInventoryFlagKey,
  loadChannelInventorySnapshot,
  loadChannelProductsForInventory,
  persistUpdatedMaterials,
} from "@/lib/services/serverChannelInventory";

export const dynamic = "force-dynamic";

function parseChannel(raw: string | null | undefined): InventoryChannel {
  if (raw === "pos") return "pos";
  return raw === "b2c" ? "b2c" : "b2b";
}

async function recordB2BInventoryExpense(params: {
  supa: any;
  businessId: string;
  name: string;
  category: "Raw Materials & Supplies" | "Packaging & Boxes";
  amount: number;
  notes: string;
}) {
  const safeAmount = Math.round(Number(params.amount) * 100) / 100;
  if (!Number.isFinite(safeAmount) || safeAmount <= 0) return null;

  const expensePayload = {
    id: `exp-inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    business_id: params.businessId,
    date: toLocalIsoDate(new Date()),
    name: params.name.trim(),
    category: params.category,
    amount: safeAmount,
    notes: params.notes,
    created_at: new Date().toISOString(),
  };

  try {
    const { data: tableData, error: tableError } = await params.supa
      .from("b2b_expenses")
      .upsert(expensePayload, { onConflict: "id" })
      .select()
      .maybeSingle();

    if (!tableError) {
      return tableData || expensePayload;
    }

    const { data: biz } = await params.supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", params.businessId)
      .maybeSingle();

    const b2bData =
      (await readPrivateStoreKey<any>(
        params.supa,
        params.businessId,
        "_b2b_data",
        biz?.enabled_modules?._b2b_data
      )) || {};
    const existing: any[] = Array.isArray(b2bData.expenses) ? b2bData.expenses : [];
    const updated = [expensePayload, ...existing];

    await params.supa.from("business_private_store").upsert(
      {
        business_id: params.businessId,
        key: "_b2b_data",
        data: {
          ...b2bData,
          expenses: updated,
          lastUpdated: new Date().toISOString(),
        },
      },
      { onConflict: "business_id,key" }
    );
    return expensePayload;
  } catch (err) {
    console.warn("recordB2BInventoryExpense note:", err);
    return null;
  }
}

export async function GET(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user, supa } = auth;
    const { searchParams } = new URL(req.url);
    const channel = parseChannel(searchParams.get("channel"));
    const requestedBizId = searchParams.get("business_id");

    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== user.businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const isAdmin = Boolean(user.isAdmin || user.isSuperAdmin);
    const snapshot = await loadChannelInventorySnapshot(supa, user.businessId, channel, isAdmin);
    return NextResponse.json({
      ok: true,
      channel,
      enabled: snapshot.enabled,
      source: snapshot.source,
      materials: isAdmin ? snapshot.materials : redactMaterials(snapshot.materials),
      recipes: isAdmin ? snapshot.recipes : snapshot.recipes.map((r) => redactCost(r)),
      wasteLogs: isAdmin ? snapshot.wasteLogs : [],
    });
  } catch (err: any) {
    console.error("GET /api/channel-inventory error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    const channel = parseChannel(body.channel);

    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user, supa } = auth;
    const businessId = user.businessId;
    const snapshot = await loadChannelInventorySnapshot(supa, businessId, channel, true);
    const fallbackKey = getChannelInventoryFallbackKey(channel);
    const flagKey = getChannelInventoryFlagKey(channel);

    // 1. Toggle Inventory ON/OFF for this channel (Admin/Owner only)
    if (action === "toggle_mode") {
      const nextEnabled = Boolean(body.enabled);
      const { error } = await supa
        .from("businesses")
        .update({
          enabled_modules: {
            ...snapshot.enabledModules,
            [flagKey]: nextEnabled,
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", businessId);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true, channel, enabled: nextEnabled });
    }

    // Helper for JSONB fallback writes (prefers admin-only business_private_store)
    const saveFallbackSection = async (patch: Record<string, any>) => {
      const prevSection =
        (await readPrivateStoreKey<any>(
          supa,
          businessId,
          fallbackKey,
          snapshot.enabledModules[fallbackKey]
        )) || {
          materials: snapshot.materials,
          recipes: snapshot.recipes,
          wasteLogs: snapshot.wasteLogs,
        };
      const nextBlob = {
        ...prevSection,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      const { error: privateErr } = await supa.from("business_private_store").upsert(
        {
          business_id: businessId,
          key: fallbackKey,
          data: nextBlob,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "business_id,key" }
      );
      if (!privateErr) return;

      const { error } = await supa
        .from("businesses")
        .update({
          enabled_modules: {
            ...snapshot.enabledModules,
            [fallbackKey]: nextBlob,
          },
        })
        .eq("id", businessId);
      if (error) throw new Error(error.message);
    };

    // 2. Create or update a raw material / packaging / ready_item
    if (action === "upsert_material") {
      const isNewMaterial =
        !body.material?.id || !snapshot.materials.some((m) => m.id === body.material.id);
      const material = normalizeChannelMaterial(
        {
          ...body.material,
          id: body.material?.id || `mat-${channel}-${Date.now()}`,
          business_id: businessId,
          channel,
          is_active: true,
        },
        channel
      );

      if (!material.name) {
        return NextResponse.json({ error: "Material name is required" }, { status: 400 });
      }

      if (material.kind !== "ready_item") {
        const normalizedCandidate = material.name.trim().replace(/\s+/g, " ").toLowerCase();
        const duplicate = snapshot.materials.find(
          (m) =>
            m.is_active !== false &&
            m.kind !== "ready_item" &&
            m.id !== material.id &&
            m.name.trim().replace(/\s+/g, " ").toLowerCase() === normalizedCandidate
        );
        if (duplicate) {
          return NextResponse.json(
            { error: `"${duplicate.name}" already exists in Raw Materials.` },
            { status: 409 }
          );
        }
      }

      let loggedExpense: any = null;
      const shouldLogOpeningExpense =
        channel === "b2b" &&
        isNewMaterial &&
        body.record_expense === true &&
        material.current_stock > 0 &&
        material.cost_per_unit > 0;
      const openingPurchaseAmount = shouldLogOpeningExpense
        ? Math.round(material.current_stock * material.cost_per_unit * 100) / 100
        : 0;

      if (snapshot.source === "relational_tables") {
        const { data, error } = await supa
          .from("channel_inventory_materials")
          .upsert(
            {
              id: material.id,
              business_id: businessId,
              channel,
              name: material.name,
              kind: material.kind,
              unit: material.unit,
              cost_per_unit: material.cost_per_unit,
              current_stock: material.current_stock,
              low_stock_level: material.low_stock_level,
              linked_product_id: material.linked_product_id || null,
              is_active: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "id" }
          )
          .select()
          .maybeSingle();

        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        if (openingPurchaseAmount > 0) {
          loggedExpense = await recordB2BInventoryExpense({
            supa,
            businessId,
            name: `Opening Stock: ${material.name} (${material.current_stock} ${material.unit})`,
            category: material.kind === "packaging" ? "Packaging & Boxes" : "Raw Materials & Supplies",
            amount: openingPurchaseAmount,
            notes: "Auto-logged from B2B Inventory opening stock",
          });
        }
        return NextResponse.json({
          ok: true,
          material: normalizeChannelMaterial(data || material, channel),
          loggedExpense,
        });
      }

      const prevList: ChannelMaterial[] = snapshot.materials || [];
      const exists = prevList.some((m) => m.id === material.id);
      const nextList = exists
        ? prevList.map((m) => (m.id === material.id ? material : m))
        : [material, ...prevList];
      await saveFallbackSection({ materials: nextList });
      if (openingPurchaseAmount > 0) {
        loggedExpense = await recordB2BInventoryExpense({
          supa,
          businessId,
          name: `Opening Stock: ${material.name} (${material.current_stock} ${material.unit})`,
          category: material.kind === "packaging" ? "Packaging & Boxes" : "Raw Materials & Supplies",
          amount: openingPurchaseAmount,
          notes: "Auto-logged from B2B Inventory opening stock",
        });
      }
      return NextResponse.json({ ok: true, material, loggedExpense });
    }

    // 3. Restock a material (adds qty + updates weighted-average unit cost if bill/cost given)
    if (action === "restock_material") {
      const materialId = String(body.material_id || "");
      const target = snapshot.materials.find((m) => m.id === materialId);
      if (!target) {
        return NextResponse.json({ error: "Material not found" }, { status: 404 });
      }

      const addedQty = Number(body.added_qty) || 0;
      const totalBillVal =
        body.total_bill !== undefined && body.total_bill !== null
          ? Number(body.total_bill)
          : undefined;
      const unitCostVal =
        body.unit_cost !== undefined && body.unit_cost !== null
          ? Number(body.unit_cost)
          : undefined;

      const updated = applyMaterialRestock({
        material: target,
        addedQty,
        totalBillPaid: totalBillVal,
        unitCostOverride: unitCostVal,
      });

      await persistUpdatedMaterials({
        supa,
        businessId,
        channel,
        snapshot,
        updatedMaterials: snapshot.materials.map((m) => (m.id === updated.id ? updated : m)),
        changedIds: [updated.id],
        includeCost: true,
      });

      let loggedExpense: any = null;
      if (channel === "b2b" && body.record_expense !== false && addedQty > 0) {
        const purchaseAmount =
          totalBillVal !== undefined && Number.isFinite(totalBillVal) && totalBillVal > 0
            ? totalBillVal
            : addedQty *
              (unitCostVal !== undefined && Number.isFinite(unitCostVal) && unitCostVal > 0
                ? unitCostVal
                : target.cost_per_unit);
        if (purchaseAmount > 0) {
          loggedExpense = await recordB2BInventoryExpense({
            supa,
            businessId,
            name: `Restock: ${updated.name} (+${addedQty} ${updated.unit})`,
            category: updated.kind === "packaging" ? "Packaging & Boxes" : "Raw Materials & Supplies",
            amount: purchaseAmount,
            notes: "Auto-logged from B2B Inventory restock",
          });
        }
      }

      return NextResponse.json({ ok: true, material: updated, loggedExpense });
    }

    // 4. Save per-product inventory setup (none | recipe | ready_stock)
    if (action === "save_product_setup") {
      const productId = String(body.product_id || "").trim();
      if (!productId) {
        return NextResponse.json({ error: "product_id is required" }, { status: 400 });
      }

      const existingRecipe = snapshot.recipes.find((r) => r.product_id === productId);
      const recipe = normalizeChannelRecipe(
        {
          id: existingRecipe?.id || `rec-${channel}-${productId}`,
          business_id: businessId,
          channel,
          product_id: productId,
          tracking_mode: body.tracking_mode,
          batch_yield:
            body.batch_yield !== undefined ? body.batch_yield : existingRecipe?.batch_yield,
          ingredients:
            body.ingredients !== undefined ? body.ingredients : existingRecipe?.ingredients,
          extra_charges:
            body.extra_charges !== undefined ? body.extra_charges : existingRecipe?.extra_charges,
        },
        channel
      );

      if (recipe.tracking_mode === "recipe") {
        const seenMatIds = new Set<string>();
        for (const ing of recipe.ingredients) {
          if (!ing.material_id) continue;
          if (seenMatIds.has(ing.material_id)) {
            return NextResponse.json(
              { error: "Each ingredient can only be added once per recipe." },
              { status: 400 }
            );
          }
          seenMatIds.add(ing.material_id);
        }
      }

      let savedReadyMaterial: ChannelMaterial | null = null;

      if (recipe.tracking_mode === "ready_stock") {
        const existingReady = snapshot.materials.find(
          (m) => m.kind === "ready_item" && m.linked_product_id === productId
        );
        savedReadyMaterial = normalizeChannelMaterial(
          {
            id: existingReady?.id || `ready-${channel}-${productId}`,
            business_id: businessId,
            channel,
            name: String(body.product_name || existingReady?.name || "Ready Product"),
            kind: "ready_item",
            unit: String(body.product_unit || existingReady?.unit || "pcs"),
            cost_per_unit:
              body.ready_cost !== undefined
                ? Number(body.ready_cost)
                : (existingReady?.cost_per_unit ?? 0),
            current_stock:
              body.ready_stock !== undefined
                ? Number(body.ready_stock)
                : (existingReady?.current_stock ?? 0),
            low_stock_level:
              body.ready_low_level !== undefined
                ? Number(body.ready_low_level)
                : (existingReady?.low_stock_level ?? 5),
            linked_product_id: productId,
            is_active: true,
          },
          channel
        );
      }

      if (snapshot.source === "relational_tables") {
        const { error: recErr } = await supa.from("channel_product_recipes").upsert(
          {
            id: recipe.id,
            business_id: businessId,
            channel,
            product_id: recipe.product_id,
            tracking_mode: recipe.tracking_mode,
            batch_yield: recipe.batch_yield,
            ingredients: serializeRecipeIngredients(recipe.ingredients, recipe.extra_charges),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "business_id,channel,product_id" }
        );
        if (recErr) return NextResponse.json({ error: recErr.message }, { status: 500 });

        if (savedReadyMaterial) {
          const { error: matErr } = await supa
            .from("channel_inventory_materials")
            .upsert(
              {
                id: savedReadyMaterial.id,
                business_id: businessId,
                channel,
                name: savedReadyMaterial.name,
                kind: "ready_item",
                unit: savedReadyMaterial.unit,
                cost_per_unit: savedReadyMaterial.cost_per_unit,
                current_stock: savedReadyMaterial.current_stock,
                low_stock_level: savedReadyMaterial.low_stock_level,
                linked_product_id: productId,
                is_active: true,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "id" }
            );
          if (matErr) return NextResponse.json({ error: matErr.message }, { status: 500 });
        } else {
          // Deactivate any previously linked ready_item when switching off ready_stock mode
          await supa
            .from("channel_inventory_materials")
            .update({ is_active: false, updated_at: new Date().toISOString() })
            .eq("business_id", businessId)
            .eq("channel", channel)
            .eq("kind", "ready_item")
            .eq("linked_product_id", productId);
        }

        return NextResponse.json({ ok: true, recipe, readyMaterial: savedReadyMaterial });
      }

      const prevRecipes: ChannelProductRecipe[] = snapshot.recipes || [];
      const nextRecipes = prevRecipes.some((r) => r.product_id === productId)
        ? prevRecipes.map((r) => (r.product_id === productId ? recipe : r))
        : [recipe, ...prevRecipes];

      let nextMaterials: ChannelMaterial[] = snapshot.materials || [];
      if (savedReadyMaterial) {
        const idx = nextMaterials.findIndex((m) => m.id === savedReadyMaterial!.id);
        nextMaterials =
          idx >= 0
            ? nextMaterials.map((m) => (m.id === savedReadyMaterial!.id ? savedReadyMaterial! : m))
            : [savedReadyMaterial, ...nextMaterials];
      } else {
        // Deactivate any orphaned ready_item when switching off ready_stock mode
        nextMaterials = nextMaterials.map((m) =>
          m.kind === "ready_item" && m.linked_product_id === productId
            ? { ...m, is_active: false }
            : m
        );
      }

      await saveFallbackSection({ recipes: nextRecipes, materials: nextMaterials });
      return NextResponse.json({ ok: true, recipe, readyMaterial: savedReadyMaterial });
    }

    // 5. Log Wastage / Spoilage (deducts stock floored at 0 & records rupee loss)
    if (action === "log_waste") {
      const targetType = body.target_type === "product" ? "product" : "material";
      const targetId = String(body.target_id || "");
      const quantity = Math.max(0, Number(body.quantity) || 0);
      if (!targetId || quantity <= 0) {
        return NextResponse.json({ error: "Target and positive quantity are required" }, { status: 400 });
      }

      const products = await loadChannelProductsForInventory(
        supa,
        businessId,
        channel,
        snapshot.enabledModules
      );

      const { updatedMaterials, costLoss, unit, targetName } = computeWasteDeductions({
        materials: snapshot.materials,
        recipes: snapshot.recipes,
        products,
        targetType,
        targetId,
        quantity,
      });

      const wasteEntry: ChannelWasteLog = {
        id: `waste-${channel}-${Date.now()}`,
        business_id: businessId,
        channel,
        date: String(body.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        target_type: targetType,
        target_id: targetId,
        target_name: targetName,
        quantity,
        unit,
        cost_loss: costLoss,
        reason: String(body.reason || "Expired").trim() || "Expired",
        notes: String(body.notes || "").trim(),
        created_at: new Date().toISOString(),
      };

      const changedIds = updatedMaterials
        .filter((m, idx) => m.current_stock !== snapshot.materials[idx]?.current_stock)
        .map((m) => m.id);

      if (snapshot.source === "relational_tables") {
        await persistUpdatedMaterials({
          supa,
          businessId,
          channel,
          snapshot,
          updatedMaterials,
          changedIds,
        });
        const { error: wErr } = await supa.from("channel_waste_logs").insert(wasteEntry);
        if (wErr) return NextResponse.json({ error: wErr.message }, { status: 500 });
        return NextResponse.json({ ok: true, wasteLog: wasteEntry });
      }

      const prevWaste: ChannelWasteLog[] = snapshot.wasteLogs || [];
      const updatedMap = new Map(updatedMaterials.map((m) => [m.id, m]));
      const rawMats: any[] = snapshot.materials || [];
      await saveFallbackSection({
        materials: rawMats.map((m: any) => updatedMap.get(m.id) || m),
        wasteLogs: [wasteEntry, ...prevWaste],
      });
      return NextResponse.json({ ok: true, wasteLog: wasteEntry });
    }

    return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
  } catch (err: any) {
    console.error("POST /api/channel-inventory error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requiredPermission: "inventory:write" });
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user, supa } = auth;
    const { searchParams } = new URL(req.url);
    const channel = parseChannel(searchParams.get("channel"));
    const kind = searchParams.get("kind"); // "material" | "waste"
    const id = searchParams.get("id");

    if (!id || (kind !== "material" && kind !== "waste")) {
      return NextResponse.json({ error: "kind ('material'|'waste') and id are required" }, { status: 400 });
    }

    const businessId = user.businessId;
    const snapshot = await loadChannelInventorySnapshot(supa, businessId, channel, true);
    const fallbackKey = getChannelInventoryFallbackKey(channel);

    if (snapshot.source === "relational_tables") {
      if (kind === "material") {
        const { error } = await supa
          .from("channel_inventory_materials")
          .update({ is_active: false, updated_at: new Date().toISOString() })
          .eq("id", id)
          .eq("business_id", businessId)
          .eq("channel", channel);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      } else {
        const { error } = await supa
          .from("channel_waste_logs")
          .delete()
          .eq("id", id)
          .eq("business_id", businessId)
          .eq("channel", channel);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true });
    }

    const prev =
      (await readPrivateStoreKey<any>(
        supa,
        businessId,
        fallbackKey,
        snapshot.enabledModules[fallbackKey]
      )) || {
        materials: snapshot.materials,
        recipes: snapshot.recipes,
        wasteLogs: snapshot.wasteLogs,
      };
    const nextPatch =
      kind === "material"
        ? {
            materials: (prev.materials || snapshot.materials || []).map((m: any) =>
              m.id === id ? { ...m, is_active: false } : m
            ),
          }
        : {
            wasteLogs: (prev.wasteLogs || snapshot.wasteLogs || []).filter((w: any) => w.id !== id),
          };

    const nextBlob = {
      ...prev,
      ...nextPatch,
      updatedAt: new Date().toISOString(),
    };

    const { error: privateErr } = await supa.from("business_private_store").upsert(
      {
        business_id: businessId,
        key: fallbackKey,
        data: nextBlob,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,key" }
    );

    if (privateErr) {
      const { error } = await supa
        .from("businesses")
        .update({
          enabled_modules: {
            ...snapshot.enabledModules,
            [fallbackKey]: nextBlob,
          },
        })
        .eq("id", businessId);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error("DELETE /api/channel-inventory error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
