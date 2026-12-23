import { EscrowV4SellerData } from "../../../peach-api/src/@types/offer";
import { signWithPeachUserKey } from "../account/signWithPeachUserKey";
import { getRandom } from "../crypto/getRandom";
import { peachAPI } from "../peachAPI";
import { AddressIndex } from "../wallet/bdkShim";
import { getWallet } from "../wallet/getWallet";
import { peachWallet } from "../wallet/setWallet";
import { getEscrowV4, isEscrowV4 } from "./escrowV4";
import { createEscrowV4Move } from "./escrowV4Move";
import {
  getEscrowV4SellerDataFromSellOfferMessage,
  getEscrowV4SellerDataMessage,
} from "./escrowV4Messages";
import { createEscrowSecretWithHash } from "./escrowSecret";
import { saveEscrowV4RecoveryData } from "./escrowV4Recovery";
import {
  getOriginSellOfferId,
  getOwnEscrowV4LeafWallet,
  getOwnEscrowV4Wallet,
} from "./escrowV4Wallets";
import { musig } from "./musig";
import { sealSellerNonce } from "./nonceSeal";
import { MAX_RELEASE_FEE_RATE } from "./signRelease";

const SESSION_ID_BYTES = 32;
const MIN_FEE_RATE = 1;
/**
 * the server refuses a rate at which the release would cost more than this
 * share of the amount, counting the largest release there can be, in vbytes
 * (MAX_RELEASE_MINING_FEE_SHARE and MAX_RELEASE_VSIZE there: keep them equal)
 */
const MAX_RELEASE_MINING_FEE_SHARE = 0.1;
const MAX_RELEASE_VSIZE = 142;

type SellerDataContract = Pick<
  Contract,
  "id" | "escrowVersion" | "escrowV4" | "buyOffer69Id" | "buyer" | "amount"
>;

/** true when the contract waits for us, the seller, to send the escrow data */
export const needsEscrowV4SellerData = (
  contract: Pick<
    Contract,
    "escrowVersion" | "escrowV4" | "escrow" | "canceled"
  >,
) =>
  isEscrowV4(contract) &&
  !contract.canceled &&
  !contract.escrow &&
  !!contract.escrowV4 &&
  !contract.escrowV4.sellerDataSubmitted;

/**
 * @description the release fee rate we commit to now, for a release that may
 * happen days later: the half hour estimate, lowered on a small trade so that
 * the mining fee stays within the share the server accepts. Too low a rate can't be bumped by
 * us, but the buyer can always speed up the release with their own output.
 */
export const getReleaseFeeRate = async (amount: number) => {
  const { result: fees } = await peachAPI.public.bitcoin.getFeeEstimate();
  if (!fees) throw new Error("MISSING_DATA");
  const highestForAmount = Math.floor(
    (amount * MAX_RELEASE_MINING_FEE_SHARE) / MAX_RELEASE_VSIZE,
  );
  return Math.max(
    MIN_FEE_RATE,
    Math.min(
      MAX_RELEASE_FEE_RATE,
      highestForAmount,
      Math.ceil(fees.halfHourFee),
    ),
  );
};

/**
 * @description our part of an escrow v4, made on this phone once the contract
 * exists: our two keys (fully hardened, one pair per Buy Offer, or per Sell
 * Offer on a trade on a non-VIP Sell Offer), a dispute secret, a MuSig2 nonce
 * whose secret half leaves the phone only sealed, our return address and the
 * release fee rate, all signed with our Peach ID key together with the Peach
 * fee address of the release. From then on we only ever sign the one release
 * this data allows.
 *
 * On a trade on a non-VIP Sell Offer it also holds the move of that offer's
 * escrow into this escrow v4, which we build from our own data and the
 * buyer's half: the signed message then names the Sell Offer and the move.
 */
export const createEscrowV4SellerData = async (
  contract: SellerDataContract,
): Promise<EscrowV4SellerData> => {
  if (!isEscrowV4(contract) || !contract.escrowV4) throw Error("MISSING_DATA");
  const { peachFeeAddress, sellerDataSubmitted } = contract.escrowV4;
  if (sellerDataSubmitted) throw Error("ESCROW_ALREADY_CREATED");
  const originSellOfferId = getOriginSellOfferId(contract);
  if (
    !peachFeeAddress ||
    (contract.buyOffer69Id === undefined && originSellOfferId === undefined)
  ) {
    throw Error("MISSING_DATA");
  }
  if (!peachWallet) throw Error("Peach Wallet not ready");

  const rootWallet = getWallet();
  const escrowWallet = getOwnEscrowV4Wallet(contract, "seller");
  if (!escrowWallet.privateKey) throw Error("MISSING_DATA");
  const sellerPublicKey = escrowWallet.publicKey.toString("hex");
  const sellerLeafPublicKey = getOwnEscrowV4LeafWallet(
    contract,
    "seller",
  ).publicKey.toString("hex");

  const nonce = musig.nonceGenExtractable({
    sessionId: await getRandom(SESSION_ID_BYTES),
    secretKey: escrowWallet.privateKey,
    publicKey: escrowWallet.publicKey,
  });
  const musigPublicNonce = Buffer.from(nonce.publicNonce).toString("hex");
  const musigSecretNonceSealed = await sealSellerNonce({
    wallet: rootWallet,
    contractId: contract.id,
    publicNonce: musigPublicNonce,
    secretNonce: nonce.secretNonce,
  });

  const [{ address: returnAddress }, releaseFeeRate, secret] =
    await Promise.all([
      peachWallet.getAddress(AddressIndex.LastUnused, "internal"),
      getReleaseFeeRate(contract.amount),
      createEscrowSecretWithHash(),
    ]);
  const { secretHash, ...escrowSecret } = secret;

  const sellerData = {
    contractId: contract.id,
    buyerId: contract.buyer.id,
    sellerPublicKey,
    sellerLeafPublicKey,
    sellerPublicNonce: musigPublicNonce,
    releaseFeeRate,
    returnAddress,
    peachFeeAddress,
  };

  let move: { moveTx: string; moveTxId: string } | undefined;
  if (originSellOfferId !== undefined) {
    // the escrow v4 as the server will make it from what we send: our keys
    // and secret, and the buyer's half it already has. The move pays exactly
    // this output, so a server making another escrow gets a move it can't use
    const { buyerPublicKey, buyerSecretHash } = contract.escrowV4;
    if (
      !buyerPublicKey ||
      !buyerSecretHash ||
      buyerPublicKey === sellerPublicKey ||
      buyerPublicKey.slice(2) === sellerLeafPublicKey.slice(2)
    ) {
      throw Error("INVALID_ESCROW_V4");
    }
    const { output } = getEscrowV4({
      buyerPublicKey,
      buyerSecretHash,
      sellerPublicKey,
      sellerLeafPublicKey,
      sellerSecretHash: secretHash,
    });
    move = await createEscrowV4Move(contract, output);
  }

  // the whole escrow, before it is sent: see escrowV4Recovery
  saveEscrowV4RecoveryData(
    originSellOfferId !== undefined
      ? { sellOfferId: originSellOfferId }
      : { buyOfferId: String(contract.buyOffer69Id) },
    {
      role: "seller",
      contractId: contract.id,
      buyerPublicKey: contract.escrowV4.buyerPublicKey,
      sellerPublicKey,
      sellerLeafPublicKey,
      buyerSecretHash: contract.escrowV4.buyerSecretHash,
      sellerSecretHash: secretHash,
    },
  );

  const sellerDataSignature = signWithPeachUserKey(
    move && originSellOfferId !== undefined
      ? getEscrowV4SellerDataFromSellOfferMessage({
          ...sellerData,
          originSellOfferId,
          moveTxId: move.moveTxId,
        })
      : getEscrowV4SellerDataMessage(sellerData),
  );

  return {
    sellerPublicKey,
    sellerLeafPublicKey,
    ...escrowSecret,
    musigPublicNonce,
    musigSecretNonceSealed,
    returnAddress,
    releaseFeeRate,
    sellerDataSignature,
    ...(move ? { moveTx: move.moveTx } : {}),
  };
};

/** @description sends our part of the escrow v4 of a contract, from the phone */
export const submitEscrowV4SellerData = async (
  contract: SellerDataContract,
) => {
  const data = await createEscrowV4SellerData(contract);
  const { result, error } =
    await peachAPI.private.contract.postEscrowV4SellerData({
      contractId: contract.id,
      ...data,
    });
  if (!result) throw new Error(error?.error || "CREATE_ESCROW_ERROR");
  return result.escrow;
};
