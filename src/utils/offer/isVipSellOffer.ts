import { ESCROW_VERSION } from "../../../peach-api";

/** a VIP Sell Offer: trades on it use a single-sig escrow only the seller controls */
export const isVipSellOffer = (
  offerOrSummary?: { escrowVersion?: number } | null,
) => offerOrSummary?.escrowVersion === ESCROW_VERSION;
