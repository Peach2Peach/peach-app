import { getOriginSellOfferId } from "../escrowV4/escrowV4Wallets";
import { peachAPI } from "../peachAPI";
import { verifyContractTradeDetails } from "./verifyContractTradeDetails";

type OriginTradeDetailsContract = Parameters<
  typeof verifyContractTradeDetails
>[0]["contract"] &
  Pick<Contract, "escrowV4">;

/**
 * @description on a trade on a non-VIP Sell Offer, run by the seller before
 * signing the release: the contract matches the trade details both traders
 * signed, which name the Sell Offer the buyer saw (not the contract's own,
 * made at accept), unless we declared that offer instant trade. Nothing to do
 * on other contracts. Throws INVALID_CONTRACT_TRADE_DETAILS.
 */
export const verifyOriginSellOfferTradeDetails = async (
  contract: OriginTradeDetailsContract,
) => {
  const originSellOfferId = getOriginSellOfferId(contract);
  if (originSellOfferId === undefined) return;

  const { result: origin } = await peachAPI.private.offer.getOfferDetails({
    offerId: String(originSellOfferId),
  });
  // our own offer, the one this contract came from
  if (
    !origin ||
    origin.type !== "ask" ||
    String(origin.id) !== String(originSellOfferId) ||
    origin.contractId !== contract.id
  ) {
    throw new Error("INVALID_CONTRACT_TRADE_DETAILS");
  }
  await verifyContractTradeDetails({
    contract,
    sellOffer: {
      id: String(origin.id),
      instantTradeSignature: (origin as SellOffer).instantTradeSignature,
    },
    expectedOfferId: String(originSellOfferId),
  });
};
