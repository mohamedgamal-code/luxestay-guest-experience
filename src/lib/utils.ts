import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "display-lg",
            "display-lg-mobile",
            "display-md",
            "display-md-mobile",
            "headline-lg",
            "headline-md",
            "title-lg",
            "title-md",
            "body-lg",
            "body-md",
            "body-sm",
            "label-lg",
            "label-md",
            "label-sm",
          ],
        },
      ],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatCurrency(
  cents: number,
  currency: string = "CAD",
  locale: string = "en-CA"
): string {
  const safeCents = Number.isFinite(cents) ? cents : 0
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeCents / 100)
}

export function formatDollars(
  dollars: number,
  currency: string = "CAD",
  locale: string = "en-CA"
): string {
  return formatCurrency(Math.round((Number(dollars) || 0) * 100), currency, locale)
}
