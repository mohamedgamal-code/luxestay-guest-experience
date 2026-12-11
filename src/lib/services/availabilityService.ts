import "server-only";

import { createAdminClient } from "@/utils/supabase/admin";
import { expireStaleBookingHolds } from "@/lib/services/bookingLedger";
import {
  ACTIVE_OCCUPANCY_STATUSES,
  type BlockedDateRange,
  type RoomBlockType,
} from "@/lib/types/pms";
import {
  buildBlockedDateRanges,
  findAvailabilityConflict,
  formatConflictMessage,
  type RawBookingRange,
  type RawRoomBlockRange,
} from "@/lib/services/availabilityUtils";

/**
 * Fetches all active blocked ranges (occupancy bookings + independent room_blocks)
 * for a single suite from `fromDate` (default today UTC) onward.
 */
export async function getSuiteBlockedRanges(params: {
  roomId: string;
  fromDate?: string;
  toDate?: string;
  excludeBookingId?: string;
  ignoreChannelConnectionId?: string | null;
  skipExpireHolds?: boolean;
}): Promise<BlockedDateRange[]> {
  if (!params.skipExpireHolds) {
    await expireStaleBookingHolds({ minIntervalMs: 30_000 });
  }

  const admin = createAdminClient();
  const fromIso = params.fromDate ?? new Date().toISOString().slice(0, 10);

  let bookingsQuery = admin
    .from("bookings")
    .select("id, check_in, check_out, status")
    .eq("room_id", params.roomId)
    .in("status", [...ACTIVE_OCCUPANCY_STATUSES])
    .gte("check_out", fromIso);

  let blocksQuery = admin
    .from("room_blocks")
    .select("id, start_date, end_date, block_type, reason, channel_connection_id")
    .eq("room_id", params.roomId)
    .gte("end_date", fromIso);

  if (params.toDate) {
    bookingsQuery = bookingsQuery.lte("check_in", params.toDate);
    blocksQuery = blocksQuery.lte("start_date", params.toDate);
  }

  const [bookingsRes, blocksRes] = await Promise.all([
    bookingsQuery,
    blocksQuery,
  ]);

  // Gracefully tolerate pre-migration DBs where room_blocks table hasn't been created yet
  const bookings = ((bookingsRes.data ?? []) as RawBookingRange[]).filter(
    (b) => !params.excludeBookingId || b.id !== params.excludeBookingId
  );
  const roomBlocks = blocksRes.error
    ? []
    : ((blocksRes.data ?? []) as Array<{
        id: string;
        start_date: string;
        end_date: string;
        block_type: RoomBlockType;
        reason?: string | null;
        channel_connection_id?: string | null;
      }> as RawRoomBlockRange[]);

  return buildBlockedDateRanges({
    bookings,
    roomBlocks,
    ignoreChannelConnectionId: params.ignoreChannelConnectionId,
  });
}

/**
 * Checks whether a suite is free for the half-open stay [checkIn, checkOut),
 * accounting for active bookings (`confirmed`, `pending_payment`, `checked_in`)
 * and independent `room_blocks` (`maintenance`, `owner_hold`, `renovation`, `ota_sync`).
 */
export async function checkSuiteAvailability(params: {
  roomId: string;
  checkIn: string;
  checkOut: string;
  excludeBookingId?: string;
  ignoreChannelConnectionId?: string | null;
  skipExpireHolds?: boolean;
}): Promise<{
  available: boolean;
  conflict: BlockedDateRange | null;
  conflictMessage: string | null;
  blockedRanges: BlockedDateRange[];
}> {
  const blockedRanges = await getSuiteBlockedRanges({
    roomId: params.roomId,
    fromDate: params.checkIn,
    excludeBookingId: params.excludeBookingId,
    ignoreChannelConnectionId: params.ignoreChannelConnectionId,
    skipExpireHolds: params.skipExpireHolds,
  });

  const conflict = findAvailabilityConflict(
    params.checkIn,
    params.checkOut,
    blockedRanges
  );

  return {
    available: conflict === null,
    conflict,
    conflictMessage: conflict ? formatConflictMessage(conflict) : null,
    blockedRanges,
  };
}
