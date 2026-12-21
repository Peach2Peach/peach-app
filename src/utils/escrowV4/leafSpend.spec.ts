import ecc from "@bitcoinerlab/secp256k1";
import {
  Transaction,
  address as addressUtils,
  initEccLib,
  payments,
} from "bitcoinjs-lib";
import { createTestWallet } from "../../../tests/unit/helpers/createTestWallet";
import { getNetwork } from "../wallet/getNetwork";
import { toXOnly } from "../wallet/singleSigEscrow";
import { getEscrowV4 } from "./escrowV4";
import {
  DISPUTE_LEAF_WITNESS_WEIGHT,
  buildEscrowV4LeafSpend,
  signEscrowV4Leaf,
} from "./leafSpend";

initEccLib(ecc);

describe("escrow v4 leaf spends", () => {
  const root = createTestWallet();
  const network = getNetwork();
  const buyer = root.derivePath("m/84'/1'/0'/55'/4/2");
  const seller = root.derivePath("m/84'/1'/0'/55'/5/2");
  const sellerLeaf = root.derivePath("m/84'/1'/0'/55'/8'/2'");
  const escrow = getEscrowV4({
    buyerPublicKey: buyer.publicKey.toString("hex"),
    sellerPublicKey: seller.publicKey.toString("hex"),
    sellerLeafPublicKey: sellerLeaf.publicKey.toString("hex"),
    buyerSecretHash: "11".repeat(20),
    sellerSecretHash: "22".repeat(20),
  });
  const addressOf = (path: string) =>
    payments.p2wpkh({ pubkey: root.derivePath(path).publicKey, network })
      .address as string;
  const payoutAddress = addressOf("m/84'/1'/0'/1/0");
  const feeAddress = addressOf("m/84'/1'/0'/1/1");
  const funding = {
    txIds: ["33".repeat(32), "44".repeat(32)],
    vouts: [0, 3],
    amounts: [50000, 25000],
  };

  it("spends every funding output and pays the rest to output 0", () => {
    const tx = buildEscrowV4LeafSpend({
      funding,
      payoutAddress,
      extraOutputs: [{ address: feeAddress, value: 1500 }],
      feeRate: 2,
    });
    expect(
      tx.ins.map((input) => [
        Buffer.from(input.hash).reverse().toString("hex"),
        input.index,
      ]),
    ).toEqual([
      [funding.txIds[0], 0],
      [funding.txIds[1], 3],
    ]);
    expect(addressUtils.fromOutputScript(tx.outs[0].script, network)).toBe(
      payoutAddress,
    );
    expect(addressUtils.fromOutputScript(tx.outs[1].script, network)).toBe(
      feeAddress,
    );
    expect(tx.outs[1].value).toBe(1500);

    // the fee covers the leaf witnesses Peach adds
    const signedVSize =
      tx.virtualSize() + (2 * DISPUTE_LEAF_WITNESS_WEIGHT + 2) / 4;
    const miningFee = 75000 - tx.outs[0].value - 1500;
    expect(miningFee).toBeGreaterThanOrEqual(signedVSize * 2);
    expect(miningFee).toBeLessThan((signedVSize + 1) * 2 + 1);
  });

  it("refuses a payout at or below dust", () => {
    expect(() =>
      buildEscrowV4LeafSpend({
        funding: { txIds: ["33".repeat(32)], vouts: [0], amounts: [1000] },
        payoutAddress,
        feeRate: 5,
      }),
    ).toThrow("INSUFFICIENT_FUNDS");
  });

  it("signs each input for the given leaf (BIP-342, SIGHASH_DEFAULT)", () => {
    const tx = buildEscrowV4LeafSpend({ funding, payoutAddress, feeRate: 1 });
    const signatures = signEscrowV4Leaf({
      tx,
      escrowOutput: escrow.output,
      amounts: funding.amounts,
      leafHash: escrow.buyerLeafHash,
      wallet: buyer,
    });
    expect(signatures).toHaveLength(2);
    signatures.forEach((signature, i) => {
      expect(signature).toHaveLength(128);
      const hash = tx.hashForWitnessV1(
        i,
        [escrow.output, escrow.output],
        funding.amounts,
        Transaction.SIGHASH_DEFAULT,
        escrow.buyerLeafHash,
      );
      expect(
        ecc.verifySchnorr(
          hash,
          toXOnly(buyer.publicKey),
          Buffer.from(signature, "hex"),
        ),
      ).toBe(true);
    });
  });

  it("a signature for one leaf is useless for the other", () => {
    const tx = buildEscrowV4LeafSpend({ funding, payoutAddress, feeRate: 1 });
    const [signature] = signEscrowV4Leaf({
      tx,
      escrowOutput: escrow.output,
      amounts: funding.amounts,
      leafHash: escrow.sellerLeafHash,
      wallet: seller,
    });
    const buyerLeafHash = tx.hashForWitnessV1(
      0,
      [escrow.output, escrow.output],
      funding.amounts,
      Transaction.SIGHASH_DEFAULT,
      escrow.buyerLeafHash,
    );
    expect(
      ecc.verifySchnorr(
        buyerLeafHash,
        toXOnly(seller.publicKey),
        Buffer.from(signature, "hex"),
      ),
    ).toBe(false);
  });
});
