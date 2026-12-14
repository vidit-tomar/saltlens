export const SUPPLY_UNITS = 30;

export interface PriceMultiplierBadge {
  label: string;
  kind: 'multiplier' | 'percent' | 'similar';
  ratio: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function compute30DayPrice(unitPriceInr: number): number {
  return round2(unitPriceInr * SUPPLY_UNITS);
}

export function formatInrAmount(amount: number): string {
  const rounded = round2(amount);
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.005;
  return rounded.toLocaleString('en-IN', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  });
}

/**
 * Compute "Nx cheaper" multiplier badge from 30-tab prescribed vs. alternative cost.
 * Drops trailing ".0" (e.g. 5x cheaper, 2.5x cheaper) and falls back to % cheaper or Similar price below 1.2x.
 */
export function formatCheaperMultiplier(
  prescribed30: number | null,
  alternative30: number,
  labels: {
    cheaperSuffix: string;
    similarPrice: string;
  },
): PriceMultiplierBadge | null {
  if (prescribed30 === null || prescribed30 <= 0 || alternative30 <= 0) {
    return null;
  }

  const ratio = prescribed30 / alternative30;
  if (ratio >= 1.2) {
    const rounded = Math.round(ratio * 10) / 10;
    const formatted = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    return {
      label: `${formatted}x ${labels.cheaperSuffix}`,
      kind: 'multiplier',
      ratio,
    };
  }

  if (ratio > 1.02) {
    const pct = Math.max(1, Math.round(((prescribed30 - alternative30) / prescribed30) * 100));
    return {
      label: `${pct}% ${labels.cheaperSuffix}`,
      kind: 'percent',
      ratio,
    };
  }

  if (alternative30 <= prescribed30 * 1.05) {
    return {
      label: labels.similarPrice,
      kind: 'similar',
      ratio,
    };
  }

  return null;
}
