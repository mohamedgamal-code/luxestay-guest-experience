/**
 * A review only earns the "verified stay" badge once the stay is complete.
 * Reviews may be submitted from check-in onward (in-stay feedback), but a
 * mid-stay review is not yet a verified completed stay.
 */
export function isVerifiedStayReview(
  bookingStatus: string | null | undefined
): boolean {
  return bookingStatus === "checked_out";
}
