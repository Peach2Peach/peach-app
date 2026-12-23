import { BUY_OFFER_ESCROW_VERSION } from "../../../peach-api/src/constants";
import { SellOfferTradeEscrowV4BuyerData } from "../../../peach-api/src/@types/offer";
import { createEscrowSecret } from "../escrowV4/escrowSecret";
import { getSellOfferTradeBuyerWallet } from "../escrowV4/escrowV4Wallets";
import { getWallet } from "../wallet/getWallet";
import { isPreTradeEscrowOffer } from "./isPreTradeEscrowOffer";

/**
 * @description the buyer's half of the escrow v4 of a trade on a non-VIP Sell
 * Offer, sent with the trade request or the instant trade: our key for this
 * Sell Offer and a fresh dispute secret. Nothing for any other Sell Offer,
 * which refuses these fields. Safe to send again: the key is derived from the
 * offer id, and only one secret is ever accepted.
 */
export const getSellOfferTradeEscrowV4BuyerData = async (sellOffer: {
  id: string;
  escrowVersion?: number;
}): Promise<SellOfferTradeEscrowV4BuyerData | undefined> => {
  if (!isPreTradeEscrowOffer(sellOffer)) return undefined;
  return {
    escrowVersion: BUY_OFFER_ESCROW_VERSION,
    publicKey: getSellOfferTradeBuyerWallet(
      getWallet(),
      sellOffer.id,
    ).publicKey.toString("hex"),
    ...(await createEscrowSecret({ sellOfferId: sellOffer.id })),
  };
};
