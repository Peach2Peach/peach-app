import ecc from "@bitcoinerlab/secp256k1";
import { BIP32Interface } from "bip32";
import { Transaction, address as addressUtils } from "bitcoinjs-lib";
import { getNetwork } from "../wallet/getNetwork";

const DUST_LIMIT = 546;
const RBF_SEQUENCE = 0xfffffffd;
const TX_VERSION = 2;
const MIN_FEE_RATE = 1;
const WITNESS_SCALE_FACTOR = 4;
/** segwit marker and flag */
const SEGWIT_MARKER_WEIGHT = 2;
/**
 * witness of one leaf input: item count, signature, the other party's secret,
 * the leaf script and the control block
 */
export const DISPUTE_LEAF_WITNESS_WEIGHT = 211;

type Funding = Pick<FundingStatus, "txIds" | "vouts" | "amounts">;

/**
 * @description an unsigned transaction spending every funding output of an
 * escrow v4 through one of its leaves: everything but the mining fee and the
 * given extra outputs goes to the payout address, as output 0. The mining fee
 * is counted on the size the transaction has once Peach added the witnesses.
 */
export const buildEscrowV4LeafSpend = ({
  funding: { txIds, vouts, amounts },
  payoutAddress,
  extraOutputs = [],
  feeRate,
}: {
  funding: Funding;
  payoutAddress: string;
  extraOutputs?: { address: string; value: number }[];
  /** sat/vB */
  feeRate: number;
}) => {
  if (
    txIds.length === 0 ||
    vouts.length !== txIds.length ||
    amounts.length !== txIds.length
  ) {
    throw Error("MISSING_DATA");
  }
  const network = getNetwork();
  const total = amounts.reduce((sum, amount) => sum + amount, 0);
  const extra = extraOutputs.reduce((sum, { value }) => sum + value, 0);

  const build = (miningFee: number) => {
    const payout = total - extra - miningFee;
    if (payout <= DUST_LIMIT) throw Error("INSUFFICIENT_FUNDS");
    const tx = new Transaction();
    tx.version = TX_VERSION;
    txIds.forEach((txId, i) =>
      tx.addInput(Buffer.from(txId, "hex").reverse(), vouts[i], RBF_SEQUENCE),
    );
    tx.addOutput(addressUtils.toOutputScript(payoutAddress, network), payout);
    extraOutputs.forEach(({ address, value }) =>
      tx.addOutput(addressUtils.toOutputScript(address, network), value),
    );
    return tx;
  };
  // the output values don't change the size, so a first pass gives the exact one
  const signedVSize = Math.ceil(
    build(0).virtualSize() +
      (txIds.length * DISPUTE_LEAF_WITNESS_WEIGHT + SEGWIT_MARKER_WEIGHT) /
        WITNESS_SCALE_FACTOR,
  );
  return build(Math.ceil(signedVSize * Math.max(MIN_FEE_RATE, feeRate)));
};

/**
 * @description our signature of each input for one leaf of the escrow (BIP-342
 * script path, SIGHASH_DEFAULT). Peach adds the leaf script and the other
 * party's secret.
 */
export const signEscrowV4Leaf = ({
  tx,
  escrowOutput,
  amounts,
  leafHash,
  wallet,
}: {
  tx: Transaction;
  /** the escrow's output script, the same for every input */
  escrowOutput: Buffer;
  /** the value of each input, in input order */
  amounts: number[];
  leafHash: Buffer;
  /** the key of our leaf: untweaked, as the leaf commits to it */
  wallet: BIP32Interface;
}) => {
  const { privateKey } = wallet;
  if (!privateKey) throw Error("MISSING_DATA");
  if (amounts.length !== tx.ins.length) throw Error("MISSING_DATA");
  const scripts = tx.ins.map(() => escrowOutput);
  return tx.ins.map((_input, i) =>
    Buffer.from(
      ecc.signSchnorr(
        tx.hashForWitnessV1(
          i,
          scripts,
          amounts,
          Transaction.SIGHASH_DEFAULT,
          leafHash,
        ),
        privateKey,
      ),
    ).toString("hex"),
  );
};
