import { NETWORK } from "@env";
import ecc from "@bitcoinerlab/secp256k1";
import BIP32Factory from "bip32";
import { networks } from "bitcoinjs-lib";
import OpenPGP from "react-native-fast-openpgp";
import { createTestWallet } from "../../../../tests/unit/helpers/createTestWallet";
import { getMainAccount } from "../../../utils/account/getMainAccount";
import { signMessageWithWallet } from "../../../utils/account/signMessageWithWallet";
import { signAndEncrypt } from "../../../utils/pgp/signAndEncrypt";
import {
  countersignBuyOfferTradeDetails,
  createBuyOfferTradeDetails,
} from "./buyOfferTradeDetails";

jest.mock("../../../utils/account/account", () => ({
  useAccountStore: {
    getState: () => ({
      account: { pgp: { publicKey: "buyerPgp", privateKey: "buyerPrivate" } },
    }),
  },
}));
jest.mock("../../../utils/pgp/signAndEncrypt", () => ({
  signAndEncrypt: jest.fn(),
}));

const buyerWallet = createTestWallet();
const buyerId = getMainAccount(buyerWallet, NETWORK).publicKey.toString("hex");
const sellerWallet = BIP32Factory(ecc).fromSeed(
  Buffer.alloc(32, 2),
  networks.regtest,
);
const sellerId = getMainAccount(sellerWallet, NETWORK).publicKey.toString(
  "hex",
);
const buyer = {
  id: buyerId,
  pgpPublicKeys: [
    {
      publicKey: "buyerPgp",
      proof: signMessageWithWallet("buyerPgp", buyerWallet),
    },
  ],
};
const seller = {
  id: sellerId,
  pgpPublicKeys: [
    {
      publicKey: "sellerPgp",
      proof: signMessageWithWallet("sellerPgp", sellerWallet),
    },
  ],
};

const details = {
  buyer: buyerId,
  seller: sellerId,
  offerId: 12,
  paymentMethod: "sepa",
  amount: "50000",
  price: 30.1,
  premium: 2,
  currency: "EUR" as Currency,
};
const plaintext = JSON.stringify({ offerType: "buyOffer", ...details });
const expected = {
  buyer: buyerId,
  offerId: "12",
  amount: 50000,
  paymentMethod: "sepa",
  currency: "EUR",
};

const mockPGP = (decrypted = plaintext) => {
  jest.spyOn(OpenPGP, "decrypt").mockResolvedValue(decrypted);
  jest
    .spyOn(OpenPGP, "verify")
    .mockImplementation(
      async (signature, _message, publicKey) =>
        signature === "sellerSig" && publicKey === "sellerPgp",
    );
  return jest.spyOn(OpenPGP, "sign").mockResolvedValue("buyerSig");
};

describe("createBuyOfferTradeDetails", () => {
  it("serializes in a fixed order and encrypts to both traders", async () => {
    jest
      .mocked(signAndEncrypt)
      .mockResolvedValue({ encrypted: "encrypted", signature: "sellerSig" });
    // the fields given in another order still serialize the same
    const reversed = Object.fromEntries(
      Object.entries(details).reverse(),
    ) as typeof details;
    const result = await createBuyOfferTradeDetails(reversed, {
      buyer,
      seller,
    });
    expect(result).toEqual({
      encryptedTradeDetails: "encrypted",
      encryptedTradeDetailsSellerSignature: "sellerSig",
    });
    expect(signAndEncrypt).toHaveBeenCalledWith(
      plaintext,
      "buyerPgp\nsellerPgp",
    );
  });
});

describe("countersignBuyOfferTradeDetails", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });
  const args = {
    encryptedTradeDetails: "encrypted",
    encryptedTradeDetailsSellerSignature: "sellerSig",
    seller,
    expected,
  };

  it("signs the exact plaintext the seller signed", async () => {
    const sign = mockPGP();
    await expect(countersignBuyOfferTradeDetails(args)).resolves.toBe(
      "buyerSig",
    );
    expect(sign).toHaveBeenCalledWith(plaintext, "buyerPrivate", "");
  });

  it.each([
    ["amount", { amount: "1" }],
    ["payment method", { paymentMethod: "wise" }],
    ["currency", { currency: "CHF" }],
    ["offer", { offerId: 13 }],
    ["buyer", { buyer: "02other" }],
  ])("refuses details with another %s", async (_, changes) => {
    const sign = mockPGP(JSON.stringify({ ...JSON.parse(plaintext), ...changes }));
    await expect(countersignBuyOfferTradeDetails(args)).rejects.toThrow(
      "trade details mismatch",
    );
    expect(sign).not.toHaveBeenCalled();
  });

  it("refuses details not signed by the seller", async () => {
    const sign = mockPGP();
    await expect(
      countersignBuyOfferTradeDetails({
        ...args,
        encryptedTradeDetailsSellerSignature: "bad",
      }),
    ).rejects.toThrow("invalid trade details signature");
    expect(sign).not.toHaveBeenCalled();
  });

  it("refuses missing details", async () => {
    await expect(
      countersignBuyOfferTradeDetails({ ...args, encryptedTradeDetails: null }),
    ).rejects.toThrow("trade details missing");
  });
});
