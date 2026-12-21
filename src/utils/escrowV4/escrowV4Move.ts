import { BIP32Interface } from "bip32";
import { Psbt } from "bitcoinjs-lib";
import { PRE_TRADE_ESCROW_VERSION } from "../../../peach-api/src/constants";
import { MAX_MOVE_FEE } from "../offer/moveFee";
import { isValidSellOfferEscrow } from "../offer/verifySellOfferEscrow";
import { peachAPI } from "../peachAPI";
import { getEscrowWalletForOffer } from "../wallet/getEscrowWalletForOffer";
import { getNetwork } from "../wallet/getNetwork";
import {
  getSingleSigEscrowScript,
  signSingleSigEscrowInput,
  toXOnly,
} from "../wallet/singleSigEscrow";
import { verifyFundingOutput } from "./verifyFundingOutput";

/** the move the server accepts, and nothing else: see the server's
 * escrowV4Move. Keep these equal */
const MOVE_TX_VERSION = 2;
const MOVE_TX_LOCKTIME = 0;
/** RBF signalling, as the other single-sig escrow spends */
const MOVE_TX_INPUT_SEQUENCE = 0xfffffffd;

type MoveContract = Pick<Contract, "id" | "amount" | "escrowV4">;
type PreTradeEscrow = NonNullable<
  NonNullable<Contract["escrowV4"]>["preTradeEscrow"]
>;

/** our own non-VIP Sell Offer, linked to this contract, of its amount, not
 * moved or refunded yet, with its escrow made by our own key */
const isOriginOfContract = (
  sellOffer: SellOffer,
  originSellOfferId: string,
  contract: MoveContract,
) =>
  String(sellOffer.id) === originSellOfferId &&
  sellOffer.escrowVersion === PRE_TRADE_ESCROW_VERSION &&
  sellOffer.contractId === contract.id &&
  sellOffer.amount === contract.amount &&
  !sellOffer.refunded &&
  !sellOffer.moveTxId &&
  isValidSellOfferEscrow(sellOffer, sellOffer.escrow);

/** what the server says the move spends is the Sell Offer's own funding: one
 * confirmed output of the amount plus the Sell Offer's move fee, which is no
 * more than the server can set */
const isOriginFunding = (
  { funding, moveFee }: SellOffer,
  preTradeEscrow: PreTradeEscrow,
  amount: number,
) =>
  typeof moveFee === "number" &&
  moveFee > 0 &&
  moveFee <= MAX_MOVE_FEE &&
  preTradeEscrow.moveFee === moveFee &&
  preTradeEscrow.value === amount + moveFee &&
  funding.status === "FUNDED" &&
  funding.txIds.length === 1 &&
  funding.txIds[0] === preTradeEscrow.txId &&
  funding.vouts[0] === preTradeEscrow.vout &&
  funding.amounts[0] === preTradeEscrow.value;

/**
 * @description a non-VIP Sell Offer (escrowVersion 5) that we checked
 * ourselves can be moved into this contract's escrow v4: our own offer, linked
 * to this contract, of the contract's amount, and the escrow it funded is the
 * one our own key makes. The outpoint, value and move fee the server gives in
 * the contract must be that offer's own.
 * @throws INVALID_MOVE when anything doesn't match
 */
const getMovableOrigin = async (contract: MoveContract) => {
  const originSellOfferId = contract.escrowV4?.originSellOfferId;
  const preTradeEscrow = contract.escrowV4?.preTradeEscrow;
  if (originSellOfferId === undefined || !preTradeEscrow) {
    throw Error("MISSING_DATA");
  }

  // the owner's view of the offer: a buyer's id would be refused here
  const { result: origin, error } =
    await peachAPI.private.offer.getOfferDetails({
      offerId: String(originSellOfferId),
    });
  if (!origin) throw Error(error?.error || "MISSING_DATA");
  if (origin.type !== "ask") throw Error("INVALID_MOVE");
  const sellOffer = origin as SellOffer;

  if (
    !isOriginOfContract(sellOffer, String(originSellOfferId), contract) ||
    !isOriginFunding(sellOffer, preTradeEscrow, contract.amount)
  ) {
    throw Error("INVALID_MOVE");
  }

  // also checks a republished offer's key declaration: never sign with the key
  // of another offer
  const wallet = await getEscrowWalletForOffer(sellOffer);
  return { sellOffer, preTradeEscrow, wallet };
};

/**
 * @description the one move the server accepts, built and signed here: the
 * Sell Offer's escrow, whole, into the contract's escrow v4, the contract's
 * amount exactly, the rest (the move fee the seller funded) to miners. No
 * change output, no timelock.
 */
export const signEscrowV4Move = ({
  wallet,
  funding,
  escrowOutput,
  amount,
}: {
  /** the Sell Offer's escrow key */
  wallet: BIP32Interface;
  funding: { txId: string; vout: number; value: number };
  /** the output script of the contract's escrow v4 */
  escrowOutput: Buffer;
  amount: number;
}) => {
  if (amount <= 0 || amount >= funding.value) throw Error("INVALID_MOVE");

  const psbt = new Psbt({ network: getNetwork() });
  psbt.setVersion(MOVE_TX_VERSION);
  psbt.setLocktime(MOVE_TX_LOCKTIME);
  psbt.addInput({
    hash: funding.txId,
    index: funding.vout,
    sequence: MOVE_TX_INPUT_SEQUENCE,
    witnessUtxo: {
      script: getSingleSigEscrowScript(wallet.publicKey),
      value: funding.value,
    },
    tapInternalKey: toXOnly(wallet.publicKey),
  });
  psbt.addOutput({ script: escrowOutput, value: amount });

  signSingleSigEscrowInput(psbt, 0, wallet);
  psbt.finalizeAllInputs();
  const tx = psbt.extractTransaction();
  return { moveTx: tx.toHex(), moveTxId: tx.getId() };
};

/**
 * @description on a trade on a non-VIP Sell Offer: checks the Sell Offer and
 * its funding against our own data and our own node, then signs the move of
 * its escrow into the escrow v4 we just made (escrowOutput).
 */
export const createEscrowV4Move = async (
  contract: MoveContract,
  escrowOutput: Buffer,
) => {
  const { preTradeEscrow, wallet } = await getMovableOrigin(contract);
  const funding = {
    txId: preTradeEscrow.txId,
    vout: preTradeEscrow.vout,
    value: preTradeEscrow.value,
  };
  await verifyFundingOutput({
    funding: {
      txIds: [funding.txId],
      vouts: [funding.vout],
      amounts: [funding.value],
    },
    escrowOutput: getSingleSigEscrowScript(wallet.publicKey),
    amount: funding.value,
  });
  return signEscrowV4Move({
    wallet,
    funding,
    escrowOutput,
    amount: contract.amount,
  });
};
