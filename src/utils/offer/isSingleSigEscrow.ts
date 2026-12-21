import { ESCROW_VERSION } from "../../../peach-api";
import { PRE_TRADE_ESCROW_VERSION } from "../../../peach-api/src/constants";

/**
 * @description escrowVersion 2 is the single-sig taproot escrow the seller owns
 * alone, and so is 5 (a non-VIP Sell Offer's escrow, same script). Anything
 * else (0, 1 or absent) is a legacy 2-of-2 P2WSH escrow shared with Peach and
 * has to keep using the legacy PSBT flows.
 */
export const isSingleSigEscrow = (
  offerOrContract?: { escrowVersion?: number } | null,
) =>
  offerOrContract?.escrowVersion === ESCROW_VERSION ||
  offerOrContract?.escrowVersion === PRE_TRADE_ESCROW_VERSION;

/**
 * @description only a VIP Sell Offer (escrowVersion 2) can be republished: a
 * non-VIP one (5) is refund only, the others are legacy or belong to a contract
 */
export const isRepublishableEscrow = (
  offerOrContract?: { escrowVersion?: number } | null,
) => offerOrContract?.escrowVersion === ESCROW_VERSION;
