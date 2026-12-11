/** @format */
"use client";

import { useState } from "react";
import { cancelBooking } from "@/lib/services/bookingAction";
import { formatCurrency } from "@/lib/utils";
import { toast } from "sonner";
import { XCircle, Loader2, AlertTriangle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

interface CancelButtonProps {
  bookingId: string;
  currency?: string;
  isFreeWindow?: boolean;
  freeCancellationHours?: number;
  estimatedRefundCents?: number;
  retainedDepositCents?: number;
}

export default function CancelBookingButton({
  bookingId,
  currency = "CAD",
  isFreeWindow = true,
  freeCancellationHours = 24,
  estimatedRefundCents = 0,
  retainedDepositCents = 0,
}: CancelButtonProps) {
  const [isCancelling, setIsCancelling] = useState(false);

  const handleCancel = async () => {
    try {
      setIsCancelling(true);
      const result = await cancelBooking(bookingId);

      if (result.success) {
        const refunded = Number(result.refundedCents || 0);
        toast.success("Reservation Cancelled", {
          description:
            refunded > 0
              ? `A refund of ${formatCurrency(refunded, result.currency || currency)} has been initiated via Square.`
              : "Your reservation has been cancelled.",
        });
      } else {
        toast.error("Cancellation Failed", {
          description: result.error,
        });
      }
    } catch {
      toast.error("Unexpected Error", {
        description: "Please try again later or contact support.",
      });
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button
          disabled={isCancelling}
          className="inline-flex items-center justify-center gap-1.5 text-on-error-container bg-error-container/40 hover:bg-error-container px-4 py-2 rounded-full transition-colors font-label text-[10px] uppercase border border-error/30 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isCancelling ? (
            <Loader2 size={13} className="animate-spin text-error" />
          ) : (
            <XCircle size={13} className="text-error" />
          )}
          {isCancelling ? "Processing..." : "Cancel Stay"}
        </button>
      </AlertDialogTrigger>

      <AlertDialogContent className="rounded-md border border-outline-variant bg-surface-container-lowest p-7 max-w-[440px]">
        <AlertDialogHeader className="flex flex-col items-center">
          <div className="h-14 w-14 bg-error-container rounded-full flex items-center justify-center mb-4">
            <AlertTriangle className="text-error" size={26} />
          </div>
          <AlertDialogTitle className="font-headline text-headline-md text-on-surface text-center">
            Cancel Reservation?
          </AlertDialogTitle>
          <AlertDialogDescription className="font-body text-body-sm text-on-surface-variant text-center leading-relaxed mt-2">
            {isFreeWindow ? (
              <>
                You are within the complimentary {freeCancellationHours}-hour
                cancellation window.{" "}
                {estimatedRefundCents > 0 ? (
                  <strong className="text-emerald-700">
                    {formatCurrency(estimatedRefundCents, currency)} will be
                    automatically refunded to your original Square payment
                    method.
                  </strong>
                ) : (
                  "No cancellation fee applies."
                )}
              </>
            ) : (
              <>
                Check-in is within {freeCancellationHours} hours. The 1-night
                deposit (
                <strong className="text-on-surface">
                  {formatCurrency(retainedDepositCents, currency)}
                </strong>
                ) is non-refundable.{" "}
                {estimatedRefundCents > 0 ? (
                  <strong className="text-emerald-700">
                    Your remaining pre-paid balance of{" "}
                    {formatCurrency(estimatedRefundCents, currency)} will be
                    refunded automatically.
                  </strong>
                ) : (
                  "No automatic refund applies (contact the front desk for exceptions)."
                )}
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <AlertDialogFooter className="flex flex-col sm:flex-row gap-2.5 mt-6 w-full">
          <AlertDialogCancel className="flex-1 rounded-full border border-outline-variant bg-surface-container-low py-2.5 font-body text-label-lg text-on-surface hover:border-primary transition-colors">
            Keep Stay
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={handleCancel}
            className="flex-1 rounded-full bg-error py-2.5 font-body text-label-lg text-on-error hover:bg-error/90 transition-colors"
          >
            Confirm Cancel
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}