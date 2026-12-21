import { verifyEscrowV4 } from "../escrowV4/escrowV4";
import {
  getOwnEscrowV4LeafWallet,
  getOwnEscrowV4Wallet,
} from "../escrowV4/escrowV4Wallets";
import { createEscrowV4SellerSignature } from "../escrowV4/signRelease";
import { verifyFundingOutput } from "../escrowV4/verifyFundingOutput";
import { peachAPI } from "../peachAPI";
import { getWallet } from "../wallet/getWallet";
import { getSellOfferIdFromContract } from "./getSellOfferIdFromContract";
import { verifyBuyOfferContractTradeDetails } from "./verifyBuyOfferContractTradeDetails";
import { verifyOriginSellOfferTradeDetails } from "./verifyOriginSellOfferTradeDetails";

/**
 * @description the seller's MuSig2 partial signature for the release of an
 * escrow v4, at "payment received". Reads a fresh contract: only it carries
 * the release the buyer signed and our sealed secret nonce. Nothing is
 * signed unless the contract matches the trade details both traders signed, and
 * the app's own Bitcoin node has the funding output the server told us about.
 */
export const getEscrowV4SellerSignature = async (contractId: string) => {
  const [
    { result: contract, error: contractError },
    { result: funding, error: fundingError },
  ] = await Promise.all([
    peachAPI.private.contract.getContract({ contractId }),
    peachAPI.private.offer.getFundingStatus({
      offerId: getSellOfferIdFromContract({ id: contractId }),
    }),
  ]);
  if (!contract) throw new Error(contractError?.error || "MISSING_DATA");
  // only sign for the contract we asked for, never another one of ours the
  // server answers with instead
  if (contract.id !== contractId) throw new Error("INVALID_RELEASE");
  if (!funding) throw new Error(fundingError?.error || "MISSING_DATA");

  await verifyBuyOfferContractTradeDetails(contract, "seller");
  // a trade on a non-VIP Sell Offer: its trade details name that offer
  await verifyOriginSellOfferTradeDetails(contract);

  const wallet = getOwnEscrowV4Wallet(contract, "seller");
  const { publicKey: leafPublicKey } = getOwnEscrowV4LeafWallet(
    contract,
    "seller",
  );
  await verifyFundingOutput({
    funding: funding.funding,
    escrowOutput: verifyEscrowV4(contract, "seller", {
      publicKey: wallet.publicKey,
      leafPublicKey,
    }).output,
    amount: contract.amount,
  });

  return createEscrowV4SellerSignature({
    contract,
    wallet,
    leafPublicKey,
    rootWallet: getWallet(),
    funding: funding.funding,
  });
};
