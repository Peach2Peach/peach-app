import ecc from "@bitcoinerlab/secp256k1";
import { Psbt, initEccLib } from "bitcoinjs-lib";
import { createTestWallet } from "../../../tests/unit/helpers/createTestWallet";
import { MAX_RELEASE_FEE_RATE } from "../escrowV4/signRelease";
import { getEscrowWallet } from "../wallet/getEscrowWallet";
import { getNetwork } from "../wallet/getNetwork";
import { signAndFinalizeEscrowPSBT } from "../wallet/signEscrowPSBT";
import {
  getSingleSigEscrowAddress,
  getSingleSigEscrowScript,
  toXOnly,
} from "../wallet/singleSigEscrow";
import { verifySingleSigReleasePSBT } from "./verifySingleSigReleasePSBT";

initEccLib(ecc);

const TXID = "ab".repeat(32);
const OTHER_TXID = "cd".repeat(32);
const BUYER =
  "bcrt1q348u075ehsuk0rz9lat22zrhlpgspj4twmt3m3pf0e5jjdm98u4qpet6g7";

describe("verifySingleSigReleasePSBT", () => {
  const wallet = getEscrowWallet(createTestWallet(), "1");
  const script = getSingleSigEscrowScript(wallet.publicKey);
  const other = getSingleSigEscrowAddress(wallet.publicKey);

  const buildPSBT = (
    outputs: [address: string, value: number][],
    inputs: { hash: string; value?: number }[] = [
      { hash: TXID, value: 100000 },
    ],
  ) => {
    const psbt = new Psbt({ network: getNetwork() });
    inputs.forEach(({ hash, value }) =>
      psbt.addInput({
        hash,
        index: 0,
        tapInternalKey: toXOnly(wallet.publicKey),
        ...(value !== undefined && { witnessUtxo: { script, value } }),
      }),
    );
    outputs.forEach(([address, value]) => psbt.addOutput({ address, value }));
    return psbt;
  };
  const check = (psbt: Psbt, releaseAddress?: string) => () =>
    verifySingleSigReleasePSBT(psbt, [TXID], releaseAddress);

  /** 1 taproot input, 1 P2WSH output */
  const ONE_OUTPUT_VSIZE = 111;
  /** same, plus the P2TR fee output */
  const TWO_OUTPUTS_VSIZE = 154;

  it("matches the size of the signed transaction", () => {
    const sizes = [
      buildPSBT([[BUYER, 99000]]),
      buildPSBT([
        [BUYER, 97000],
        [other, 2000],
      ]),
    ].map((psbt) =>
      signAndFinalizeEscrowPSBT(psbt, wallet, {
        escrowVersion: 2,
      }).virtualSize(),
    );
    expect(sizes).toEqual([ONE_OUTPUT_VSIZE, TWO_OUTPUTS_VSIZE]);
  });

  it("accepts a single output up to the maximum mining fee rate", () => {
    const highest = 100000 - ONE_OUTPUT_VSIZE * MAX_RELEASE_FEE_RATE;
    expect(check(buildPSBT([[BUYER, highest]]), BUYER)).not.toThrow();
    expect(check(buildPSBT([[BUYER, highest - 1]]), BUYER)).toThrow(
      "INVALID_OUTPUT",
    );
  });

  it("applies the maximum mining fee rate with 2 outputs", () => {
    const highest = 98000 - TWO_OUTPUTS_VSIZE * MAX_RELEASE_FEE_RATE;
    const withBuyer = (value: number) =>
      buildPSBT([
        [BUYER, value],
        [other, 2000],
      ]);
    expect(check(withBuyer(highest), BUYER)).not.toThrow();
    expect(check(withBuyer(highest - 1), BUYER)).toThrow("INVALID_OUTPUT");
  });

  it("accepts a 20k sats trade with a 2% fee at the maximum mining fee rate", () => {
    const psbt = buildPSBT(
      [
        [BUYER, 20000 - 400 - TWO_OUTPUTS_VSIZE * MAX_RELEASE_FEE_RATE],
        [other, 400],
      ],
      [{ hash: TXID, value: 20000 }],
    );
    expect(check(psbt, BUYER)).not.toThrow();
  });

  it("accepts exactly 90% after the mining fee, in either position", () => {
    const buyer: [string, number] = [BUYER, 89100];
    const fee: [string, number] = [other, 9900];
    expect(check(buildPSBT([buyer, fee]), BUYER)).not.toThrow();
    expect(check(buildPSBT([fee, buyer]), BUYER)).not.toThrow();
  });

  it("rejects less than 90% after the mining fee", () => {
    const psbt = buildPSBT([
      [BUYER, 89099],
      [other, 9901],
    ]);
    expect(check(psbt, BUYER)).toThrow("INVALID_OUTPUT");
  });

  it("rejects outputs worth more than the inputs", () => {
    expect(check(buildPSBT([[BUYER, 100001]]), BUYER)).toThrow(
      "INVALID_OUTPUT",
    );
  });

  it("rejects more than 2 outputs", () => {
    const psbt = buildPSBT([
      [BUYER, 97000],
      [other, 1000],
      [other, 1000],
    ]);
    expect(check(psbt, BUYER)).toThrow("INVALID_OUTPUT");
  });

  it("counts all inputs", () => {
    const psbt = buildPSBT(
      [
        [BUYER, 97000],
        [other, 100000],
      ],
      [
        { hash: TXID, value: 100000 },
        { hash: OTHER_TXID, value: 100000 },
      ],
    );
    expect(check(psbt, BUYER)).toThrow("INVALID_OUTPUT");
  });

  it("rejects when an input amount is unknown", () => {
    const psbt = buildPSBT(
      [
        [BUYER, 97000],
        [other, 2000],
      ],
      [{ hash: TXID }],
    );
    expect(check(psbt, BUYER)).toThrow("INVALID_INPUT");
  });

  it("keeps the input and buyer address checks", () => {
    expect(
      check(
        buildPSBT([[BUYER, 97000]], [{ hash: OTHER_TXID, value: 100000 }]),
        BUYER,
      ),
    ).toThrow("INVALID_INPUT");
    expect(check(buildPSBT([[other, 97000]]), BUYER)).toThrow(
      "RETURN_ADDRESS_MISMATCH",
    );
  });

  it("rejects a missing release address", () => {
    expect(check(buildPSBT([[BUYER, 97000]]))).toThrow("MISSING_DATA");
  });
});
