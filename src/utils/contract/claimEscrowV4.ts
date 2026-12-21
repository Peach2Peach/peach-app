import { useAccountStore } from "../account/account";
import { isEscrowV4, verifyEscrowV4 } from "../escrowV4/escrowV4";
import { getOwnEscrowV4Wallet } from "../escrowV4/escrowV4Wallets";
import {
  buildEscrowV4LeafSpend,
  signEscrowV4Leaf,
} from "../escrowV4/leafSpend";
import { expectedPeachFee, getCappedFeeRate } from "../escrowV4/signRelease";
import { peachAPI } from "../peachAPI";
import { getSellOfferIdFromContract } from "./getSellOfferIdFromContract";
import { verifyOwnReleaseAddress } from "./verifyOwnReleaseAddress";

/**
 * @description escrow v4: a buyer who won the dispute takes the coins through
 * the buyer leaf, as the seller will not sign the cooperative release. This
 * builds the claim, ready to post: we write the release (every funding output,
 * our release address and the Peach fee) and sign our own leaf. Peach adds the
 * seller's secret and broadcasts.
 */
export const buildEscrowV4Claim = async (contractId: string) => {
  const { result: contract, error: contractError } =
    await peachAPI.private.contract.getContract({ contractId });
  if (!contract) throw new Error(contractError?.error || "MISSING_DATA");
  // only sign for the contract we asked for, never another one of ours the
  // server answers with instead
  if (contract.id !== contractId) throw new Error("INVALID_RELEASE");
  const { publicKey } = useAccountStore.getState().account;
  if (
    !isEscrowV4(contract) ||
    contract.buyer.id !== publicKey ||
    contract.disputeWinner !== "buyer"
  ) {
    throw new Error("FORBIDDEN");
  }
  if (contract.releaseTxId) throw new Error("ALREADY_RELEASED");

  const { buyerOnlyEscrowRelease: release, releaseAddress } = contract;
  if (!release || !releaseAddress) throw new Error("MISSING_DATA");
  // the payout comes from the server: only sign to an address we vouched for
  verifyOwnReleaseAddress({
    ownPeachId: publicKey,
    releaseAddress,
    releaseAddressMessageSignature: contract.releaseAddressMessageSignature,
    peachUserSignature: contract.peachUserSignature,
  });
  // we sign this, so don't take the server's word for the fee
  if (release.peachFeeSats !== expectedPeachFee(contract)) {
    throw new Error("INVALID_PEACH_FEE");
  }
  if (release.peachFeeSats > 0 && !release.peachFeeAddress) {
    throw new Error("MISSING_DATA");
  }

  const wallet = getOwnEscrowV4Wallet(contract, "buyer");
  // never sign for an escrow that isn't the one we agreed to
  const escrow = verifyEscrowV4(contract, "buyer", {
    publicKey: wallet.publicKey,
    leafPublicKey: wallet.publicKey,
  });

  const [{ result: funding, error: fundingError }, { result: fees }] =
    await Promise.all([
      peachAPI.private.offer.getFundingStatus({
        offerId: getSellOfferIdFromContract(contract),
      }),
      peachAPI.public.bitcoin.getFeeEstimate(),
    ]);
  if (!funding) throw new Error(fundingError?.error || "MISSING_DATA");
  if (!fees) throw new Error("MISSING_DATA");

  const tx = buildEscrowV4LeafSpend({
    funding: funding.funding,
    payoutAddress: releaseAddress,
    extraOutputs:
      release.peachFeeSats > 0 && release.peachFeeAddress
        ? [{ address: release.peachFeeAddress, value: release.peachFeeSats }]
        : [],
    feeRate: getCappedFeeRate(fees.halfHourFee),
  });
  return {
    releaseTx: tx.toHex(),
    signatures: signEscrowV4Leaf({
      tx,
      escrowOutput: escrow.output,
      amounts: funding.funding.amounts,
      leafHash: escrow.buyerLeafHash,
      wallet,
    }),
  };
};

/** @description builds the buyer leaf claim and posts it */
export const claimEscrowV4 = async (contractId: string) => {
  const { result, error } =
    await peachAPI.private.contract.postEscrowV4DisputeRelease({
      contractId,
      ...(await buildEscrowV4Claim(contractId)),
    });
  if (!result) throw new Error(error?.error || "MISSING_DATA");
  return result.txId;
};
