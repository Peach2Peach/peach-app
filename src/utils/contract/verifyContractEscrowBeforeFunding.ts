import { isEscrowV4 } from "../escrowV4/escrowV4";
import { isEscrowV4Verified } from "../escrowV4/isEscrowV4Verified";
import { peachAPI } from "../peachAPI";
import { verifyBuyOfferContractTradeDetails } from "./verifyBuyOfferContractTradeDetails";

/**
 * @description run by the seller before funding the escrow of a contract
 * (one that came from a Buy Offer):
 * - escrow v4: the address must be MuSig2 of the two traders with our own key,
 *   plus the two dispute leaves (ESCROW_ADDRESS_MISMATCH otherwise);
 * - the buyer must have countersigned the trade details we wrote, unless the
 *   Buy Offer is instant trade (INVALID_CONTRACT_TRADE_DETAILS_BEFORE_FUNDING).
 *   Only enforced when the server sets validateEncryptedTradeDetails.
 */
export const verifyContractEscrowBeforeFunding = async ({
  contractId,
  address,
}: {
  contractId: string;
  /** the address we are asked to fund */
  address: string;
}) => {
  const { result: contract, error: contractError } =
    await peachAPI.private.contract.getContract({ contractId });
  if (!contract) throw new Error(contractError?.error || "MISSING_DATA");

  if (
    isEscrowV4(contract) &&
    (contract.escrow !== address || !isEscrowV4Verified(contract, "seller"))
  ) {
    throw new Error("ESCROW_ADDRESS_MISMATCH");
  }

  try {
    await verifyBuyOfferContractTradeDetails(contract, "seller");
  } catch (e) {
    // same check as before releasing, but nothing is locked up yet
    if (e instanceof Error && e.message === "INVALID_CONTRACT_TRADE_DETAILS")
      throw new Error("INVALID_CONTRACT_TRADE_DETAILS_BEFORE_FUNDING");
    throw e;
  }
};
