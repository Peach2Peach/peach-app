import { getBuyerReleaseFields } from "./getBuyerReleaseFields";

const mockGetContract = jest.fn();
const mockGetFundingStatus = jest.fn();
jest.mock("../peachAPI", () => ({
  peachAPI: {
    private: {
      contract: {
        getContract: (...args: unknown[]) => mockGetContract(...args),
      },
      offer: {
        getFundingStatus: (...args: unknown[]) => mockGetFundingStatus(...args),
      },
    },
    public: { bitcoin: { getFeeEstimate: jest.fn() } },
  },
}));
const mockCreateRelease = jest.fn();
jest.mock("../escrowV4/signRelease", () => ({
  createEscrowV4BuyerRelease: (...args: unknown[]) =>
    mockCreateRelease(...args),
}));
jest.mock("../escrowV4/escrowV4Wallets", () => ({
  getOwnEscrowV4Wallet: jest.fn(),
}));

jest.mock("../account/account", () => ({
  useAccountStore: { getState: () => ({ account: { publicKey: "02buyer" } }) },
}));
jest.mock("../log/error");
jest.mock("./getBuyerOnlyEscrowWallet", () => ({
  getBuyerOnlyEscrowWallet: jest.fn(),
}));
jest.mock("../wallet/createBuyerOnlyEscrowReleaseTx", () => ({
  createBuyerOnlyEscrowReleaseTx: jest.fn(),
}));
jest.mock("../pgp/decrypt", () => ({ decrypt: jest.fn() }));
jest.mock("../../views/contract/helpers/hasValidSignature", () => ({
  hasValidSignature: async () => false,
}));

/**
 * what the released server (before escrow v4) sends: no
 * validateEncryptedTradeDetails, no buyOfferInstantTradeSignature
 */
const oldServerContract = {
  id: "12-34",
  amount: 100000,
  buyerFee: 0.02,
  escrow: "bcrt1qescrow",
  releaseAddress: "bcrt1qrelease",
  buyer: { id: "02buyer", pgpPublicKeys: [] },
  seller: { id: "02seller", pgpPublicKeys: [] },
};

describe("getBuyerReleaseFields: backwards compatibility", () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    ["a Sell Offer contract, escrowVersion 2", { escrowVersion: 2 }],
    ["a legacy escrow contract", { escrowVersion: undefined }],
    [
      "a contract from a Buy Offer of the previous version",
      { escrowVersion: 2, buyOffer69Id: 7 },
    ],
  ])("adds nothing for %s", async (_, fields) => {
    mockGetContract.mockResolvedValue({
      result: { ...oldServerContract, ...fields },
    });

    await expect(
      getBuyerReleaseFields({
        contractId: "12-34",
        releaseAddress: "bcrt1qrelease",
      }),
    ).resolves.toEqual({});
    expect(mockCreateRelease).not.toHaveBeenCalled();
    expect(mockGetFundingStatus).not.toHaveBeenCalled();
  });

  it("does not check Buy Offer trade details unless the server asks to", async () => {
    // no declaration and no trade details: only fine without the flag
    mockGetContract.mockResolvedValue({
      result: { ...oldServerContract, escrowVersion: 2, buyOffer69Id: 7 },
    });
    await expect(
      getBuyerReleaseFields({ contractId: "12-34" }),
    ).resolves.toEqual({});

    mockGetContract.mockResolvedValue({
      result: {
        ...oldServerContract,
        escrowVersion: 2,
        buyOffer69Id: 7,
        validateEncryptedTradeDetails: true,
      },
    });
    await expect(
      getBuyerReleaseFields({ contractId: "12-34" }),
    ).rejects.toThrow("INVALID_BUY_OFFER_INSTANT_TRADE_DECLARATION");
  });
});

describe("getBuyerReleaseFields: escrow v4 release address", () => {
  beforeEach(() => jest.clearAllMocks());

  it("refuses to sign to a release address from the server we didn't vouch for", async () => {
    mockGetContract.mockResolvedValue({
      result: { ...oldServerContract, escrowVersion: 4, peachUserSignature: undefined },
    });

    await expect(getBuyerReleaseFields({ contractId: "12-34" })).rejects.toThrow(
      "OWN_RELEASE_ADDRESS_UNVERIFIED",
    );
    expect(mockCreateRelease).not.toHaveBeenCalled();
  });

  it("doesn't ask for a proof of an address we just picked on this phone", async () => {
    mockGetContract.mockResolvedValue({
      result: { ...oldServerContract, escrowVersion: 4, releaseAddress: undefined },
    });
    mockGetFundingStatus.mockResolvedValue({ result: { funding: {} } });
    mockCreateRelease.mockReturnValue({ escrowV4ReleaseTx: "tx" });

    await expect(
      getBuyerReleaseFields({ contractId: "12-34", releaseAddress: "bcrt1qnew" }),
    ).resolves.toEqual({ escrowV4ReleaseTx: "tx" });
    expect(mockCreateRelease).toHaveBeenCalledWith(
      expect.objectContaining({ releaseAddress: "bcrt1qnew" }),
    );
  });
});
