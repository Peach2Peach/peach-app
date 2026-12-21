import ecc from "@bitcoinerlab/secp256k1";
import { Transaction, initEccLib, payments } from "bitcoinjs-lib";
import { createTestWallet } from "../../../tests/unit/helpers/createTestWallet";
import { getMainAccount } from "../account/getMainAccount";
import { signWithPeachUserKey } from "../account/signWithPeachUserKey";
import { getEscrowWallet } from "../wallet/getEscrowWallet";
import { getNetwork } from "../wallet/getNetwork";
import { setPeachWallet, setWallet } from "../wallet/setWallet";
import { PeachWallet } from "../wallet/PeachWallet";
import { getSingleSigEscrowAddress } from "../wallet/singleSigEscrow";
import { getEscrowV4, verifyEscrowV4 } from "./escrowV4";
import {
  getEscrowV4SellerDataFromSellOfferMessage,
  getEscrowV4SellerDataMessage,
} from "./escrowV4Messages";
import { createEscrowV4SellerData } from "./escrowV4SellerData";
import {
  getOwnEscrowV4LeafWallet,
  getOwnEscrowV4Wallet,
  getSellOfferTradeBuyerWallet,
} from "./escrowV4Wallets";

initEccLib(ecc);

const mockGetOfferDetails = jest.fn();
jest.mock("../peachAPI", () => ({
  peachAPI: {
    public: {
      bitcoin: {
        getFeeEstimate: () =>
          Promise.resolve({ result: { halfHourFee: 2, fastestFee: 3 } }),
      },
    },
    private: {
      offer: {
        getOfferDetails: (...args: unknown[]) => mockGetOfferDetails(...args),
      },
    },
  },
}));
jest.mock("./verifyFundingOutput", () => ({
  verifyFundingOutput: () => Promise.resolve(),
}));
jest.mock("./nonceSeal", () => ({
  sealSellerNonce: () => Promise.resolve("sealed"),
}));
const SELLER_SECRET_HASH = "33".repeat(20);
jest.mock("./escrowSecret", () => ({
  createEscrowSecretWithHash: () =>
    Promise.resolve({
      escrowSecretEncrypted: "encrypted",
      escrowSecretSignature: "signature",
      secretHash: "33".repeat(20),
    }),
}));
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

// the same vector as the server's escrowV4Move.spec.ts
describe("getEscrowV4SellerDataFromSellOfferMessage", () => {
  it("builds the seller data message of a Sell Offer trade with a fixed key order", () => {
    expect(
      getEscrowV4SellerDataFromSellOfferMessage({
        moveTxId: "ee",
        originSellOfferId: 42,
        peachFeeAddress: "bcrt1qfee",
        returnAddress: "bcrt1qreturn",
        releaseFeeRate: 3,
        sellerPublicNonce: "aa",
        sellerLeafPublicKey: "02cc",
        sellerPublicKey: "02bb",
        buyerId: "03buyer",
        contractId: "1-2",
      }),
    ).toBe(
      '{"type":"peachEscrowV4SellerDataFromSellOffer","contractId":"1-2",' +
        '"buyerId":"03buyer","sellerPublicKey":"02bb","sellerLeafPublicKey":"02cc",' +
        '"sellerPublicNonce":"aa","releaseFeeRate":3,' +
        '"returnAddress":"bcrt1qreturn","peachFeeAddress":"bcrt1qfee",' +
        '"originSellOfferId":42,"moveTxId":"ee"}',
    );
  });
});

describe("escrow v4 of a trade on a non-VIP Sell Offer", () => {
  const root = createTestWallet();
  setWallet(root);
  const network = getNetwork();
  // both traders are the wallet set above here: only the keys differ
  const userId = getMainAccount(root, "regtest").publicKey.toString("hex");
  const ORIGIN_ID = 42;
  const AMOUNT = 100000;
  const MOVE_FEE = 333;
  const address = (path: string) =>
    payments.p2wpkh({ pubkey: root.derivePath(path).publicKey, network })
      .address as string;
  const returnAddress = address("m/84'/1'/0'/1/7");
  const peachFeeAddress = address("m/84'/1'/0'/0/9");
  setPeachWallet({
    getAddress: () => Promise.resolve({ address: returnAddress, index: 7 }),
  } as unknown as PeachWallet);

  const buyer = getSellOfferTradeBuyerWallet(root, ORIGIN_ID);
  const originWallet = getEscrowWallet(root, String(ORIGIN_ID), 2);
  const preTradeEscrow = {
    txId: "11".repeat(32),
    vout: 0,
    value: AMOUNT + MOVE_FEE,
    moveFee: MOVE_FEE,
  };
  const contract = {
    id: "100-200",
    amount: AMOUNT,
    escrowVersion: 4,
    buyer: { id: userId },
    seller: { id: userId },
    escrowV4: {
      buyerPublicKey: buyer.publicKey.toString("hex"),
      buyerSecretHash: "44".repeat(20),
      peachFeeAddress,
      sellerDataSubmitted: false,
      buyerHasSigned: false,
      originSellOfferId: ORIGIN_ID,
      preTradeEscrow,
    },
  } as unknown as Contract;
  mockGetOfferDetails.mockResolvedValue({
    result: {
      id: String(ORIGIN_ID),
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
        txIds: [preTradeEscrow.txId],
        vouts: [preTradeEscrow.vout],
        amounts: [preTradeEscrow.value],
        expiry: 0,
      },
    },
  });

  /** the contract as the server returns it once it took our data */
  const asSubmitted = (
    data: Awaited<ReturnType<typeof createEscrowV4SellerData>>,
    moveTxId: string,
  ) => {
    const keys = {
      buyerPublicKey: contract.escrowV4!.buyerPublicKey,
      buyerSecretHash: contract.escrowV4!.buyerSecretHash,
      sellerPublicKey: data.sellerPublicKey,
      sellerLeafPublicKey: data.sellerLeafPublicKey,
      sellerSecretHash: SELLER_SECRET_HASH,
    };
    return {
      ...contract,
      escrow: getEscrowV4(keys).address,
      escrowV4: {
        ...contract.escrowV4!,
        ...keys,
        sellerDataSubmitted: true,
        sellerPublicNonce: data.musigPublicNonce,
        returnAddress: data.returnAddress,
        releaseFeeRate: data.releaseFeeRate,
        sellerDataSignature: data.sellerDataSignature,
        moveTxId,
        preTradeEscrow: undefined,
      },
    };
  };

  it("derives both traders' keys from the Sell Offer, not from a Buy Offer", () => {
    // a Buy Offer id on the same contract must not win: the ids overlap
    const withBoth = { ...contract, buyOffer69Id: ORIGIN_ID };
    expect(getOwnEscrowV4Wallet(withBoth, "seller").publicKey).toEqual(
      root.derivePath("m/84'/1'/0'/55'/9'/42'").publicKey,
    );
    expect(getOwnEscrowV4LeafWallet(withBoth, "seller").publicKey).toEqual(
      root.derivePath("m/84'/1'/0'/55'/10'/42'").publicKey,
    );
    expect(getOwnEscrowV4Wallet(withBoth, "buyer").publicKey).toEqual(
      root.derivePath("m/84'/1'/0'/55'/11/42").publicKey,
    );
    expect(getOwnEscrowV4LeafWallet(withBoth, "buyer").publicKey).toEqual(
      buyer.publicKey,
    );
  });

  it("sends the seller's half with the move into the escrow it makes", async () => {
    const data = await createEscrowV4SellerData(contract);

    expect(data.sellerPublicKey).toBe(
      root.derivePath("m/84'/1'/0'/55'/9'/42'").publicKey.toString("hex"),
    );
    expect(data.sellerLeafPublicKey).toBe(
      root.derivePath("m/84'/1'/0'/55'/10'/42'").publicKey.toString("hex"),
    );
    expect(data.moveTx).toBeDefined();
    const move = Transaction.fromHex(data.moveTx!);
    const { output } = getEscrowV4({
      buyerPublicKey: contract.escrowV4!.buyerPublicKey,
      buyerSecretHash: contract.escrowV4!.buyerSecretHash,
      sellerPublicKey: data.sellerPublicKey,
      sellerLeafPublicKey: data.sellerLeafPublicKey,
      sellerSecretHash: SELLER_SECRET_HASH,
    });
    expect(move.outs).toHaveLength(1);
    expect(move.outs[0].script.equals(output)).toBe(true);
    expect(move.outs[0].value).toBe(AMOUNT);

    // both traders accept it: the signed message names the Sell Offer and
    // this very move
    const submitted = asSubmitted(data, move.getId());
    expect(() =>
      verifyEscrowV4(submitted, "buyer", {
        publicKey: buyer.publicKey,
        leafPublicKey: buyer.publicKey,
      }),
    ).not.toThrow();
    expect(() =>
      verifyEscrowV4(submitted, "seller", {
        publicKey: getOwnEscrowV4Wallet(submitted, "seller").publicKey,
        leafPublicKey: getOwnEscrowV4LeafWallet(submitted, "seller").publicKey,
      }),
    ).not.toThrow();
  });

  it("refuses another move, or no Sell Offer, than the seller signed for", async () => {
    const data = await createEscrowV4SellerData(contract);
    const moveTxId = Transaction.fromHex(data.moveTx!).getId();
    const buyerKeys = {
      publicKey: buyer.publicKey,
      leafPublicKey: buyer.publicKey,
    };

    const otherMove = asSubmitted(data, "ab".repeat(32));
    expect(() => verifyEscrowV4(otherMove, "buyer", buyerKeys)).toThrow(
      "INVALID_SELLER_DATA_SIGNATURE",
    );

    // the Buy Offer message, without the Sell Offer and the move, is not what
    // the seller signs on this trade
    const submitted = asSubmitted(data, moveTxId);
    const asBuyOfferTrade = {
      ...submitted,
      escrowV4: {
        ...submitted.escrowV4,
        sellerDataSignature: signWithPeachUserKey(
          getEscrowV4SellerDataMessage({
            contractId: contract.id,
            buyerId: userId,
            sellerPublicKey: data.sellerPublicKey,
            sellerLeafPublicKey: data.sellerLeafPublicKey,
            sellerPublicNonce: data.musigPublicNonce,
            releaseFeeRate: data.releaseFeeRate,
            returnAddress: data.returnAddress,
            peachFeeAddress,
          }),
        ),
      },
    };
    expect(() => verifyEscrowV4(asBuyOfferTrade, "buyer", buyerKeys)).toThrow(
      "INVALID_SELLER_DATA_SIGNATURE",
    );

    // a trade on a Sell Offer with no move yet has no escrow to check
    const noMove = asSubmitted(data, "");
    expect(() => verifyEscrowV4(noMove, "buyer", buyerKeys)).toThrow(
      "ESCROW_NOT_CREATED",
    );
  });
});
