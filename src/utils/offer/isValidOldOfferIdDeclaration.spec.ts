import { NETWORK } from "@env";
import ecc from "@bitcoinerlab/secp256k1";
import BIP32Factory from "bip32";
import { networks } from "bitcoinjs-lib";
import OpenPGP from "react-native-fast-openpgp";
import { createTestWallet } from "../../../tests/unit/helpers/createTestWallet";
import { getMainAccount } from "../account/getMainAccount";
import { signMessageWithWallet } from "../account/signMessageWithWallet";
import { isValidOldOfferIdDeclaration } from "./isValidOldOfferIdDeclaration";

const ownWallet = createTestWallet();
const ownUserId = getMainAccount(ownWallet, NETWORK).publicKey.toString("hex");
// any other master key stands in for someone else
const otherWallet = BIP32Factory(ecc).fromSeed(
  Buffer.alloc(32, 1),
  networks.regtest,
);

const mockAccount = { publicKey: ownUserId, pgp: { publicKey: "devicePgp" } };
// the real account store pulls in immer's ESM build, which jest cannot parse
jest.mock("../account/account", () => ({
  useAccountStore: { getState: () => ({ account: mockAccount }) },
}));
const mockGetSelfUser = jest.fn();
jest.mock("../peachAPI", () => ({
  peachAPI: {
    private: { user: { getSelfUser: () => mockGetSelfUser() } },
  },
}));
jest.mock("../log/error");

/** a signature is valid only when made by `signedBy` over "52-71" */
const mockPGP = (signedBy: string) =>
  jest
    .spyOn(OpenPGP, "verify")
    .mockImplementation(
      async (signature, message, publicKey) =>
        signature === "sig" && message === "52-71" && publicKey === signedBy,
    );

const prove = (publicKey: string, wallet = ownWallet) => ({
  publicKey,
  proof: signMessageWithWallet(publicKey, wallet),
});
const selfUserWithKeys = (pgpPublicKeys: PGPPublicKeyProofPair[]) =>
  mockGetSelfUser.mockResolvedValue({ result: { pgpPublicKeys } });

const declaration = {
  id: "71",
  oldOfferId: "52",
  oldOfferIdSignature: "sig",
  validateOldOfferIdSignature: true,
};

describe("isValidOldOfferIdDeclaration", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockGetSelfUser.mockReset();
    mockAccount.publicKey = ownUserId;
  });

  it("accepts an offer that was never republished", async () => {
    const verify = mockPGP("devicePgp");
    await expect(
      isValidOldOfferIdDeclaration({
        id: "71",
        validateOldOfferIdSignature: true,
      }),
    ).resolves.toBe(true);
    expect(verify).not.toHaveBeenCalled();
  });

  it("accepts a signature by the PGP key on this device, without a request", async () => {
    mockPGP("devicePgp");
    await expect(isValidOldOfferIdDeclaration(declaration)).resolves.toBe(true);
    expect(mockGetSelfUser).not.toHaveBeenCalled();
  });

  it("accepts a signature by an older PGP key of ours with a valid proof", async () => {
    mockPGP("olderPgp");
    selfUserWithKeys([prove("devicePgp"), prove("olderPgp")]);
    await expect(isValidOldOfferIdDeclaration(declaration)).resolves.toBe(true);
  });

  it("rejects a signature by a key on our profile without a valid proof", async () => {
    mockPGP("injectedPgp");
    selfUserWithKeys([
      prove("devicePgp"),
      // a key the server added: proven by someone else's Peach ID
      prove("injectedPgp", otherWallet),
    ]);
    await expect(isValidOldOfferIdDeclaration(declaration)).resolves.toBe(
      false,
    );
  });

  it("checks the proofs against the Peach ID on this device", async () => {
    mockPGP("olderPgp");
    selfUserWithKeys([prove("olderPgp")]);
    mockAccount.publicKey = getMainAccount(
      otherWallet,
      NETWORK,
    ).publicKey.toString("hex");
    await expect(isValidOldOfferIdDeclaration(declaration)).resolves.toBe(
      false,
    );
  });

  it("rejects when our profile cannot be loaded", async () => {
    mockPGP("olderPgp");
    mockGetSelfUser.mockResolvedValue({ error: { error: "UNAUTHORIZED" } });
    await expect(isValidOldOfferIdDeclaration(declaration)).resolves.toBe(
      false,
    );
  });

  it.each([null, undefined, ""])(
    "rejects a missing signature (%p)",
    async (oldOfferIdSignature) => {
      mockPGP("devicePgp");
      await expect(
        isValidOldOfferIdDeclaration({ ...declaration, oldOfferIdSignature }),
      ).resolves.toBe(false);
    },
  );

  it("rejects a signature over another oldOfferId", async () => {
    mockPGP("devicePgp");
    selfUserWithKeys([prove("devicePgp")]);
    await expect(
      isValidOldOfferIdDeclaration({ ...declaration, oldOfferId: "60" }),
    ).resolves.toBe(false);
  });

  it("rejects a signature made for another offer", async () => {
    mockPGP("devicePgp");
    selfUserWithKeys([prove("devicePgp")]);
    await expect(
      isValidOldOfferIdDeclaration({ ...declaration, id: "72" }),
    ).resolves.toBe(false);
  });

  it.each([false, undefined])(
    "does not validate when the server sets validateOldOfferIdSignature to %s",
    async (validateOldOfferIdSignature) => {
      const verify = mockPGP("devicePgp");
      await expect(
        isValidOldOfferIdDeclaration({
          ...declaration,
          oldOfferIdSignature: null,
          validateOldOfferIdSignature,
        }),
      ).resolves.toBe(true);
      expect(verify).not.toHaveBeenCalled();
      expect(mockGetSelfUser).not.toHaveBeenCalled();
    },
  );
});
