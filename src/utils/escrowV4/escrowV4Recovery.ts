import { createStorage } from "../storage/createStorage";

/**
 * The public parts of our escrows v4, kept on the phone so that, should Peach
 * be gone for good, the two traders can still rebuild an escrow and spend it
 * together through the MuSig2 key path: the tweak needs both secret hashes and
 * all three keys, which otherwise only the server has. Never the secrets: ours
 * plus the other trader's key spends the whole escrow.
 *
 * Kept by the offer our keys are derived from (the Buy Offer, or the Sell
 * Offer the buyer saw), and saved before it is sent. Every save is kept, not
 * only the last: a retry or a second trade request makes a new secret, and the
 * one in the escrow is the one whose address matches.
 */
const storage = createStorage("escrowV4Recovery");

export type EscrowV4KeyOffer =
  | { buyOfferId: string | number }
  | { sellOfferId: string | number };

export type EscrowV4RecoveryData = {
  role: "buyer" | "seller";
  contractId?: string;
  buyerPublicKey?: string;
  sellerPublicKey?: string;
  sellerLeafPublicKey?: string;
  buyerSecretHash?: string;
  sellerSecretHash?: string;
};

const storageKey = (offer: EscrowV4KeyOffer) =>
  "buyOfferId" in offer
    ? `buyOffer:${offer.buyOfferId}`
    : `sellOffer:${offer.sellOfferId}`;

export const getEscrowV4RecoveryData = (offer: EscrowV4KeyOffer) =>
  storage.getArray<EscrowV4RecoveryData>(storageKey(offer)) ?? [];

export const saveEscrowV4RecoveryData = (
  offer: EscrowV4KeyOffer,
  data: EscrowV4RecoveryData,
) =>
  storage.setArray(storageKey(offer), [
    ...getEscrowV4RecoveryData(offer),
    data,
  ]);
