import { PEACH_ID_LENGTH } from "./PEACH_ID_LENGTH";

/** must match the sentence the server builds for /instantTradeSignature */
export const getInstantTradeDeclarationMessage = (
  userId: string,
  offerId: string,
  isInstantTrade: boolean,
) =>
  `I, user peach${userId.substring(0, PEACH_ID_LENGTH)}, declare that the offer with id ${offerId} ${isInstantTrade ? "is" : "is NOT"} instant trade`;

/**
 * must match the sentence the server builds for a Buy Offer's
 * /instantTradeSignature. Says "buy offer" so it never matches the Sell Offer
 * sentence of the same id
 */
export const getBuyOfferInstantTradeDeclarationMessage = (
  userId: string,
  buyOfferId: string,
  isInstantTrade: boolean,
) =>
  `I, user peach${userId.substring(0, PEACH_ID_LENGTH)}, declare that the buy offer with id ${buyOfferId} ${isInstantTrade ? "is" : "is NOT"} instant trade`;
