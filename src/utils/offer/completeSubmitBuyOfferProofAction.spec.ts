import { completeSubmitBuyOfferProofAction } from "./completeSubmitBuyOfferProofAction";

const mockPost = jest.fn();
const mockGetBuyOffer = jest.fn();
const mockDeclare = jest.fn();
const mockGetProof = jest.fn((..._args: unknown[]) => ({ publicKey: "02ab" }));

jest.mock("../peachAPI", () => ({
  peachAPI: {
    private: {
      peach069: {
        postMobilePendingActionSubmitBuyOfferProof: (...args: unknown[]) =>
          mockPost(...args),
        getBuyOfferById: (...args: unknown[]) => mockGetBuyOffer(...args),
      },
    },
  },
}));
jest.mock("../account/account", () => ({
  useAccountStore: {
    getState: () => ({ account: { publicKey: "userId" } }),
  },
}));
jest.mock("../wallet/getWallet", () => ({ getWallet: () => "wallet" }));
jest.mock("../escrowV4/escrowSecret", () => ({
  createEscrowSecret: async () => ({
    escrowSecretEncrypted: "encryptedSecret",
    escrowSecretSignature: "secretSignature",
  }),
}));
jest.mock("./submitBuyOfferInstantTradeSignature", () => ({
  submitBuyOfferInstantTradeSignature: (...args: unknown[]) =>
    mockDeclare(...args),
}));
jest.mock("./getBuyOfferPublicKey", () => ({
  getBuyOfferPublicKey: (...args: unknown[]) => mockGetProof(...args),
}));

const params = { id: "7", buyOfferId: "123" };

describe("completeSubmitBuyOfferProofAction", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetBuyOffer.mockResolvedValue({ result: undefined });
  });

  it("posts the proof to the action, using the offer's key", async () => {
    mockPost.mockResolvedValueOnce({ result: { success: true } });

    await expect(completeSubmitBuyOfferProofAction(params)).resolves.toBe(true);

    expect(mockGetProof).toHaveBeenCalledWith("wallet", "123");
    expect(mockPost).toHaveBeenCalledWith({
      id: "7",
      publicKey: "02ab",
      escrowSecretEncrypted: "encryptedSecret",
      escrowSecretSignature: "secretSignature",
    });
  });

  it.each([
    [{ instantTradeCriteria: { minReputation: 4 } }, true],
    [{ instantTradeCriteria: null }, false],
  ])("declares whether the offer is instant trade", async (offer, expected) => {
    mockPost.mockResolvedValueOnce({ result: { success: true } });
    mockGetBuyOffer.mockResolvedValueOnce({
      result: { ...offer, instantTradeSignature: null },
    });

    await completeSubmitBuyOfferProofAction(params);

    expect(mockGetBuyOffer).toHaveBeenCalledWith({ buyOfferId: "123" });
    expect(mockDeclare).toHaveBeenCalledWith({
      buyOfferId: "123",
      isInstantTrade: expected,
    });
  });

  it("does not declare an offer twice", async () => {
    mockPost.mockResolvedValueOnce({ result: { success: true } });
    mockGetBuyOffer.mockResolvedValueOnce({
      result: { instantTradeCriteria: null, instantTradeSignature: "sig" },
    });

    await completeSubmitBuyOfferProofAction(params);

    expect(mockDeclare).not.toHaveBeenCalled();
  });

  it.each(["FORBIDDEN", "Public key already submitted"])(
    "treats %s as already handled",
    async (error) => {
      mockPost.mockResolvedValueOnce({ error: { error } });

      await expect(completeSubmitBuyOfferProofAction(params)).resolves.toBe(
        false,
      );
    },
  );

  it("throws other server errors", async () => {
    mockPost.mockResolvedValueOnce({ error: { error: "NOT_FOUND" } });

    await expect(completeSubmitBuyOfferProofAction(params)).rejects.toThrow(
      "NOT_FOUND",
    );
  });
});
