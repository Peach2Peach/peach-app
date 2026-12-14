import { isEscrowV4, verifyEscrowV4 } from "./escrowV4";
import {
  getOwnEscrowV4LeafWallet,
  getOwnEscrowV4Wallet,
} from "./escrowV4Wallets";
import { isPeachFeeAccepted } from "./signRelease";

/**
 * @description false when the contract is an escrow v4 whose address isn't
 * MuSig2 of the two traders plus the two dispute leaves, with our own keys, or
 * whose Peach fee is above what we will sign for at the release. The seller
 * must not fund it and the buyer must not pay for it.
 */
export const isEscrowV4Verified = (
  contract: Pick<
    Contract,
    | "id"
    | "escrowVersion"
    | "escrow"
    | "escrowV4"
    | "buyOffer69Id"
    | "buyer"
    | "seller"
    | "buyerFee"
  >,
  role: "buyer" | "seller",
) => {
  if (!isEscrowV4(contract)) return true;
  // created with the contract: there is nothing to show before it exists
  if (!contract.escrow) return true;
  // found out now, not once the buyer has paid
  if (!isPeachFeeAccepted(contract)) return false;
  try {
    verifyEscrowV4(contract, role, {
      publicKey: getOwnEscrowV4Wallet(contract, role).publicKey,
      leafPublicKey: getOwnEscrowV4LeafWallet(contract, role).publicKey,
    });
    return true;
  } catch {
    return false;
  }
};
