import { PRE_TRADE_ESCROW_VERSION } from "../../../peach-api/src/constants";

/** a non-VIP Sell Offer: refund only, and trades on it use an escrow v4 */
export const isPreTradeEscrowOffer = (
  offerOrSummary?: { escrowVersion?: number } | null,
) => offerOrSummary?.escrowVersion === PRE_TRADE_ESCROW_VERSION;
