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

const coinType = () => (NETWORK === "bitcoin" ? "0" : "1");

/**
 * @description the seller's MuSig2 key of an escrow v4, for a trade on a
 * non-VIP Sell Offer (escrowVersion 5). One per Sell Offer: such an offer
 * backs at most one contract and is never republished. Its own branch: Sell
 * Offer and Buy Offer ids are separate counters and overlap. Fully hardened,
 * like getEscrowV4SellerWallet.
 */
export const getSellOfferTradeSellerWallet = (
  wallet: BIP32Interface,
  sellOfferId: string | number,
) => wallet.derivePath(`m/84'/${coinType()}'/0'/55'/9'/${sellOfferId}'`);

/**
 * @description the seller's key for the seller leaf, for a trade on a non-VIP
 * Sell Offer. Separate from the MuSig2 key, see getEscrowV4SellerLeafWallet.
 */
export const getSellOfferTradeSellerLeafWallet = (
  wallet: BIP32Interface,
  sellOfferId: string | number,
) => wallet.derivePath(`m/84'/${coinType()}'/0'/55'/10'/${sellOfferId}'`);

/**
 * @description the buyer's key (MuSig2 and the buyer leaf) of a trade on a
 * non-VIP Sell Offer, sent with the trade request or the instant trade.
 * Not hardened, like getBuyOfferWallet: peach-web derives it from the xpub.
 */
export const getSellOfferTradeBuyerWallet = (
  wallet: BIP32Interface,
  sellOfferId: string | number,
) => wallet.derivePath(`m/84'/${coinType()}'/0'/55'/11/${sellOfferId}`);

type EscrowV4KeyContract = Pick<Contract, "buyOffer69Id" | "escrowV4">;

/**
 * @description the Sell Offer our keys come from when the contract is a trade
 * on a non-VIP Sell Offer, undefined for a trade on a Buy Offer. Taken from
 * the server, but safe: a wrong one gives keys that aren't in the escrow, and
 * the seller's signed data names it.
 */
export const getOriginSellOfferId = (
  contract: Pick<Contract, "escrowV4">,
): number | undefined => {
  const originSellOfferId = contract.escrowV4?.originSellOfferId;
  return typeof originSellOfferId === "number" ? originSellOfferId : undefined;
};

/** @description our own escrow v4 key in a contract, the one for MuSig2 */
export const getOwnEscrowV4Wallet = (
  contract: EscrowV4KeyContract,
  role: "buyer" | "seller",
) => {
  const originSellOfferId = getOriginSellOfferId(contract);
  if (originSellOfferId !== undefined) {
    return role === "buyer"
      ? getSellOfferTradeBuyerWallet(getWallet(), originSellOfferId)
      : getSellOfferTradeSellerWallet(getWallet(), originSellOfferId);
  }
  if (contract.buyOffer69Id === undefined) throw Error("MISSING_DATA");
  const id = String(contract.buyOffer69Id);
  return role === "buyer"
    ? getBuyOfferWallet(getWallet(), id)
    : getEscrowV4SellerWallet(getWallet(), id);
};

/** @description our own key for our own leaf: the buyer has one key for both */
export const getOwnEscrowV4LeafWallet = (
  contract: EscrowV4KeyContract,
  role: "buyer" | "seller",
) => {
  if (role === "buyer") return getOwnEscrowV4Wallet(contract, role);
  const originSellOfferId = getOriginSellOfferId(contract);
  if (originSellOfferId !== undefined) {
    return getSellOfferTradeSellerLeafWallet(getWallet(), originSellOfferId);
  }
  if (contract.buyOffer69Id === undefined) throw Error("MISSING_DATA");
  return getEscrowV4SellerLeafWallet(
    getWallet(),
    String(contract.buyOffer69Id),
  );
};
