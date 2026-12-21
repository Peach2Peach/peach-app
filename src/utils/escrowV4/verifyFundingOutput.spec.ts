import { Transaction, payments } from "bitcoinjs-lib";
import { verifyFundingOutput } from "./verifyFundingOutput";

const mockFetchTransactionHex = jest.fn();
jest.mock("../wallet/setWallet", () => ({
  peachWallet: {
    fetchTransactionHex: (...args: unknown[]) =>
      mockFetchTransactionHex(...args),
  },
}));

const AMOUNT = 100000;
const scriptOf = (byte: string) =>
  payments.p2wpkh({ hash: Buffer.from(byte.repeat(20), "hex") })
    .output as Buffer;
const escrowOutput = scriptOf("aa");

const fundingTx = (script = escrowOutput, value = AMOUNT) => {
  const tx = new Transaction();
  tx.addInput(Buffer.alloc(32, 1), 0);
  tx.addOutput(scriptOf("bb"), 5000);
  tx.addOutput(script, value);
  return tx;
};
const check = (
  tx: Transaction,
  changed: Partial<Pick<FundingStatus, "txIds" | "vouts" | "amounts">> = {},
) =>
  verifyFundingOutput({
    funding: {
      txIds: [tx.getId()],
      vouts: [1],
      amounts: [AMOUNT],
      ...changed,
    },
    escrowOutput,
    amount: AMOUNT,
  });
const nodeHas = (tx: Transaction) =>
  mockFetchTransactionHex.mockResolvedValue(tx.toHex());

describe("verifyFundingOutput", () => {
  beforeEach(() => mockFetchTransactionHex.mockReset());

  it("accepts the output that pays the escrow the amount of the trade", async () => {
    const tx = fundingTx();
    nodeHas(tx);
    await expect(check(tx)).resolves.toBeUndefined();
    expect(mockFetchTransactionHex).toHaveBeenCalledWith(tx.getId());
  });

  it("refuses an output that pays another script or amount", async () => {
    for (const tx of [
      fundingTx(scriptOf("cc")),
      fundingTx(escrowOutput, AMOUNT - 1),
    ]) {
      nodeHas(tx);
      // eslint-disable-next-line no-await-in-loop
      await expect(check(tx)).rejects.toThrow("INVALID_RELEASE");
    }
  });

  it("refuses an output that is not there, or not the escrow's", async () => {
    const tx = fundingTx();
    nodeHas(tx);
    await expect(check(tx, { vouts: [0] })).rejects.toThrow("INVALID_RELEASE");
    await expect(check(tx, { vouts: [2] })).rejects.toThrow("INVALID_RELEASE");
  });

  it("refuses another transaction than the one asked for", async () => {
    nodeHas(fundingTx());
    await expect(
      check(fundingTx(), { txIds: ["11".repeat(32)] }),
    ).rejects.toThrow("INVALID_RELEASE");
  });

  it("refuses another amount, or several outputs, without asking the node", async () => {
    const tx = fundingTx();
    await expect(check(tx, { amounts: [AMOUNT + 1] })).rejects.toThrow(
      "INVALID_RELEASE",
    );
    await expect(
      check(tx, {
        txIds: [tx.getId(), tx.getId()],
        vouts: [0, 1],
        amounts: [5000, AMOUNT],
      }),
    ).rejects.toThrow("MULTIPLE_FUNDING_OUTPUTS");
    expect(mockFetchTransactionHex).not.toHaveBeenCalled();
  });

  it("asks to try again when the node can't be reached", async () => {
    mockFetchTransactionHex.mockRejectedValue(Error("NODE_UNREACHABLE"));
    await expect(check(fundingTx())).rejects.toThrow("FUNDING_CHECK_FAILED");
  });
});
