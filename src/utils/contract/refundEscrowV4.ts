import { useAccountStore } from "../account/account";
import { isEscrowV4, verifyEscrowV4 } from "../escrowV4/escrowV4";
import {
  getOwnEscrowV4LeafWallet,
  getOwnEscrowV4Wallet,
} from "../escrowV4/escrowV4Wallets";
import {
  buildEscrowV4LeafSpend,
  signEscrowV4Leaf,
} from "../escrowV4/leafSpend";
import { peachAPI } from "../peachAPI";
import { isAddressMine } from "../wallet/isAddressMine";
import { UNKNOWN_REFUND_ADDRESS_ERROR } from "../wallet/validateRefundAddressOwnership";
import { getSellOfferIdFromContract } from "./getSellOfferIdFromContract";
import { getCappedFeeRate } from "../escrowV4/signRelease";

/** fails closed: an unparsable address or an unloaded wallet is not ours */
const isOwnAddress = (address: string) => {
  try {
    return isAddressMine(address);
  } catch {
    return false;
  }
};

/**
 * @description the seller's refund of a canceled escrow v4, through the seller
 * leaf, ready to post: we write it ourselves (every funding output to our
 * return address, no Peach fee) and sign our own leaf. Peach adds the buyer's
 * secret and broadcasts, if we are entitled to the refund.
 */
export const buildEscrowV4Refund = async (contractId: string) => {
  const { result: contract, error: contractError } =
    await peachAPI.private.contract.getContract({ contractId });
  if (!contract) throw new Error(contractError?.error || "MISSING_DATA");
  const { publicKey } = useAccountStore.getState().account;
  if (!isEscrowV4(contract) || contract.seller.id !== publicKey) {
    throw new Error("FORBIDDEN");
  }

  const leafWallet = getOwnEscrowV4LeafWallet(contract, "seller");
  const escrow = verifyEscrowV4(contract, "seller", {
    publicKey: getOwnEscrowV4Wallet(contract, "seller").publicKey,
    leafPublicKey: leafWallet.publicKey,
  });

  const [{ result: funding, error: fundingError }, { result: fees }] =
    await Promise.all([
      peachAPI.private.offer.getFundingStatus({
        offerId: getSellOfferIdFromContract(contract),
      }),
      peachAPI.public.bitcoin.getFeeEstimate(),
    ]);
  if (!funding) throw new Error(fundingError?.error || "MISSING_DATA");
  if (!funding.returnAddress) throw new Error("MISSING_DATA");
  // only we, the seller, can refund: the whole escrow must come back to our
  // own wallet, never to an address the server hands us. Always checked,
  // whatever the return address setting says.
  if (!isOwnAddress(funding.returnAddress)) {
    throw new Error(UNKNOWN_REFUND_ADDRESS_ERROR);
  }
  if (!fees) throw new Error("MISSING_DATA");

  const tx = buildEscrowV4LeafSpend({
    funding: funding.funding,
    payoutAddress: funding.returnAddress,
    feeRate: getCappedFeeRate(fees.halfHourFee),
  });
  return {
    refundTx: tx.toHex(),
    signatures: signEscrowV4Leaf({
      tx,
      escrowOutput: escrow.output,
      amounts: funding.funding.amounts,
      leafHash: escrow.sellerLeafHash,
      wallet: leafWallet,
    }),
  };
};

/** @description builds the seller leaf refund and posts it */
export const refundEscrowV4 = async (contractId: string) => {
  const { result: refund, error } =
    await peachAPI.private.contract.postEscrowV4Refund({
      contractId,
      ...(await buildEscrowV4Refund(contractId)),
    });
  if (!refund) throw new Error(error?.error || "MISSING_DATA");
  return refund.txId;
};
