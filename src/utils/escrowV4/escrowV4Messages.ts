/**
 * The two messages of an escrow v4 trade that are signed with a Peach ID key.
 * The server, peach-web and both apps build them identically: the key order
 * and the JSON formatting are part of the format.
 */

/** signed by the seller when sending the seller's part of the escrow. It fixes
 * everything about the release on the seller's side, so the seller's phone
 * signs exactly one transaction with its nonce */
export const getEscrowV4SellerDataMessage = (data: {
  contractId: string;
  buyerId: string;
  sellerPublicKey: string;
  sellerLeafPublicKey: string;
  sellerPublicNonce: string;
  releaseFeeRate: number;
  returnAddress: string;
  peachFeeAddress: string | null;
}) =>
  JSON.stringify({
    type: "peachEscrowV4SellerData",
    contractId: data.contractId,
    buyerId: data.buyerId,
    sellerPublicKey: data.sellerPublicKey,
    sellerLeafPublicKey: data.sellerLeafPublicKey,
    sellerPublicNonce: data.sellerPublicNonce,
    releaseFeeRate: data.releaseFeeRate,
    returnAddress: data.returnAddress,
    peachFeeAddress: data.peachFeeAddress,
  });

/** signed by the buyer at "payment made": binds the release address to this
 * contract (the usual release address proofs are not tied to a contract), and
 * fixes the signing session, the buyer's public nonce and the exact release, so
 * the seller's phone doesn't have to take them from the server */
export const getEscrowV4BuyerReleaseMessage = (data: {
  contractId: string;
  buyerId: string;
  sellerId: string;
  releaseAddress: string;
  /** hex, the public nonce of the buyer's partial signature */
  buyerPublicNonce: string;
  /** hex, the key path sighash both partial signatures are made over */
  releaseSighash: string;
}) =>
  JSON.stringify({
    type: "peachEscrowV4BuyerRelease",
    contractId: data.contractId,
    buyerId: data.buyerId,
    sellerId: data.sellerId,
    releaseAddress: data.releaseAddress,
    buyerPublicNonce: data.buyerPublicNonce,
    releaseSighash: data.releaseSighash,
  });
