import { readBuyOfferTradeDetails } from "../../views/peach069/helpers/buyOfferTradeDetails";
import { getBuyOfferInstantTradeDeclarationMessage } from "../account/getInstantTradeDeclarationMessage";
import { error } from "../log/error";
import { getInstantTradeFromDeclaration } from "../offer/getInstantTradeFromDeclaration";
import { peachAPI } from "../peachAPI";

type TraderKeys = Pick<PublicUser, "id" | "pgpPublicKeys">;

export type BuyOfferContractTradeDetails = Pick<
  Contract,
  | "amount"
  | "buyOffer69Id"
  | "buyOfferInstantTradeSignature"
  | "encryptedTradeDetails"
  | "encryptedTradeDetailsBuyerSignature"
  | "encryptedTradeDetailsSellerSignature"
  | "validateEncryptedTradeDetails"
> & {
  buyer: TraderKeys;
  seller: TraderKeys;
};

export const isBuyOfferContract = (
  contract: Pick<Contract, "buyOffer69Id">,
): boolean =>
  contract.buyOffer69Id !== undefined && contract.buyOffer69Id !== null;

/**
 * @description the Buy Offer twin of verifyContractTradeDetails, run by the
 * seller before funding and before releasing, and by the buyer before saying
 * the payment was made. Only enforced when the server flags the contract with
 * validateEncryptedTradeDetails.
 *
 * The buyer (Buy Offer owner) signed whether the offer was instant trade.
 * Unless it was, the contract must carry the trade details the seller wrote
 * and the buyer countersigned: both signatures by PGP keys they proved owning,
 * naming this contract's buyer, seller, Buy Offer and amount.
 *
 * Throws INVALID_BUY_OFFER_INSTANT_TRADE_DECLARATION, or
 * INVALID_CONTRACT_TRADE_DETAILS (seller) / INVALID_CONTRACT_TRADE_DETAILS_FOR_BUYER
 * (buyer), so nothing gets funded, signed or confirmed.
 */
export const verifyBuyOfferContractTradeDetails = async (
  contract: BuyOfferContractTradeDetails,
  role: "buyer" | "seller",
) => {
  if (contract.validateEncryptedTradeDetails !== true) return;
  if (!isBuyOfferContract(contract)) return;
  const buyOfferId = String(contract.buyOffer69Id);

  let isInstantTrade: boolean;
  try {
    isInstantTrade = await getInstantTradeFromDeclaration({
      offerId: buyOfferId,
      sellerId: contract.buyer.id,
      sellerPgpPublicKeys: contract.buyer.pgpPublicKeys,
      instantTradeSignature: contract.buyOfferInstantTradeSignature,
      getMessage: getBuyOfferInstantTradeDeclarationMessage,
    });
  } catch (e) {
    error("buy offer instant trade declaration verification failed:", e);
    throw new Error("INVALID_BUY_OFFER_INSTANT_TRADE_DECLARATION");
  }
  // instant trades carry no trade details
  if (isInstantTrade) return;

  try {
    await readBuyOfferTradeDetails({
      encryptedTradeDetails: contract.encryptedTradeDetails,
      signatures: [
        {
          signature: contract.encryptedTradeDetailsSellerSignature,
          signer: contract.seller,
        },
        {
          signature: contract.encryptedTradeDetailsBuyerSignature,
          signer: contract.buyer,
        },
      ],
      expected: {
        buyer: contract.buyer.id,
        seller: contract.seller.id,
        offerId: buyOfferId,
        amount: contract.amount,
      },
    });
  } catch (e) {
    error("buy offer trade details verification failed:", e);
    throw new Error(
      role === "seller"
        ? "INVALID_CONTRACT_TRADE_DETAILS"
        : "INVALID_CONTRACT_TRADE_DETAILS_FOR_BUYER",
    );
  }
};

/** same check for flows that only know the contract id (desktop pending actions) */
export const verifyBuyOfferContractTradeDetailsById = async (
  contractId: string,
  role: "buyer" | "seller",
) => {
  const { result: contract, error: err } =
    await peachAPI.private.contract.getContract({ contractId });
  if (!contract) throw new Error(err?.error || "CONTRACT_NOT_FOUND");
  await verifyBuyOfferContractTradeDetails(contract, role);
};
