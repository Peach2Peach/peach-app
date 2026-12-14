import { BIP32Interface } from "bip32";
import { Transaction, address as addressUtils } from "bitcoinjs-lib";
import { Contract as ApiContract } from "../../../peach-api/src/@types/contract";
import { isValidPeachUserSignature } from "../account/isValidPeachUserSignature";
import { signWithPeachUserKey } from "../account/signWithPeachUserKey";
import { normalizeAddress } from "../contract/verifyBuyerReleaseAddress";
import { getNetwork } from "../wallet/getNetwork";
import { verifyEscrowV4 } from "./escrowV4";
import { getEscrowV4BuyerReleaseMessage } from "./escrowV4Messages";
import { musig } from "./musig";
import { unsealSellerNonce } from "./nonceSeal";
import { canSignWithNonce, markNonceUsed } from "./usedNonces";

const DUST_LIMIT = 546;
const RBF_SEQUENCE = 0xfffffffd;
const TX_VERSION = 2;
const TX_LOCKTIME = 0;
/** witness of one key path input (count + 64 byte signature) plus marker/flag */
const KEY_PATH_WITNESS_VSIZE = 17;
const MUSIG_PUBLIC_NONCE_BYTES = 66;
/**
 * sat/vB: the highest release fee rate we accept. The seller picks it, and it
 * comes out of the buyer's payout: the server caps it too, but the buyer
 * signs, so the buyer checks it as well
 */
export const MAX_RELEASE_FEE_RATE = 100;

/**
 * the highest share of the amount we accept as Peach fee, consolidation cost
 * included. The percentage comes from the server, which doesn't create a
 * contract above it (MAX_ESCROW_V4_PEACH_FEE there): keep the two equal
 */
export const MAX_PEACH_FEE = 0.1;

export const isPeachFeeAccepted = ({ buyerFee }: { buyerFee: number }) =>
  !(buyerFee > MAX_PEACH_FEE);

/**
 * @description the fee rate of a spend we write ourselves (the claim, the
 * refund): the server's half hour estimate, but never above
 * MAX_RELEASE_FEE_RATE, so a wrong estimate can't burn our coins in fees
 */
export const getCappedFeeRate = (halfHourFee: number) =>
  Math.min(MAX_RELEASE_FEE_RATE, Math.max(1, Math.ceil(halfHourFee)));

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

type Funding = Pick<FundingStatus, "txIds" | "vouts" | "amounts">;

/** throws INVALID_RELEASE when the fee is above MAX_PEACH_FEE */
export const expectedPeachFee = (
  contract: Pick<ApiContract, "amount" | "buyerFee">,
) => {
  if (!isPeachFeeAccepted(contract)) throw Error("INVALID_RELEASE");
  return contract.buyerFee > 0
    ? Math.ceil(contract.amount * contract.buyerFee)
    : 0;
};

/** the message both traders sign: the key path sighash of the one input */
const releaseSighash = (
  tx: Transaction,
  escrowOutput: Buffer,
  amount: number,
) => {
  if (tx.ins.length !== 1) throw Error("MULTIPLE_FUNDING_OUTPUTS");
  return tx.hashForWitnessV1(
    0,
    [escrowOutput],
    [amount],
    Transaction.SIGHASH_DEFAULT,
  );
};

type ReleaseContract = Pick<
  ApiContract,
  "id" | "escrow" | "escrowV4" | "amount" | "buyerFee" | "releaseAddress"
> & {
  buyer: Pick<PublicUser, "id">;
  seller: Pick<PublicUser, "id">;
};

/**
 * @description the one release an escrow v4 allows: the seller fixed the fee
 * rate and the Peach fee address when sending the escrow data, and the buyer's
 * address is bound to the contract. Both traders build it the same way; the
 * seller only signs a transaction identical to this one.
 */
export const buildEscrowV4Release = ({
  funding: { txIds, vouts, amounts },
  releaseAddress,
  peachFeeAddress,
  peachFeeSats,
  feeRate,
}: {
  funding: Funding;
  releaseAddress: string;
  peachFeeAddress: string;
  peachFeeSats: number;
  /** sat/vB, the seller's releaseFeeRate */
  feeRate: number;
}) => {
  if (txIds.length !== 1 || vouts.length !== 1 || amounts.length !== 1) {
    throw Error("MULTIPLE_FUNDING_OUTPUTS");
  }
  const network = getNetwork();
  const build = (miningFee: number) => {
    const payout = amounts[0] - peachFeeSats - miningFee;
    if (payout <= DUST_LIMIT) throw Error("INSUFFICIENT_FUNDS");
    const tx = new Transaction();
    tx.version = TX_VERSION;
    tx.locktime = TX_LOCKTIME;
    tx.addInput(Buffer.from(txIds[0], "hex").reverse(), vouts[0], RBF_SEQUENCE);
    tx.addOutput(addressUtils.toOutputScript(releaseAddress, network), payout);
    if (peachFeeSats > 0) {
      tx.addOutput(
        addressUtils.toOutputScript(peachFeeAddress, network),
        peachFeeSats,
      );
    }
    return tx;
  };
  // the output values don't change the size, so a first pass gives the exact one
  const signedVSize = build(0).virtualSize() + KEY_PATH_WITNESS_VSIZE;
  return build(Math.ceil(signedVSize * feeRate));
};

/**
 * @description the buyer's half of the escrow v4 release, at "payment made":
 * the unsigned release transaction, a MuSig2 partial signature made with
 * DeterministicSign against the seller's public nonce (so nothing is stored),
 * and our Peach ID signature binding the release address, our nonce and the
 * release to this contract.
 */
export const createEscrowV4BuyerRelease = ({
  contract,
  wallet,
  funding,
  releaseAddress,
}: {
  contract: ReleaseContract;
  /** the buyer's Buy Offer key */
  wallet: BIP32Interface;
  funding: Funding;
  releaseAddress: string;
}) => {
  // the fee rate and the Peach fee address come from the seller's signed data
  const escrow = verifyEscrowV4(contract, "buyer", {
    publicKey: wallet.publicKey,
    leafPublicKey: wallet.publicKey,
  });
  const { keys } = escrow;
  // the seller signed it, but it comes out of our payout
  if (keys.releaseFeeRate > MAX_RELEASE_FEE_RATE) {
    throw Error("INVALID_RELEASE");
  }
  const tx = buildEscrowV4Release({
    funding,
    releaseAddress,
    peachFeeAddress: keys.peachFeeAddress,
    // the buyer signs this, so don't take the server's word for the fee
    peachFeeSats: expectedPeachFee(contract),
    feeRate: keys.releaseFeeRate,
  });

  if (!wallet.privateKey) throw Error("MISSING_DATA");
  const msg = releaseSighash(tx, escrow.output, funding.amounts[0]);
  const { sig, publicNonce } = musig.deterministicSign({
    secretKey: wallet.privateKey,
    aggOtherNonce: musig.nonceAgg([Buffer.from(keys.sellerPublicNonce, "hex")]),
    publicKeys: escrow.publicKeys,
    tweaks: [escrow.tweak],
    msg,
  });
  const musigPublicNonce = hex(publicNonce);
  return {
    escrowV4ReleaseTx: tx.toHex(),
    musigPublicNonce,
    musigPartialSignature: hex(sig),
    releaseAddressContractSignature: signWithPeachUserKey(
      getEscrowV4BuyerReleaseMessage({
        contractId: contract.id,
        buyerId: contract.buyer.id,
        sellerId: contract.seller.id,
        // as the server stores it
        releaseAddress: normalizeAddress(releaseAddress),
        buyerPublicNonce: musigPublicNonce,
        releaseSighash: hex(msg),
      }),
    ),
  };
};

/**
 * @description the seller's half, at "payment received". The seller's phone
 * signs in exactly one session with its nonce, ever (one transaction, one
 * public nonce of the buyer):
 * 1. our secret nonce must unseal (only this seed sealed it, for this contract
 *    and this public nonce);
 * 2. our own signed escrow data must check (fee rate, Peach fee address, ...);
 * 3. we build the release ourselves, and it must be byte for byte the one the
 *    server has;
 * 4. the buyer must have signed, with their Peach ID, that release, their
 *    public nonce and the release address, for this contract.
 * The funding output comes from the server: check it first with
 * verifyFundingOutput.
 * We never see the buyer's partial signature: Peach checks it.
 */
export const createEscrowV4SellerSignature = ({
  contract,
  wallet,
  leafPublicKey,
  rootWallet,
  funding,
}: {
  contract: ReleaseContract;
  /** the seller's MuSig2 key */
  wallet: BIP32Interface;
  /** the seller's key for the seller leaf: only checked, nothing is signed
   * with it here */
  leafPublicKey: Buffer;
  /** the seed's root key, which seals our nonces */
  rootWallet: BIP32Interface;
  funding: Funding;
}) => {
  const escrow = verifyEscrowV4(contract, "seller", {
    publicKey: wallet.publicKey,
    leafPublicKey,
  });
  const { keys } = escrow;
  const release = contract.escrowV4?.release;
  if (!release || !contract.releaseAddress) throw Error("MISSING_DATA");
  if (release.sellerPublicNonce !== keys.sellerPublicNonce) {
    throw Error("INVALID_RELEASE");
  }
  const expected = buildEscrowV4Release({
    funding,
    releaseAddress: contract.releaseAddress,
    peachFeeAddress: keys.peachFeeAddress,
    peachFeeSats: expectedPeachFee(contract),
    feeRate: keys.releaseFeeRate,
  });
  if (expected.toHex() !== release.releaseTx.toLowerCase()) {
    throw Error("INVALID_RELEASE");
  }
  const msg = releaseSighash(expected, escrow.output, funding.amounts[0]);
  if (
    !isValidPeachUserSignature(
      getEscrowV4BuyerReleaseMessage({
        contractId: contract.id,
        buyerId: contract.buyer.id,
        sellerId: contract.seller.id,
        releaseAddress: contract.releaseAddress,
        buyerPublicNonce: release.buyerPublicNonce,
        releaseSighash: hex(msg),
      }),
      contract.buyer.id,
      release.releaseAddressContractSignature,
    )
  ) {
    throw Error("INVALID_RELEASE_ADDRESS_SIGNATURE");
  }
  const buyerPublicNonce = Buffer.from(release.buyerPublicNonce, "hex");
  if (buyerPublicNonce.length !== MUSIG_PUBLIC_NONCE_BYTES) {
    throw Error("INVALID_RELEASE");
  }

  // the signature above is the buyer's word: whatever the buyer signed, our
  // nonce signs in one session only
  const session = {
    sellerPublicNonce: keys.sellerPublicNonce,
    buyerPublicNonce: release.buyerPublicNonce,
    msg: hex(msg),
  };
  if (!canSignWithNonce(session)) throw Error("NONCE_ALREADY_USED");
  if (!wallet.privateKey) throw Error("MISSING_DATA");

  const secretNonce = unsealSellerNonce({
    wallet: rootWallet,
    contractId: contract.id,
    publicNonce: keys.sellerPublicNonce,
    sealed: release.sellerSecretNonceSealed,
  });
  const publicNonce = Uint8Array.from(
    Buffer.from(keys.sellerPublicNonce, "hex"),
  );
  // also checks that the secret nonce belongs to the public one
  musig.addExternalNonce(publicNonce, secretNonce);
  const sessionKey = musig.startSigningSession(
    musig.nonceAgg([buyerPublicNonce, publicNonce]),
    msg,
    escrow.publicKeys,
    escrow.tweak,
  );
  // marked before signing: a crash afterwards must not allow a second session
  markNonceUsed(session);
  const sig = musig.partialSign({
    secretKey: wallet.privateKey,
    publicNonce,
    sessionKey,
  });
  return { musigPartialSignature: hex(sig) };
};
