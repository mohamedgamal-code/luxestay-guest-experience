import { z } from "zod";

export interface SuiteReviewRecord {
  id: string;
  room_id: string;
  room_name?: string;
  booking_id: string | null;
  guest_name: string;
  guest_location: string;
  rating: number;
  title: string;
  comment: string;
  stay_date: string;
  is_verified: boolean;
  is_published: boolean;
  owner_reply: string;
  owner_replied_at: string | null;
  created_at: string;
}

export interface SuiteReviewSummary {
  averageRating: number;
  reviewCount: number;
}

export const CreateSuiteReviewSchema = z.object({
  bookingId: z.string().min(1, "Booking reference is required."),
  guestToken: z.string().optional(),
  guestName: z.string().trim().min(2).max(80).optional(),
  guestLocation: z.string().trim().max(80).optional().default(""),
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().trim().min(3, "Please add a brief headline.").max(120),
  comment: z
    .string()
    .trim()
    .min(15, "Please share at least a sentence about your stay.")
    .max(1500),
});
