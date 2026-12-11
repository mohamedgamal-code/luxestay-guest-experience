import "server-only";

import {
  SquareClient,
  SquareEnvironment,
  SquareError,
  type Square,
} from "square";
import {
  getServerSquareRuntimeConfig,
  type ServerSquareRuntimeConfig,
} from "@/lib/services/settingsService";
import type {
  PricingLineItem,
  SquareEnvironmentMode,
} from "@/lib/types/payments";

export function createSquareClientFromCredentials(params: {
  accessToken: string;
  environment: SquareEnvironmentMode;
}): SquareClient {
  return new SquareClient({
    token: params.accessToken,
    environment:
      params.environment === "production"
        ? SquareEnvironment.Production
        : SquareEnvironment.Sandbox,
  });
}

/**
 * Dynamically creates a SquareClient using the active GUI-configured settings & Supabase Vault token.
 */
export async function getActiveSquareContext(
  overrideEnv?: SquareEnvironmentMode
): Promise<{
  client: SquareClient;
  config: ServerSquareRuntimeConfig;
}> {
  const config = await getServerSquareRuntimeConfig(overrideEnv);

  if (!config.accessToken) {
    throw new Error(
      `Square ${config.environment} access token is not configured. Open /admin/settings to add your Square credentials.`
    );
  }

  if (!config.locationId) {
    throw new Error(
      `Square ${config.environment} location is not selected. Open /admin/settings and select a Location.`
    );
  }

  const client = createSquareClientFromCredentials({
    accessToken: config.accessToken,
    environment: config.environment,
  });

  return { client, config };
}

/**
 * Builds an itemized Square Order payload where each tax and fee is broken out as its own line item
 * while summing to the exact tax-inclusive CAD amount (zero penny-rounding mismatch with payments.create).
 */
export function buildSquareOrderInput(params: {
  locationId: string;
  referenceId: string;
  currency: string;
  roomName: string;
  checkIn: string;
  checkOut: string;
  lineItems: PricingLineItem[];
  note?: string;
}): Square.Order {
  const currency = params.currency.toUpperCase() as Square.Currency;

  const squareLineItems: Square.OrderLineItem[] = params.lineItems
    .filter((item) => item.amountCents > 0)
    .map((item) => {
      const rateSuffix =
        item.rate !== undefined
          ? ` (${Number((item.rate * 100).toFixed(3))}% included)`
          : "";
      const displayName =
        item.kind === "room"
          ? `${params.roomName} — ${item.name}`
          : `${item.name}${rateSuffix}`;

      return {
        name: displayName.slice(0, 500),
        quantity: "1",
        note:
          item.kind === "room"
            ? params.note || `Stay: ${params.checkIn} to ${params.checkOut}`
            : item.kind === "tax"
              ? "Included tax line item"
              : "Included hospitality fee",
        basePriceMoney: {
          amount: BigInt(item.amountCents),
          currency,
        },
      };
    });

  return {
    locationId: params.locationId,
    referenceId: params.referenceId,
    lineItems: squareLineItems,
  };
}

const FRIENDLY_SQUARE_ERRORS: Record<string, string> = {
  CVV_FAILURE: "The card security code (CVV) did not match. Please verify and try again.",
  ADDRESS_VERIFICATION_FAILURE:
    "Your billing postal/ZIP code could not be verified. Please double-check and retry.",
  VERIFY_AVS_FAILURE:
    "Your billing postal/ZIP code could not be verified. Please double-check and retry.",
  VERIFY_CVV_FAILURE:
    "The card security code (CVV) did not match. Please verify and try again.",
  INSUFFICIENT_FUNDS:
    "Your card has insufficient funds. Please try another payment method.",
  CARD_EXPIRED: "This card has expired. Please use a different card.",
  INVALID_EXPIRATION: "The card expiration date is invalid.",
  CARD_DECLINED: "Your card was declined by the issuer. Please try another card.",
  GENERIC_DECLINE:
    "Your payment was declined by the card issuer. Please contact your bank or try another card.",
  TRANSACTION_LIMIT:
    "This transaction exceeds your card limit. Please contact your bank or try another card.",
  VOICE_FAILURE:
    "Additional issuer authorization is required. Please contact your card issuer.",
  CARD_NOT_SUPPORTED:
    "This card type is not supported. Please try Visa, Mastercard, or Amex.",
  PAN_FAILURE: "The card number appears to be invalid. Please check and retry.",
};

export function formatSquareError(err: unknown): {
  code: string;
  message: string;
  statusCode: number;
} {
  if (err instanceof SquareError) {
    const first = err.errors?.[0];
    const code = String(first?.code ?? "SQUARE_ERROR");
    const friendly =
      FRIENDLY_SQUARE_ERRORS[code] ||
      first?.detail ||
      err.message ||
      "Square could not process this payment.";
    const isPaymentDecline =
      code.includes("DECLINE") ||
      code.includes("CVV") ||
      code.includes("AVS") ||
      code.includes("INSUFFICIENT") ||
      code.includes("EXPIRED");
    return {
      code,
      message: friendly,
      statusCode: isPaymentDecline ? 402 : err.statusCode || 400,
    };
  }

  if (err instanceof Error) {
    return {
      code: "INTERNAL_ERROR",
      message:
        "An unexpected payment error occurred. Please try again or contact the front desk.",
      statusCode: 500,
    };
  }

  return {
    code: "UNKNOWN_ERROR",
    message: "An unexpected payment error occurred.",
    statusCode: 500,
  };
}

export function bigIntToNumber(value: bigint | number | null | undefined): number {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return 0;
}
