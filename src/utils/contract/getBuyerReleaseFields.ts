import { useAccountStore } from "../account/account";
import { isEscrowV4 } from "../escrowV4/escrowV4";
import { getOwnEscrowV4Wallet } from "../escrowV4/escrowV4Wallets";
import { createEscrowV4BuyerRelease } from "../escrowV4/signRelease";
import { peachAPI } from "../peachAPI";
import { getBuyerOnlyEscrowReleaseTx } from "./getBuyerOnlyEscrowReleaseTx";
import { getSellOfferIdFromContract } from "./getSellOfferIdFromContract";
import { verifyBuyOfferContractTradeDetails } from "./verifyBuyOfferContractTradeDetails";
import { verifyOwnReleaseAddress } from "./verifyOwnReleaseAddress";

/**
 * @description what the buyer adds to "payment made" for the escrows whose
 * release they write: the signed release of an escrowVersion 3 escrow, or the
 * unsigned release, the MuSig2 partial signature and the release address
 * signature of an escrow v4. Empty for any other escrow.
 *
 * Reads a fresh contract on purpose: the Peach fee address changes over time.
 * For a trade from a Buy Offer, the buyer first checks the contract against
 * the trade details both traders signed.
 */
export const getBuyerReleaseFields = async ({
  contractId,
  releaseAddress,
}: {
  contractId: string;
  /** a release address that is new to the contract, if there is one */
  releaseAddress?: string;
}) => {
  const { result: contract, error: contractError } =
    await peachAPI.private.contract.getContract({ contractId });
  if (!contract) throw new Error(contractError?.error || "MISSING_DATA");
  // only sign for the contract we asked for, never another one of ours the
  // server answers with instead
  if (contract.id !== contractId) throw new Error("INVALID_RELEASE");
  await verifyBuyOfferContractTradeDetails(contract, "buyer");
  if (!isEscrowV4(contract)) {
    const buyerOnlyEscrowReleaseTx = await getBuyerOnlyEscrowReleaseTx({
      contractId,
      releaseAddress,
    });
    return buyerOnlyEscrowReleaseTx ? { buyerOnlyEscrowReleaseTx } : {};
  }

  const finalReleaseAddress = releaseAddress ?? contract.releaseAddress;
  if (!finalReleaseAddress) throw new Error("MISSING_DATA");
  // an address from the server must be one we vouched for: we sign the
  // release, and the release address signature, to it
  if (!releaseAddress) {
    verifyOwnReleaseAddress({
      ownPeachId: useAccountStore.getState().account.publicKey,
      releaseAddress: finalReleaseAddress,
      releaseAddressMessageSignature: contract.releaseAddressMessageSignature,
      peachUserSignature: contract.peachUserSignature,
    });
  }

  const wallet = getOwnEscrowV4Wallet(contract, "buyer");
  const { result: funding, error: fundingError } =
    await peachAPI.private.offer.getFundingStatus({
      offerId: getSellOfferIdFromContract(contract),
    });
  if (!funding) throw new Error(fundingError?.error || "MISSING_DATA");

  // checks the escrow and the seller's signed data before signing: the fee
  // rate and the Peach fee address of the release are the seller's
  return createEscrowV4BuyerRelease({
    contract,
    wallet,
    funding: funding.funding,
    releaseAddress: finalReleaseAddress,
  });
};
