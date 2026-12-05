"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useTenant } from "@/lib/context/TenantContext";
import { useToast } from "@/components/ui/Toast";
import {
  useB2CWorkspace,
  useSaveB2CProductMutation,
  useDeleteB2CProductMutation,
} from "@/lib/hooks/useB2CData";
import { useChannelInventory } from "@/lib/hooks/useChannelInventory";
import { resolveProductInventoryMetrics } from "@/lib/services/channelInventoryEngine";
import {
  resolveB2CContainerLabel,
  type B2CProduct,
} from "@/lib/services/b2cEngine";
import { Plus, RotateCcw, Edit3, Trash2, X, Loader2, Package, Boxes } from "lucide-react";

export default function B2CProductsPage() {
  const { business, isModuleEnabled } = useTenant();
  const { toast } = useToast();
  const bizId = business?.id || "default";
  const sym = business?.currency_symbol || "₹";

  const { data: workspace } = useB2CWorkspace(bizId);
  const { data: invData } = useChannelInventory(bizId, "b2c");
  const isInventoryOn = Boolean(
    invData?.enabled ?? (isModuleEnabled ? isModuleEnabled("b2c_inventory_enabled") : false)
  );
  const saveProduct = useSaveB2CProductMutation(bizId);
  const deleteProduct = useDeleteB2CProductMutation(bizId);

  const products = workspace?.products || [];
  const defaultContainerLabel = resolveB2CContainerLabel(products, workspace?.vendorPreset);

  const [isOpen, setIsOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [unit, setUnit] = useState("Can");
  const [isReturnable, setIsReturnable] = useState(true);
  const [containerLabel, setContainerLabel] = useState("Can");

  const openNew = () => {
    setEditingId(null);
    setName("");
    setPrice("");
    setCost("");
    setUnit(defaultContainerLabel);
    setIsReturnable(true);
    setContainerLabel(defaultContainerLabel);
    setIsOpen(true);
  };

  const openEdit = (p: B2CProduct) => {
    setEditingId(p.id);
    setName(p.name);
    setPrice(String(p.selling_price));
    setCost(String(p.making_cost || ""));
    setUnit(p.unit);
    setIsReturnable(Boolean(p.b2c_meta?.is_returnable_container));
    setContainerLabel(p.b2c_meta?.container_label || p.unit);
    setIsOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await saveProduct.mutateAsync({
        id: editingId || undefined,
        name: name.trim(),
        category: isReturnable ? "Returnable" : "Daily Items",
        selling_price: Math.max(0, Number(price) || 0),
        making_cost: Math.max(0, Number(cost) || 0),
        unit: unit.trim() || "Unit",
        is_active: true,
        b2c_meta: {
          is_returnable_container: isReturnable,
          container_label: containerLabel.trim() || unit.trim() || "Can",
          default_deposit: 0,
        },
      });
      toast({ title: editingId ? "Item Updated" : "Item Added", variant: "success" });
      setIsOpen(false);
    } catch (err: any) {
      toast({ title: "Save failed", description: err?.message, variant: "error" });
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black text-[#0F172A]">Products &amp; Rates</h1>
          <p className="text-xs text-[#64748B]">
            Set simple prices and choose which items need empty container tracking.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Link
            href="/b2c/inventory"
            className="h-11 px-3.5 rounded-xl bg-white border border-blue-200 hover:bg-blue-50 text-[#2563EB] text-xs font-black inline-flex items-center gap-1.5 shadow-2xs shrink-0"
          >
            <Boxes size={15} />
            <span className="hidden sm:inline">Inventory &amp; Recipes</span>
            <span className="sm:hidden">Inventory</span>
          </Link>
          <button
            type="button"
            onClick={openNew}
            className="h-11 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-black inline-flex items-center gap-1.5 shadow-xs cursor-pointer shrink-0"
          >
            <Plus size={16} />
            <span>Add Item</span>
          </button>
        </div>
      </div>

      {/* Empty State */}
      {products.length === 0 && (
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] text-[#2563EB] mx-auto flex items-center justify-center">
            <Package size={22} />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-black text-[#0F172A]">No items added yet</h2>
            <p className="text-xs text-[#64748B] max-w-xs mx-auto">
              Tap Add Item to add your products, prices, and empty container tracking.
            </p>
          </div>
          <button
            type="button"
            onClick={openNew}
            className="h-11 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-black inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus size={16} />
            <span>Add Item</span>
          </button>
        </div>
      )}

      {/* Item Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {products.map((p) => (
          <div
            key={p.id}
            className="bg-white rounded-2xl border border-[#E2E8F0] p-3.5 flex items-center justify-between gap-3 shadow-2xs"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-sm font-black text-[#0F172A] truncate">{p.name}</h3>
                {p.b2c_meta?.is_returnable_container && (
                  <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#2563EB] border border-blue-200 text-[10px] font-extrabold inline-flex items-center gap-1">
                    <RotateCcw size={10} />
                    Tracks Empty {p.b2c_meta.container_label}
                  </span>
                )}
              </div>
              <div className="text-xs text-[#64748B] mt-1 flex items-center gap-2 flex-wrap">
                <span className="font-black text-[#2563EB] text-sm">
                  {sym}
                  {p.selling_price}
                </span>
                <span>per {p.unit}</span>
                {(() => {
                  if (isInventoryOn) {
                    const metrics = resolveProductInventoryMetrics({
                      inventoryEnabled: true,
                      product: p,
                      materials: invData?.materials || [],
                      recipes: invData?.recipes || [],
                    });
                    if (metrics.trackingMode !== "none") {
                      return (
                        <span className="text-blue-700 font-bold">
                          · {metrics.trackingMode === "recipe" ? `Recipe Cost ${sym}${metrics.effectiveCost}` : `Stock: ${metrics.availableUnits ?? 0}`}
                        </span>
                      );
                    }
                  }
                  return p.making_cost > 0 ? (
                    <span className="text-slate-400">
                      · Cost {sym}
                      {p.making_cost}
                    </span>
                  ) : null;
                })()}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => openEdit(p)}
                className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer"
                aria-label={`Edit ${p.name}`}
              >
                <Edit3 size={15} />
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm(`Delete ${p.name}?`)) return;
                  try {
                    await deleteProduct.mutateAsync(p.id);
                    toast({ title: "Item Deleted", variant: "info" });
                  } catch (err: any) {
                    toast({ title: "Delete failed", description: err?.message, variant: "error" });
                  }
                }}
                className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center cursor-pointer"
                aria-label={`Delete ${p.name}`}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Add / Edit Item Sheet */}
      {isOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSave}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[90vh] overflow-y-auto space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-[#0F172A]">
                {editingId ? "Edit Item" : "Add New Item"}
              </h2>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close item modal"
                className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div>
              <label htmlFor="b2c-prod-name" className="text-xs font-bold text-slate-700 block mb-1">
                Item Name *
              </label>
              <input
                id="b2c-prod-name"
                name="productName"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., 20L Water Can or Veg Lunch Tiffin"
                className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="b2c-prod-price" className="text-xs font-bold text-slate-700 block mb-1">
                  Price ({sym}) *
                </label>
                <input
                  id="b2c-prod-price"
                  name="sellingPrice"
                  type="number"
                  required
                  min={0}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="40"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-black focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="b2c-prod-cost" className="text-xs font-bold text-slate-700 block mb-1">
                  Cost ({sym})
                </label>
                <input
                  id="b2c-prod-cost"
                  name="makingCost"
                  type="number"
                  min={0}
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                  placeholder="15"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="b2c-prod-unit" className="text-xs font-bold text-slate-700 block mb-1">
                  Unit
                </label>
                <input
                  id="b2c-prod-unit"
                  name="unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="Can / Box"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <label
              htmlFor="b2c-prod-returnable"
              className="flex items-start gap-3 p-3 rounded-2xl border border-blue-200 bg-blue-50/50 cursor-pointer"
            >
              <input
                id="b2c-prod-returnable"
                name="isReturnable"
                type="checkbox"
                checked={isReturnable}
                onChange={(e) => setIsReturnable(e.target.checked)}
                className="w-5 h-5 mt-0.5 rounded text-[#2563EB]"
              />
              <div>
                <div className="text-xs font-black text-[#1E3A8A]">
                  Track Empty Container Return?
                </div>
                <p className="text-[11px] text-[#2563EB]">
                  Turn ON for 20L Water Cans, Steel Tiffin Boxes, or Milk Bottles.
                </p>
              </div>
            </label>

            {isReturnable && (
              <div>
                <label
                  htmlFor="b2c-prod-container-label"
                  className="text-xs font-bold text-slate-700 block mb-1"
                >
                  Container Name (Can / Tiffin / Bottle)
                </label>
                <input
                  id="b2c-prod-container-label"
                  name="containerLabel"
                  value={containerLabel}
                  onChange={(e) => setContainerLabel(e.target.value)}
                  placeholder="Can"
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={saveProduct.isPending}
              className="w-full h-12 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-black text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {saveProduct.isPending ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <span>Save Item</span>
              )}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
