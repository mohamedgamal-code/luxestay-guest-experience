import { z } from "zod";
import { diffIsoDays } from "./calendarUtils.ts";

export const PILLOW_PREFERENCES = [
  "",
  "feather",
  "hypoallergenic",
  "firm",
  "soft",
] as const;

export type PillowPreference = (typeof PILLOW_PREFERENCES)[number];

export const WELCOME_BEVERAGES = [
  "",
  "wuyi_oolong",
  "okanagan_white",
  "sparkling_water",
  "none",
] as const;

export type WelcomeBeverage = (typeof WELCOME_BEVERAGES)[number];

export const PILLOW_LABELS: Record<string, string> = {
  feather: "Down & Feather Pillows",
  hypoallergenic: "Hypoallergenic Pillows",
  firm: "Firm Support Pillows",
  soft: "Plush Soft Pillows",
};

export const BEVERAGE_LABELS: Record<string, string> = {
  wuyi_oolong: "Wuyi Oolong Tea Service",
  okanagan_white: "Okanagan White Wine",
  sparkling_water: "Chilled Sparkling Water",
  none: "No Welcome Beverage",
};

export const PreArrivalCheckInSchema = z.object({
  bookingId: z.string().min(1),
  guestToken: z.string().optional(),
  estimatedArrivalTime: z.string().trim().max(40).optional().default(""),
  valetVehiclePlate: z
    .string()
    .trim()
    .max(20, "License plate must be 20 characters or fewer.")
    .transform((val) => val.toUpperCase())
    .optional()
    .default(""),
  pillowPreference: z.enum(PILLOW_PREFERENCES).optional().default(""),
  welcomeBeverage: z.enum(WELCOME_BEVERAGES).optional().default(""),
  houseRulesAccepted: z.literal(true, {
    message: "Please accept the property house rules to complete pre-check-in.",
  }),
  preCheckinNotes: z.string().trim().max(400).optional().default(""),
});

export type PreArrivalCheckInInput = z.infer<typeof PreArrivalCheckInSchema>;

/**
 * Builds concise human-readable prep chips for housekeeping & front-desk views.
 */
export function formatPreCheckinChips(params: {
  pillowPreference?: string | null;
  welcomeBeverage?: string | null;
  valetVehiclePlate?: string | null;
}): string[] {
  const chips: string[] = [];
  const pillow = params.pillowPreference?.trim() || "";
  const beverage = params.welcomeBeverage?.trim() || "";
  const plate = params.valetVehiclePlate?.trim().toUpperCase() || "";

  if (pillow && PILLOW_LABELS[pillow]) {
    chips.push(PILLOW_LABELS[pillow]);
  }
  if (beverage && BEVERAGE_LABELS[beverage] && beverage !== "none") {
    chips.push(BEVERAGE_LABELS[beverage]);
  }
  if (plate) {
    chips.push(`Valet: ${plate}`);
  }
  return chips;
}

/**
 * Determines whether a booking should receive the automated T-48h pre-arrival
 * check-in reminder email today (1–2 calendar days before check-in).
 */
export function isBookingEligibleForPreArrivalCron(params: {
  status: string;
  checkIn: string;
  todayStr: string;
  preArrivalEmailSentAt?: string | null;
}): boolean {
  if (params.status !== "confirmed") return false;
  if (params.preArrivalEmailSentAt) return false;
  const daysUntil = diffIsoDays(params.todayStr, params.checkIn);
  return daysUntil >= 1 && daysUntil <= 2;
}
