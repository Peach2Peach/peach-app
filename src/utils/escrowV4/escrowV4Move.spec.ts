import ecc from "@bitcoinerlab/secp256k1";
import { Transaction, crypto, initEccLib } from "bitcoinjs-lib";
import { createTestWallet } from "../../../tests/unit/helpers/createTestWallet";
import { getEscrowWallet } from "../wallet/getEscrowWallet";
import { setWallet } from "../wallet/setWallet";
import {
  getSingleSigEscrowAddress,
  getSingleSigEscrowScript,
  toXOnly,
} from "../wallet/singleSigEscrow";
import { getEscrowV4 } from "./escrowV4";
import { createEscrowV4Move, signEscrowV4Move } from "./escrowV4Move";

initEccLib(ecc);

const mockGetOfferDetails = jest.fn();
jest.mock("../peachAPI", () => ({
  peachAPI: {
    private: {
      offer: {
        getOfferDetails: (...args: unknown[]) => mockGetOfferDetails(...args),
      },
    },
  },
}));
const mockVerifyFundingOutput = jest.fn();
jest.mock("./verifyFundingOutput", () => ({
  verifyFundingOutput: (...args: unknown[]) => mockVerifyFundingOutput(...args),
}));
// the oldOfferId declaration check needs the account store: a non-VIP Sell
// Offer is never republished, so it has none
jest.mock("../wallet/getEscrowWalletForOffer", () => ({
  getEscrowWalletForOffer: (offer: { id: string }) =>
    jest
      .requireActual("../wallet/getEscrowWallet")
      .getEscrowWallet(
        jest.requireActual("../wallet/getWallet").getWallet(),
        offer.id,
        2,
      ),
}));

/** computed with the server's PeachBitcoinDisputeEscrow on regtest */
const ESCROW_V4 = getEscrowV4({
  buyerPublicKey:
    "031b84c5567b126440995d3ed5aaba0565d71e1834604819ff9c17f5e9d5dd078f",
  sellerPublicKey:
    "024d4b6cd1361032ca9bd2aeb9d900aa4d45d9ead80ac9423374c451a7254d0766",
  sellerLeafPublicKey:
    "023c72addb4fdf09af94f0c94d7fe92a386a7e70cf8a1d85916386bb2535c7b1b1",
  buyerSecretHash: "a9592ad6e8b4b5042937a3ee0d425d17c40d04b3",
  sellerSecretHash: "eb7d1249ee380c3bcbe709c1554d7fbb30057576",
});
/** the server's buildEscrowV4Move for this funding, address and amount */
const SERVER_MOVE_TX_ID =
  "fd09c1c7b1283507995c42926c423dea308198fbcc825bb4106d68fa73d1497c";

const root = createTestWallet();
setWallet(root);
const ORIGIN_ID = "42";
const originWallet = getEscrowWallet(root, ORIGIN_ID, 2);
const AMOUNT = 100000;
const MOVE_FEE = 555;
const FUNDING = { txId: "11".repeat(32), vout: 1, value: AMOUNT + MOVE_FEE };

const isValidKeyPathSignature = (tx: Transaction, value: number) => {
  const [signature] = tx.ins[0].witness;
  const sighash = tx.hashForWitnessV1(
    0,
    [getSingleSigEscrowScript(originWallet.publicKey)],
    [value],
    Transaction.SIGHASH_DEFAULT,
  );
  const internalKey = toXOnly(originWallet.publicKey);
  const tweaked = ecc.xOnlyPointAddTweak(
    internalKey,
    crypto.taggedHash("TapTweak", internalKey),
  );
  if (!tweaked) return false;
  return ecc.verifySchnorr(sighash, tweaked.xOnlyPubkey, signature);
};

describe("signEscrowV4Move", () => {
  it("builds the very transaction the server builds, signed by the Sell Offer's key", () => {
    const { moveTx, moveTxId } = signEscrowV4Move({
      wallet: originWallet,
      funding: FUNDING,
      escrowOutput: ESCROW_V4.output,
      amount: AMOUNT,
    });

    // the server compares txids: same version, locktime, input, sequence and
    // output, whatever the witness
    expect(moveTxId).toBe(SERVER_MOVE_TX_ID);
    const tx = Transaction.fromHex(moveTx);
    expect(tx.getId()).toBe(moveTxId);
    expect(tx.version).toBe(2);
    expect(tx.locktime).toBe(0);
    expect(tx.ins).toHaveLength(1);
    expect(tx.ins[0].sequence).toBe(0xfffffffd);
    expect(tx.ins[0].index).toBe(FUNDING.vout);
    expect(tx.outs).toHaveLength(1);
    expect(tx.outs[0].value).toBe(AMOUNT);
    expect(tx.outs[0].script.equals(ESCROW_V4.output)).toBe(true);
    // one 64 byte SIGHASH_DEFAULT signature, key path
    expect(tx.ins[0].witness).toHaveLength(1);
    expect(tx.ins[0].witness[0]).toHaveLength(64);
    expect(isValidKeyPathSignature(tx, FUNDING.value)).toBe(true);
  });

  it("refuses a move that would pay all of the escrow, or more, to the trade", () => {
    for (const amount of [FUNDING.value, FUNDING.value + 1, 0]) {
      expect(() =>
        signEscrowV4Move({
          wallet: originWallet,
          funding: FUNDING,
          escrowOutput: ESCROW_V4.output,
          amount,
        }),
      ).toThrow("INVALID_MOVE");
    }
  });
});

describe("createEscrowV4Move", () => {
  const contract = {
    id: "77-88",
    amount: AMOUNT,
    escrowV4: {
      originSellOfferId: Number(ORIGIN_ID),
      preTradeEscrow: { ...FUNDING, moveFee: MOVE_FEE },
    },
  } as unknown as Contract;
  const origin = {
    id: ORIGIN_ID,
    type: "ask",
    escrowVersion: 5,
    derivationPathVersion: 2,
    contractId: contract.id,
    amount: AMOUNT,
    moveFee: MOVE_FEE,
    refunded: false,
    escrow: getSingleSigEscrowAddress(originWallet.publicKey),
    publicKey: originWallet.publicKey.toString("hex"),
    funding: {
      status: "FUNDED",
      txIds: [FUNDING.txId],
      vouts: [FUNDING.vout],
      amounts: [FUNDING.value],
      expiry: 0,
    },
  };

  beforeEach(() => {
    mockGetOfferDetails.mockReset();
    mockVerifyFundingOutput.mockReset().mockResolvedValue(undefined);
  });

  it("signs the move once the Sell Offer and its funding check out", async () => {
    mockGetOfferDetails.mockResolvedValue({ result: origin });

    const { moveTxId } = await createEscrowV4Move(contract, ESCROW_V4.output);

    expect(moveTxId).toBe(SERVER_MOVE_TX_ID);
    expect(mockGetOfferDetails).toHaveBeenCalledWith({ offerId: ORIGIN_ID });
    // the funding is checked on our own node, against our own escrow script
    const [{ funding, escrowOutput, amount }] =
      mockVerifyFundingOutput.mock.calls[0];
    expect(funding).toEqual({
      txIds: [FUNDING.txId],
      vouts: [FUNDING.vout],
      amounts: [FUNDING.value],
    });
    expect(
      escrowOutput.equals(getSingleSigEscrowScript(originWallet.publicKey)),
    ).toBe(true);
    expect(amount).toBe(FUNDING.value);
  });

  const refuses = async (
    changedOrigin: object,
    changedContract: Partial<Contract> = {},
  ) => {
    mockGetOfferDetails.mockResolvedValue({
      result: { ...origin, ...changedOrigin },
    });
    await expect(
      createEscrowV4Move(
        { ...contract, ...changedContract } as Contract,
        ESCROW_V4.output,
      ),
    ).rejects.toThrow("INVALID_MOVE");
    expect(mockVerifyFundingOutput).not.toHaveBeenCalled();
  };

  it("refuses a Sell Offer of another contract", () =>
    refuses({ contractId: "1-2" }));
  it("refuses a Sell Offer of another amount", () =>
    refuses({ amount: AMOUNT + 1 }));
  it("refuses a Sell Offer that isn't a non-VIP one", () =>
    refuses({ escrowVersion: 2 }));
  it("refuses a Sell Offer that was already moved or refunded", async () => {
    await refuses({ moveTxId: "ab".repeat(32) });
    await refuses({ refunded: true });
  });
  it("refuses a move fee above what the server can set", () =>
    refuses({ moveFee: 1111 }));
  it("refuses a value that isn't the amount plus the Sell Offer's move fee", () =>
    refuses({ moveFee: MOVE_FEE + 1 }));
  it("refuses another outpoint than the Sell Offer's funding", async () => {
    await refuses({
      funding: { ...origin.funding, txIds: ["22".repeat(32)] },
    });
    await refuses({ funding: { ...origin.funding, vouts: [0] } });
    await refuses({ funding: { ...origin.funding, status: "MEMPOOL" } });
  });
  it("refuses a Sell Offer whose escrow isn't made with our own key", () =>
    refuses({ escrow: ESCROW_V4.address }));
  it("refuses a contract whose move data doesn't match the Sell Offer", () =>
    refuses({}, {
      escrowV4: {
        ...contract.escrowV4,
        preTradeEscrow: {
          ...FUNDING,
          value: FUNDING.value + 1,
          moveFee: MOVE_FEE,
        },
      },
    } as Partial<Contract>));
});
