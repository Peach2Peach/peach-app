import { Psbt } from "bitcoinjs-lib";
import { MAX_RELEASE_FEE_RATE } from "../escrowV4/signRelease";
import { getTaprootKeySpendVsize } from "../wallet/getTaprootKeySpendVsize";
import { normalizeAddress } from "./verifyBuyerReleaseAddress";
import { verifyReleasePSBT } from "./verifyReleasePSBT";

/** the buyer's payout and, optionally, the Peach fee */
const MAX_OUTPUTS = 2;
/** share the buyer must get of what is left after the mining fee */
const MIN_BUYER_PERCENTAGE = 90;
const HUNDRED_PERCENT = 100;

/**
 * @description checks the release PSBT of an escrow the seller signs alone.
 * Paying the buyer's address is not enough if most of the escrow goes
 * elsewhere, so on top of the usual checks:
 * - it has at most 2 outputs;
 * - its mining fee rate is at most MAX_RELEASE_FEE_RATE;
 * - the buyer gets at least 90% of the inputs minus the mining fee. The fee is
 *   left out because it doesn't depend on the amount: counting it would block
 *   small trades when fees are high.
 */
export function verifySingleSigReleasePSBT(
  psbt: Psbt,
  txIds: string[],
  releaseAddress?: string,
) {
  // without it we can't tell which output is the buyer's
  if (!releaseAddress) throw Error("MISSING_DATA");
  verifyReleasePSBT(psbt, txIds, releaseAddress);

  const outputs = psbt.txOutputs;
  if (outputs.length > MAX_OUTPUTS) throw Error("INVALID_OUTPUT");

  // a taproot signature commits to these amounts, so they can't lie about a
  // valid spend
  const inputTotal = psbt.data.inputs.reduce((total, { witnessUtxo }) => {
    if (!witnessUtxo) throw Error("INVALID_INPUT");
    return total + witnessUtxo.value;
  }, 0);
  // what is left of the inputs after the mining fee
  const outputTotal = outputs.reduce((total, { value }) => total + value, 0);

  const miningFee = inputTotal - outputTotal;
  const vsize = getTaprootKeySpendVsize(psbt.inputCount, outputs);
  if (miningFee < 0 || miningFee > vsize * MAX_RELEASE_FEE_RATE) {
    throw Error("INVALID_OUTPUT");
  }

  const expected = normalizeAddress(releaseAddress);
  const buyerOutput = outputs.find(
    ({ address }) => !!address && normalizeAddress(address) === expected,
  );
  if (
    !buyerOutput ||
    buyerOutput.value * HUNDRED_PERCENT < outputTotal * MIN_BUYER_PERCENTAGE
  ) {
    throw Error("INVALID_OUTPUT");
  }
}
