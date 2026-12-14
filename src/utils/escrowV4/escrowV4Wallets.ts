import { NETWORK } from "@env";
import { BIP32Interface } from "bip32";
import { getBuyOfferWallet } from "../wallet/getBuyOfferWallet";
import { getWallet } from "../wallet/getWallet";

/**
 * @description the seller's MuSig2 key of an escrow v4, for trades on a Buy
 * Offer. Only for the release: see getEscrowV4SellerLeafWallet. One per
 * Buy Offer: a Buy Offer becomes at most one contract. Fully hardened: the key
 * never leaves the phone, and even if one leaked it says nothing about the
 * others (unlike a child of an xpub).
 */
export const getEscrowV4SellerWallet = (
  wallet: BIP32Interface,
  buyOfferId: string | number,
) =>
  wallet.derivePath(
    `m/84'/${NETWORK === "bitcoin" ? "0" : "1"}'/0'/55'/6'/${buyOfferId}'`,
  );

/**
 * @description the seller's key for the seller leaf of an escrow v4 (the
 * refund), and for nothing else. Separate from the MuSig2 key, as a nonce that
 * signs twice gives the MuSig2 key away: Peach has the buyer's secret, so with
 * one key for both it could then spend the seller leaf alone. Fully hardened,
 * so neither key says anything about the other.
 */
export const getEscrowV4SellerLeafWallet = (
  wallet: BIP32Interface,
  buyOfferId: string | number,
) =>
  wallet.derivePath(
    `m/84'/${NETWORK === "bitcoin" ? "0" : "1"}'/0'/55'/8'/${buyOfferId}'`,
  );

/** @description our own escrow v4 key in a contract, the one for MuSig2 */
export const getOwnEscrowV4Wallet = (
  contract: Pick<Contract, "buyOffer69Id">,
  role: "buyer" | "seller",
) => {
  if (contract.buyOffer69Id === undefined) throw Error("MISSING_DATA");
  const id = String(contract.buyOffer69Id);
  return role === "buyer"
    ? getBuyOfferWallet(getWallet(), id)
    : getEscrowV4SellerWallet(getWallet(), id);
};

/** @description our own key for our own leaf: the buyer has one key for both */
export const getOwnEscrowV4LeafWallet = (
  contract: Pick<Contract, "buyOffer69Id">,
  role: "buyer" | "seller",
) => {
  if (role === "buyer") return getOwnEscrowV4Wallet(contract, role);
  if (contract.buyOffer69Id === undefined) throw Error("MISSING_DATA");
  return getEscrowV4SellerLeafWallet(
    getWallet(),
    String(contract.buyOffer69Id),
  );
};
