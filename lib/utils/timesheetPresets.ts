export type AdjustmentKind = 'deduction' | 'addition';

export interface AdjustmentPresetItem {
    reason: string;
    amount: number;
    kind: AdjustmentKind;
    count: number;
    lastDate: string;
}

export interface FixedPresetOption {
    label: string;
    reason: string;
    amount: number;
}

export interface PresetTile {
    reason: string;
    amount: number;
    label: string;
    isDynamic: boolean;
}

export const DEFAULT_PRESETS: Record<AdjustmentKind, FixedPresetOption[]> = {
    deduction: [
        { label: "Late ₹50", reason: "Late arrival", amount: 50 },
        { label: "Late ₹100", reason: "Late arrival", amount: 100 },
        { label: "Advance", reason: "Advance", amount: 500 },
    ],
    addition: [
        { label: "Allowance ₹200", reason: "Special allowance", amount: 200 },
        { label: "Bonus ₹500", reason: "Bonus", amount: 500 },
        { label: "Tip ₹100", reason: "Tip / Incentive", amount: 100 },
    ],
};

const IGNORED_SYSTEM_REASONS = new Set([
    'leave',
    'leave deduction',
    'half day',
    'weekly off',
]);

export function parseReasonAndAmount(rawReason: string, rawAmount: string): { reason: string; amount: number | null } {
    const trimmed = rawReason.trim();
    const explicitAmt = rawAmount.trim() !== "" && Number(rawAmount) > 0 ? Number(rawAmount) : null;
    if (explicitAmt !== null) {
        return { reason: trimmed, amount: explicitAmt };
    }
    const inlineMatch = trimmed.match(/^(.+?)\s+(\d+(?:\.\d+)?)$/);
    if (inlineMatch) {
        const amt = Number(inlineMatch[2]);
        if (amt > 0) {
            return { reason: inlineMatch[1].trim(), amount: amt };
        }
    }
    return { reason: trimmed, amount: null };
}

export function rankAdjustmentPresets(
    entries: Array<{
        reason?: string | null;
        amount_cents?: number | null;
        kind?: string | null;
        entry_date?: string | null;
    }>
): AdjustmentPresetItem[] {
    const presetMap = new Map<string, AdjustmentPresetItem>();

    for (const entry of entries) {
        const reason = (entry.reason || '').trim();
        if (!reason || IGNORED_SYSTEM_REASONS.has(reason.toLowerCase())) continue;

        const amount = Math.round((entry.amount_cents || 0) / 100);
        if (amount <= 0) continue;

        const kind: AdjustmentKind = entry.kind === 'addition' ? 'addition' : 'deduction';
        const entryDate = entry.entry_date || '';
        const key = `${kind}::${reason.toLowerCase()}::${amount}`;
        const existing = presetMap.get(key);

        if (existing) {
            existing.count += 1;
            if (entryDate > existing.lastDate) existing.lastDate = entryDate;
        } else {
            presetMap.set(key, {
                reason,
                amount,
                kind,
                count: 1,
                lastDate: entryDate,
            });
        }
    }

    return Array.from(presetMap.values()).sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return b.lastDate.localeCompare(a.lastDate);
    });
}

export function upsertRankedPreset(
    prev: AdjustmentPresetItem[],
    entry: { reason: string; amount: number; kind: AdjustmentKind; dateKey: string }
): AdjustmentPresetItem[] {
    const next = [...prev];
    const idx = next.findIndex(
        (p) =>
            p.kind === entry.kind &&
            p.reason.toLowerCase() === entry.reason.trim().toLowerCase() &&
            p.amount === entry.amount
    );
    if (idx >= 0) {
        next[idx] = { ...next[idx], count: next[idx].count + 1, lastDate: entry.dateKey };
    } else {
        next.unshift({
            reason: entry.reason.trim(),
            amount: entry.amount,
            kind: entry.kind,
            count: 1,
            lastDate: entry.dateKey,
        });
    }
    return next.sort((a, b) => (b.count !== a.count ? b.count - a.count : b.lastDate.localeCompare(a.lastDate)));
}

export function resolvePresetTiles({
    adjustmentKind,
    adjReason,
    adjAmount,
    presetHistory = [],
    latestPresetByKind,
    maxTiles = 3,
}: {
    adjustmentKind: AdjustmentKind;
    adjReason: string;
    adjAmount: string;
    presetHistory?: AdjustmentPresetItem[];
    latestPresetByKind?: Partial<Record<AdjustmentKind, { reason: string; amount: number }>>;
    maxTiles?: number;
}): PresetTile[] {
    const tiles: PresetTile[] = [];
    const seen = new Set<string>();

    const addTile = (tile: PresetTile) => {
        if (tiles.length >= maxTiles) return;
        const cleanReason = tile.reason.trim();
        if (!cleanReason) return;
        const key = `${cleanReason.toLowerCase()}::${tile.amount}`;
        if (seen.has(key)) return;
        seen.add(key);
        tiles.push({ ...tile, reason: cleanReason });
    };

    const parsed = parseReasonAndAmount(adjReason, adjAmount);
    const kindHistory = presetHistory.filter((p) => p.kind === adjustmentKind);
    const defaults = DEFAULT_PRESETS[adjustmentKind];

    if (parsed.reason || parsed.amount !== null) {
        const matched = parsed.reason
            ? kindHistory.filter((p) =>
                  p.reason.toLowerCase().includes(parsed.reason.toLowerCase())
              )
            : [];

        if (parsed.amount !== null) {
            const reasonLabel =
                parsed.reason || matched[0]?.reason || defaults[0].reason;
            addTile({
                reason: reasonLabel,
                amount: parsed.amount,
                label: `${reasonLabel} ₹${parsed.amount}`,
                isDynamic: true,
            });
            for (const m of matched) {
                addTile({
                    reason: m.reason,
                    amount: m.amount,
                    label: `${m.reason} ₹${m.amount}`,
                    isDynamic: false,
                });
            }
        } else if (matched.length > 0) {
            matched.forEach((m, idx) => {
                addTile({
                    reason: m.reason,
                    amount: m.amount,
                    label: `${m.reason} ₹${m.amount}`,
                    isDynamic: idx === 0,
                });
            });
        } else {
            addTile({
                reason: parsed.reason,
                amount: 0,
                label: parsed.reason,
                isDynamic: true,
            });
        }
    } else {
        const latest = latestPresetByKind?.[adjustmentKind];
        if (latest) {
            addTile({
                reason: latest.reason,
                amount: latest.amount,
                label: `${latest.reason} ₹${latest.amount}`,
                isDynamic: false,
            });
        }
    }

    for (const h of kindHistory) {
        addTile({
            reason: h.reason,
            amount: h.amount,
            label: `${h.reason} ₹${h.amount}`,
            isDynamic: false,
        });
    }

    for (const d of defaults) {
        addTile({
            reason: d.reason,
            amount: d.amount,
            label: d.label,
            isDynamic: false,
        });
    }

    return tiles;
}
