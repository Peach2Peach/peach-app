import OpenPGP from "react-native-fast-openpgp";
import {
  getOldOfferIdDeclarationMessage,
  submitOldOfferIdSignature,
} from "./submitOldOfferIdSignature";

const mockGetOfferDetails = jest.fn();
const mockSubmit = jest.fn();
jest.mock("../peachAPI", () => ({
  peachAPI: {
    private: {
      offer: {
        getOfferDetails: (...args: unknown[]) => mockGetOfferDetails(...args),
      },
      peach069: {
        submitSellOfferOldOfferIdSignature: (...args: unknown[]) =>
          mockSubmit(...args),
      },
    },
  },
}));
// the real account store pulls in immer's ESM build, which jest cannot parse
jest.mock("../account/account", () => ({
  useAccountStore: {
    getState: () => ({ account: { pgp: { privateKey: "privateKey" } } }),
  },
}));
jest.mock("../log/error");

jest.useFakeTimers();
const run = async (sellOfferId: string, expectedOldOfferId = "52") => {
  const promise = submitOldOfferIdSignature(sellOfferId, expectedOldOfferId);
  await jest.runAllTimersAsync();
  return promise;
};

describe("submitOldOfferIdSignature", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(OpenPGP, "sign").mockResolvedValue("armoredSignature");
  });

  it("builds the message as <oldOfferId>-<newOfferId>", () => {
    expect(getOldOfferIdDeclarationMessage("52", "71")).toBe("52-71");
  });

  it("signs with the oldOfferId the server set on the new offer", async () => {
    // republished twice: the server points oldOfferId at the original offer
    mockGetOfferDetails.mockResolvedValue({
      result: {
        type: "ask",
        id: "71",
        oldOfferId: "52",
        oldOfferIdSignature: null,
      },
    });
    mockSubmit.mockResolvedValue({ result: { success: true } });

    await expect(run("71")).resolves.toBe("declared");
    expect(OpenPGP.sign).toHaveBeenCalledWith("52-71", "privateKey", "");
    expect(mockSubmit).toHaveBeenCalledWith({
      sellOfferId: "71",
      oldOfferIdSignature: "armoredSignature",
    });
  });

  it("retries 5 times after the first failure, then leaves it for later", async () => {
    mockGetOfferDetails.mockResolvedValue({
      result: {
        type: "ask",
        id: "71",
        oldOfferId: "52",
        oldOfferIdSignature: null,
      },
    });
    mockSubmit.mockResolvedValue({ error: { error: "UNAUTHORIZED" } });

    await expect(run("71")).resolves.toBe("notYet");
    expect(mockSubmit).toHaveBeenCalledTimes(6);
  });

  it("recovers when a later attempt succeeds, also if the GET failed", async () => {
    mockGetOfferDetails
      .mockResolvedValueOnce({ error: { error: "NOT_FOUND" } })
      .mockResolvedValue({
        result: {
          type: "ask",
          id: "71",
          oldOfferId: "52",
          oldOfferIdSignature: null,
        },
      });
    mockSubmit
      .mockResolvedValueOnce({ error: { error: "UNAUTHORIZED" } })
      .mockResolvedValue({ result: { success: true } });

    await expect(run("71")).resolves.toBe("declared");
    expect(mockSubmit).toHaveBeenCalledTimes(2);
  });

  it("does nothing when the offer is already signed", async () => {
    mockGetOfferDetails.mockResolvedValue({
      result: {
        type: "ask",
        id: "71",
        oldOfferId: "52",
        oldOfferIdSignature: "sig",
      },
    });
    await expect(run("71")).resolves.toBe("declared");
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("stops without retrying when the offer has no oldOfferId", async () => {
    mockGetOfferDetails.mockResolvedValue({
      result: { type: "ask", id: "71" },
    });
    await expect(run("71")).resolves.toBe("never");
    expect(mockGetOfferDetails).toHaveBeenCalledTimes(1);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("never signs an oldOfferId other than the expected one", async () => {
    // the server points the new offer at another offer of the seller
    mockGetOfferDetails.mockResolvedValue({
      result: {
        type: "ask",
        id: "71",
        oldOfferId: "60",
        oldOfferIdSignature: null,
      },
    });
    await expect(run("71", "52")).resolves.toBe("mismatch");
    expect(mockGetOfferDetails).toHaveBeenCalledTimes(1);
    expect(OpenPGP.sign).not.toHaveBeenCalled();
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("reads the offer from GET /v1/offer/{id}/details", async () => {
    mockGetOfferDetails.mockResolvedValue({
      result: {
        type: "ask",
        id: "71",
        oldOfferId: "52",
        oldOfferIdSignature: "sig",
      },
    });
    await run("71");
    expect(mockGetOfferDetails).toHaveBeenCalledWith({ offerId: "71" });
  });

  it("makes a single attempt when asked for no retries", async () => {
    mockGetOfferDetails.mockResolvedValue({
      result: {
        type: "ask",
        id: "71",
        oldOfferId: "52",
        oldOfferIdSignature: null,
      },
    });
    mockSubmit.mockResolvedValue({ error: { error: "UNAUTHORIZED" } });
    const promise = submitOldOfferIdSignature("71", "52", 0);
    await jest.runAllTimersAsync();
    await expect(promise).resolves.toBe("notYet");
    expect(mockSubmit).toHaveBeenCalledTimes(1);
  });

  it("stops without signing when the server returns another offer", async () => {
    mockGetOfferDetails.mockResolvedValue({
      result: {
        type: "ask",
        id: "72",
        oldOfferId: "52",
        oldOfferIdSignature: null,
      },
    });
    await expect(run("71")).resolves.toBe("mismatch");
    expect(mockGetOfferDetails).toHaveBeenCalledTimes(1);
    expect(OpenPGP.sign).not.toHaveBeenCalled();
  });
});
