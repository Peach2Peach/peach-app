import { getAcceptedMoveFee } from "../../../utils/offer/moveFee";

export const getFundingAmount = (offerIds?: string[], amount = 0) =>
  offerIds ? amount * offerIds.length : amount;

/**
 * @description the exact sats to fund a Sell Offer's escrow with: the amount,
 * plus the move fee for a non-VIP Sell Offer (never above MAX_MOVE_FEE)
 */
export const getSellOfferFundingAmount = (
  sellOffer: Pick<SellOffer, "amount" | "moveFee">,
) => sellOffer.amount + getAcceptedMoveFee(sellOffer.moveFee);

/**
 * @description the amount a Sell Offer is sold for if the seller continues
 * with what they funded: all of it, less the move fee of a non-VIP Sell Offer
 * (which the move pays to miners), as the server does
 */
export const getSellOfferAmountFromFunding = (
  sellOffer: Pick<SellOffer, "funding" | "moveFee">,
) =>
  Math.max(
    0,
    sellOffer.funding.amounts.reduce((total, amount) => total + amount, 0) -
      getAcceptedMoveFee(sellOffer.moveFee),
  );
