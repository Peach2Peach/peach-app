import { getOriginSellOfferId } from "../escrowV4/escrowV4Wallets";
import { getSellOfferIdFromContract } from "./getSellOfferIdFromContract";

/**
 * @description a trade on a non-VIP Sell Offer whose escrow wasn't moved into
 * the contract's escrow v4 (yet): the sats are still in that Sell Offer's
 * escrow, so a canceled trade is refunded from there. Undefined otherwise.
 */
export const getUnmovedOriginSellOfferId = (
  contract: Pick<Contract, "escrowV4">,
) => {
  const originSellOfferId = getOriginSellOfferId(contract);
  if (originSellOfferId === undefined || contract.escrowV4?.moveTxId) {
    return undefined;
  }
  return String(originSellOfferId);
};

/**
 * @description the Sell Offer whose escrow holds the seller's sats in this
 * contract: the non-VIP Sell Offer before the move, the contract's own Sell
 * Offer otherwise. Its refund and its `refunded` are the ones that count.
 */
export const getRefundSellOfferIdFromContract = (
  contract: Pick<Contract, "id" | "escrowV4">,
) =>
  getUnmovedOriginSellOfferId(contract) ?? getSellOfferIdFromContract(contract);
