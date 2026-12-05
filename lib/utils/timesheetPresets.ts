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

export interface Slot1PresetResult {
    reason: string;
    amount: number;
    label: string;
    isDynamic: boolean;
}

export const FIXED_PRESETS: Record<AdjustmentKind, FixedPresetOption[]> = {
    deduction: [
        { label: "Late ₹100", reason: "Late arrival", amount: 100 },
        { label: "Advance", reason: "Advance", amount: 500 },
        { label: "Shortage ₹100", reason: "Shortage", amount: 100 },
    ],
    addition: [
        { label: "Bonus ₹500", reason: "Bonus", amount: 500 },
        { label: "Tip ₹100", reason: "Tip / Incentive", amount: 100 },
        { label: "Extra Shift ₹300", reason: "Extra Shift", amount: 300 },
    ],
};

export const DEFAULT_SLOT1_PRESET: Record<AdjustmentKind, { reason: string; amount: number }> = {
    deduction: { reason: "Late arrival", amount: 50 },
    addition: { reason: "Special allowance", amount: 200 },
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

export function resolveSlot1Preset({
    adjustmentKind,
    adjReason,
    adjAmount,
    presetHistory = [],
    latestPresetByKind,
}: {
    adjustmentKind: AdjustmentKind;
    adjReason: string;
    adjAmount: string;
    presetHistory?: AdjustmentPresetItem[];
    latestPresetByKind?: Partial<Record<AdjustmentKind, { reason: string; amount: number }>>;
}): Slot1PresetResult {
    const fixedSlots = FIXED_PRESETS[adjustmentKind];
    const isFixedSlot = (reason: string, amount: number) =>
        fixedSlots.some(
            (f) => f.reason.toLowerCase() === reason.toLowerCase() && f.amount === amount
        );

    const parsed = parseReasonAndAmount(adjReason, adjAmount);
    const kindHistory = presetHistory.filter((p) => p.kind === adjustmentKind);

    if (parsed.reason || parsed.amount !== null) {
        const matched = parsed.reason
            ? kindHistory.find(
                  (p) =>
                      p.reason.toLowerCase().includes(parsed.reason.toLowerCase()) &&
                      !isFixedSlot(p.reason, p.amount)
              )
            : undefined;

        if (parsed.amount !== null) {
            const reasonLabel = parsed.reason || matched?.reason || DEFAULT_SLOT1_PRESET[adjustmentKind].reason;
            return {
                reason: reasonLabel,
                amount: parsed.amount,
                label: `${reasonLabel} ₹${parsed.amount}`,
                isDynamic: true,
            };
        }

        if (matched) {
            return {
                reason: matched.reason,
                amount: matched.amount,
                label: `${matched.reason} ₹${matched.amount}`,
                isDynamic: true,
            };
        }

        return {
            reason: parsed.reason,
            amount: 0,
            label: parsed.reason,
            isDynamic: true,
        };
    }

    const latest = latestPresetByKind?.[adjustmentKind];
    if (latest && !isFixedSlot(latest.reason, latest.amount)) {
        return {
            reason: latest.reason,
            amount: latest.amount,
            label: `${latest.reason} ₹${latest.amount}`,
            isDynamic: false,
        };
    }

    const topUsed = kindHistory.find((p) => !isFixedSlot(p.reason, p.amount));
    if (topUsed) {
        return {
            reason: topUsed.reason,
            amount: topUsed.amount,
            label: `${topUsed.reason} ₹${topUsed.amount}`,
            isDynamic: false,
        };
    }

    const fallback = DEFAULT_SLOT1_PRESET[adjustmentKind];
    const shortLabel =
        fallback.reason === "Late arrival"
            ? "Late"
            : fallback.reason === "Special allowance"
              ? "Allowance"
              : fallback.reason;
    return {
        reason: fallback.reason,
        amount: fallback.amount,
        label: `${shortLabel} ₹${fallback.amount}`,
        isDynamic: false,
    };
}
