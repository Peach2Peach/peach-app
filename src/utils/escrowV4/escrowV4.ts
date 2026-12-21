import { opcodes, payments, script } from "bitcoinjs-lib";
import {
  LEAF_VERSION_TAPSCRIPT,
  tapleafHash,
  tapTweakHash,
} from "bitcoinjs-lib/src/payments/bip341";
import { isValidPeachUserSignature } from "../account/isValidPeachUserSignature";
import { getNetwork } from "../wallet/getNetwork";
import {
  getEscrowV4SellerDataFromSellOfferMessage,
  getEscrowV4SellerDataMessage,
} from "./escrowV4Messages";
import { toXOnly } from "../wallet/singleSigEscrow";
import { musig } from "./musig";

export const ESCROW_V4_VERSION = 4;
const SECRET_HASH_BYTES = 20;

export const isEscrowV4 = (
  offerOrContract?: { escrowVersion?: number } | null,
) => offerOrContract?.escrowVersion === ESCROW_V4_VERSION;

type EscrowV4Keys = {
  buyerPublicKey: string;
  /** the seller's MuSig2 key */
  sellerPublicKey: string;
  /** the seller's key for the seller leaf */
  sellerLeafPublicKey: string;
  buyerSecretHash: string;
  sellerSecretHash: string;
};

const leafScript = (secretHash: Buffer, publicKey: Buffer) =>
  script.compile([
    opcodes.OP_HASH160,
    secretHash,
    opcodes.OP_EQUALVERIFY,
    toXOnly(publicKey),
    opcodes.OP_CHECKSIG,
  ]);

/**
 * @description rebuilds the escrow v4 output from its public parts, exactly as
 * the server does:
 *   internal key  MuSig2(buyer, seller)
 *   leaf "buyer"  OP_HASH160 <h(sellerSecret)> OP_EQUALVERIFY <buyer>  OP_CHECKSIG
 *   leaf "seller" OP_HASH160 <h(buyerSecret)>  OP_EQUALVERIFY <sellerLeaf> OP_CHECKSIG
 */
export const getEscrowV4 = (keys: EscrowV4Keys) => {
  const buyerPK = Buffer.from(keys.buyerPublicKey, "hex");
  const sellerPK = Buffer.from(keys.sellerPublicKey, "hex");
  const sellerLeafPK = Buffer.from(keys.sellerLeafPublicKey, "hex");
  const buyerSecretHash = Buffer.from(keys.buyerSecretHash, "hex");
  const sellerSecretHash = Buffer.from(keys.sellerSecretHash, "hex");
  if (
    buyerSecretHash.length !== SECRET_HASH_BYTES ||
    sellerSecretHash.length !== SECRET_HASH_BYTES
  ) {
    throw Error("INVALID_ESCROW_V4");
  }

  const publicKeys = musig
    .keySort([buyerPK, sellerPK])
    .map((key) => Buffer.from(key));
  const internalPubkey = Buffer.from(
    musig.getXOnlyPubkey(musig.keyAgg(publicKeys)),
  );
  const scriptTree: [
    { output: Buffer; version: number },
    { output: Buffer; version: number },
  ] = [
    {
      output: leafScript(sellerSecretHash, buyerPK),
      version: LEAF_VERSION_TAPSCRIPT,
    },
    {
      output: leafScript(buyerSecretHash, sellerLeafPK),
      version: LEAF_VERSION_TAPSCRIPT,
    },
  ];
  const payment = payments.p2tr({
    internalPubkey,
    scriptTree,
    network: getNetwork(),
  });
  if (!payment.address || !payment.output || !payment.hash) {
    throw Error("INVALID_ESCROW_V4");
  }

  return {
    address: payment.address,
    output: Buffer.from(payment.output),
    publicKeys,
    /** what the buyer signs to claim after winning a dispute */
    buyerLeafHash: Buffer.from(tapleafHash(scriptTree[0])),
    /** what the seller signs for a refund: the hash of their own leaf */
    sellerLeafHash: Buffer.from(tapleafHash(scriptTree[1])),
    tweak: {
      tweak: Buffer.from(tapTweakHash(internalPubkey, payment.hash)),
      xOnly: true,
    },
  };
};

/** everything the seller sent and signed, once the seller's phone sent it */
export type SignedEscrowV4 = EscrowV4Keys & {
  sellerPublicNonce: string;
  returnAddress: string;
  releaseFeeRate: number;
  peachFeeAddress: string;
  sellerDataSignature: string;
  /** a trade on a non-VIP Sell Offer: the Sell Offer and the move the seller
   * signed for */
  originSellOfferId?: number;
  moveTxId?: string;
};

/**
 * @description the escrow v4 data of a contract, once the seller sent theirs,
 * with the seller's Peach ID signature checked: neither Peach nor anyone else
 * changed the seller's keys, nonce, return address, release fee rate or the
 * Peach fee address of the release. On a trade on a non-VIP Sell Offer, nor
 * the Sell Offer the keys come from or the move of its escrow.
 * @throws ESCROW_NOT_CREATED before the seller sent the data,
 * INVALID_SELLER_DATA_SIGNATURE when the signature doesn't check
 */
export const getSignedEscrowV4 = (
  contract: Pick<Contract, "id" | "escrowV4"> & {
    buyer: Pick<PublicUser, "id">;
    seller: Pick<PublicUser, "id">;
  },
): SignedEscrowV4 => {
  const data = contract.escrowV4;
  if (!data) throw Error("MISSING_DATA");
  const {
    buyerPublicKey,
    buyerSecretHash,
    sellerPublicKey,
    sellerLeafPublicKey,
    sellerSecretHash,
    sellerPublicNonce,
    returnAddress,
    releaseFeeRate,
    peachFeeAddress,
    sellerDataSignature,
    originSellOfferId,
    moveTxId,
  } = data;
  const isFromSellOffer =
    originSellOfferId !== undefined && originSellOfferId !== null;
  if (
    !data.sellerDataSubmitted ||
    !sellerPublicKey ||
    !sellerLeafPublicKey ||
    !sellerSecretHash ||
    !sellerPublicNonce ||
    !returnAddress ||
    !releaseFeeRate ||
    !peachFeeAddress ||
    !sellerDataSignature ||
    (isFromSellOffer && !moveTxId)
  ) {
    throw Error("ESCROW_NOT_CREATED");
  }
  const sellerData = {
    contractId: contract.id,
    buyerId: contract.buyer.id,
    sellerPublicKey,
    sellerLeafPublicKey,
    sellerPublicNonce,
    releaseFeeRate,
    returnAddress,
    peachFeeAddress,
  };
  const message =
    isFromSellOffer && moveTxId
      ? getEscrowV4SellerDataFromSellOfferMessage({
          ...sellerData,
          originSellOfferId: Number(originSellOfferId),
          moveTxId,
        })
      : getEscrowV4SellerDataMessage(sellerData);
  if (
    !isValidPeachUserSignature(message, contract.seller.id, sellerDataSignature)
  ) {
    throw Error("INVALID_SELLER_DATA_SIGNATURE");
  }
  return {
    buyerPublicKey,
    buyerSecretHash,
    sellerPublicKey,
    sellerLeafPublicKey,
    sellerSecretHash,
    sellerPublicNonce,
    returnAddress,
    releaseFeeRate,
    peachFeeAddress,
    sellerDataSignature,
    ...(isFromSellOffer ? { originSellOfferId, moveTxId } : {}),
  };
};

/** whether two compressed keys (hex) are the same key to a leaf, which commits
 * to the x-only key */
const isSameXOnlyKey = (a: string, b: string) => a.slice(2) === b.slice(2);

/** our own public keys in an escrow v4: the buyer has one key for both */
export type OwnEscrowV4PublicKeys = {
  /** the MuSig2 key */
  publicKey: Buffer;
  /** the key of our own leaf */
  leafPublicKey: Buffer;
};

/**
 * @description the escrow the server told us about is really MuSig2 of the two
 * traders plus the two hashlocked leaves, with our own keys in our own
 * places (the seller: the MuSig2 key and the leaf key), and the seller's part is what the seller signed.
 * Has to pass before the seller funds, the buyer pays, or anyone signs.
 */
export const verifyEscrowV4 = (
  contract: Pick<Contract, "id" | "escrow" | "escrowV4"> & {
    buyer: Pick<PublicUser, "id">;
    seller: Pick<PublicUser, "id">;
  },
  role: "buyer" | "seller",
  own: OwnEscrowV4PublicKeys,
) => {
  const keys = getSignedEscrowV4(contract);
  const [ownKey, ownLeafKey] =
    role === "buyer"
      ? [keys.buyerPublicKey, keys.buyerPublicKey]
      : [keys.sellerPublicKey, keys.sellerLeafPublicKey];
  if (
    ownKey !== own.publicKey.toString("hex") ||
    ownLeafKey !== own.leafPublicKey.toString("hex")
  ) {
    throw Error("ESCROW_KEY_MISMATCH");
  }
  if (
    keys.buyerPublicKey === keys.sellerPublicKey ||
    isSameXOnlyKey(keys.sellerLeafPublicKey, keys.sellerPublicKey) ||
    isSameXOnlyKey(keys.sellerLeafPublicKey, keys.buyerPublicKey)
  ) {
    throw Error("INVALID_ESCROW_V4");
  }
  const escrow = getEscrowV4(keys);
  if (escrow.address !== contract.escrow) {
    throw Error("ESCROW_ADDRESS_MISMATCH");
  }
  return { ...escrow, keys };
};
