export interface ShippingOption {
  id: 'STANDARD' | 'EXPRESS' | 'SAME_DAY' | 'PICKUP';
  label: string;
  description: string;
  priceKobo: number;
}

export const SHIPPING_OPTIONS: readonly ShippingOption[] = [
  {
    id: 'STANDARD',
    label: 'Standard delivery',
    description: 'Delivered within 2–3 business days',
    priceKobo: 250_000,
  },
  {
    id: 'EXPRESS',
    label: 'Express delivery',
    description: 'Next business day delivery',
    priceKobo: 500_000,
  },
  {
    id: 'SAME_DAY',
    label: 'Same-day Lagos dispatch',
    description: 'For orders placed before 2:00 PM within Lagos',
    priceKobo: 750_000,
  },
  {
    id: 'PICKUP',
    label: 'Office pickup',
    description: 'Collect your order directly from our office',
    priceKobo: 0,
  },
] as const;

export const SHIPPING_OPTION_IDS = SHIPPING_OPTIONS.map((o) => o.id);

export function getShippingOption(
  id?: string | null,
): ShippingOption | undefined {
  if (!id) return undefined;
  return SHIPPING_OPTIONS.find((o) => o.id === id);
}
