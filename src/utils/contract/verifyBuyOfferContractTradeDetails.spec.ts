import { NETWORK } from "@env";
import ecc from "@bitcoinerlab/secp256k1";
import BIP32Factory from "bip32";
import { networks } from "bitcoinjs-lib";
import OpenPGP from "react-native-fast-openpgp";
import { createTestWallet } from "../../../tests/unit/helpers/createTestWallet";
import {
  getBuyOfferInstantTradeDeclarationMessage,
  getInstantTradeDeclarationMessage,
} from "../account/getInstantTradeDeclarationMessage";
import { getMainAccount } from "../account/getMainAccount";
import { signMessageWithWallet } from "../account/signMessageWithWallet";
import {
  BuyOfferContractTradeDetails,
  verifyBuyOfferContractTradeDetails,
} from "./verifyBuyOfferContractTradeDetails";

// the real account store pulls in immer's ESM build, which jest cannot parse
jest.mock("../account/account", () => ({
  useAccountStore: {
    getState: () => ({
      account: { pgp: { publicKey: "buyerPgp", privateKey: "buyerPrivate" } },
    }),
  },
}));
jest.mock("../peachAPI", () => ({ peachAPI: {} }));
jest.mock("../log/error");

// on a Buy Offer the buyer owns the offer and signs its declaration
const buyerWallet = createTestWallet();
const buyerId = getMainAccount(buyerWallet, NETWORK).publicKey.toString("hex");
const sellerWallet = BIP32Factory(ecc).fromSeed(
  Buffer.alloc(32, 2),
  networks.regtest,
);
const sellerId = getMainAccount(sellerWallet, NETWORK).publicKey.toString(
  "hex",
);
const buyOfferId = 12;

const declaration = (isInstantTrade: boolean) =>
  signMessageWithWallet(
    getBuyOfferInstantTradeDeclarationMessage(
      buyerId,
      String(buyOfferId),
      isInstantTrade,
    ),
    buyerWallet,
  );

const plaintext = JSON.stringify({
  offerType: "buyOffer",
  buyer: buyerId,
  seller: sellerId,
  offerId: buyOfferId,
  paymentMethod: "sepa",
  amount: "50000",
  price: 30.1,
  premium: 2,
  currency: "EUR",
});

const contract: BuyOfferContractTradeDetails = {
  amount: 50000,
  buyOffer69Id: buyOfferId,
  buyOfferInstantTradeSignature: declaration(false),
  buyer: {
    id: buyerId,
    pgpPublicKeys: [
      {
        publicKey: "buyerPgp",
        proof: signMessageWithWallet("buyerPgp", buyerWallet),
      },
    ],
  },
  seller: {
    id: sellerId,
    pgpPublicKeys: [
      {
        publicKey: "sellerPgp",
        proof: signMessageWithWallet("sellerPgp", sellerWallet),
      },
    ],
  },
  encryptedTradeDetails: "encrypted",
  encryptedTradeDetailsBuyerSignature: "buyerSig",
  encryptedTradeDetailsSellerSignature: "sellerSig",
  validateEncryptedTradeDetails: true,
};

/** valid signatures are exactly: buyerSig by buyerPgp, sellerSig by sellerPgp */
const mockPGP = (decrypted = plaintext) => {
  jest.spyOn(OpenPGP, "decrypt").mockResolvedValue(decrypted);
  jest
    .spyOn(OpenPGP, "verify")
    .mockImplementation(
      async (signature, _message, publicKey) =>
        (signature === "buyerSig" && publicKey === "buyerPgp") ||
        (signature === "sellerSig" && publicKey === "sellerPgp"),
    );
};
const withDetails = (changes: object) =>
  JSON.stringify({ ...JSON.parse(plaintext), ...changes });

const SELLER_ERROR = /^INVALID_CONTRACT_TRADE_DETAILS$/u;
const BUYER_ERROR = /^INVALID_CONTRACT_TRADE_DETAILS_FOR_BUYER$/u;

describe("verifyBuyOfferContractTradeDetails", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it.each([false, undefined])(
    "does nothing when the server sets validateEncryptedTradeDetails to %s",
    async (validateEncryptedTradeDetails) => {
      const decrypt = jest.spyOn(OpenPGP, "decrypt");
      await expect(
        verifyBuyOfferContractTradeDetails(
          {
            ...contract,
            validateEncryptedTradeDetails,
            buyOfferInstantTradeSignature: null,
          },
          "seller",
        ),
      ).resolves.toBeUndefined();
      expect(decrypt).not.toHaveBeenCalled();
    },
  );

  it("does nothing for contracts from a Sell Offer", async () => {
    await expect(
      verifyBuyOfferContractTradeDetails(
        { ...contract, buyOffer69Id: undefined },
        "seller",
      ),
    ).resolves.toBeUndefined();
  });

  it("skips instant trades, which carry no trade details", async () => {
    const decrypt = jest.spyOn(OpenPGP, "decrypt");
    await expect(
      verifyBuyOfferContractTradeDetails(
        {
          ...contract,
          buyOfferInstantTradeSignature: declaration(true),
          encryptedTradeDetails: undefined,
        },
        "buyer",
      ),
    ).resolves.toBeUndefined();
    expect(decrypt).not.toHaveBeenCalled();
  });

  it.each(["buyer", "seller"] as const)(
    "passes for valid trade details (%s)",
    async (role) => {
      mockPGP();
      await expect(
        verifyBuyOfferContractTradeDetails(contract, role),
      ).resolves.toBeUndefined();
    },
  );

  it("fails when the declaration is missing", async () => {
    await expect(
      verifyBuyOfferContractTradeDetails(
        { ...contract, buyOfferInstantTradeSignature: null },
        "seller",
      ),
    ).rejects.toThrow("INVALID_BUY_OFFER_INSTANT_TRADE_DECLARATION");
  });

  it("does not accept the Sell Offer declaration of the same id", async () => {
    const sellOfferSentence = signMessageWithWallet(
      getInstantTradeDeclarationMessage(buyerId, String(buyOfferId), true),
      buyerWallet,
    );
    await expect(
      verifyBuyOfferContractTradeDetails(
        { ...contract, buyOfferInstantTradeSignature: sellOfferSentence },
        "seller",
      ),
    ).rejects.toThrow("INVALID_BUY_OFFER_INSTANT_TRADE_DECLARATION");
  });

  it("fails with the role's error when the details are missing", async () => {
    const missing = { ...contract, encryptedTradeDetails: undefined };
    await expect(
      verifyBuyOfferContractTradeDetails(missing, "seller"),
    ).rejects.toThrow(SELLER_ERROR);
    await expect(
      verifyBuyOfferContractTradeDetails(missing, "buyer"),
    ).rejects.toThrow(BUYER_ERROR);
  });

  it.each([
    ["names another seller", withDetails({ seller: "02other" })],
    ["names another buyer", withDetails({ buyer: "02other" })],
    ["is for another Buy Offer", withDetails({ offerId: 13 })],
    ["has another amount", withDetails({ amount: "51000" })],
    ["was written for a Sell Offer", withDetails({ offerType: undefined })],
    ["is not JSON", "not json"],
  ])("fails when the trade details %s", async (_, decrypted) => {
    mockPGP(decrypted);
    await expect(
      verifyBuyOfferContractTradeDetails(contract, "buyer"),
    ).rejects.toThrow(BUYER_ERROR);
  });

  it.each([
    ["seller", { encryptedTradeDetailsSellerSignature: "bad" }],
    ["buyer", { encryptedTradeDetailsBuyerSignature: "bad" }],
    // each signature has to be by its own trader
    ["swapped", { encryptedTradeDetailsBuyerSignature: "sellerSig" }],
  ])("fails on an invalid %s signature", async (_, changes) => {
    mockPGP();
    await expect(
      verifyBuyOfferContractTradeDetails({ ...contract, ...changes }, "seller"),
    ).rejects.toThrow(SELLER_ERROR);
  });
});
