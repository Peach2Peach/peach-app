import {
  declareMissingOldOfferId,
  declareOldOfferId,
  runPendingOldOfferIdDeclarations,
} from "./declareOldOfferId";
import {
  getOldOfferIdDeclaration,
  getPendingOldOfferIdDeclarations,
  saveOldOfferIdDeclaration,
} from "./oldOfferIdDeclarations";

const mockStore = new Map<string, unknown>();
jest.mock("../storage/createStorage", () => ({
  createStorage: () => ({
    getArray: (key: string) => mockStore.get(key),
    setArray: (key: string, value: unknown) => mockStore.set(key, value),
  }),
}));
const mockAccount = {
  publicKey: "seller",
  pgp: { privateKey: "privateKey" } as { privateKey?: string },
};
// the real account store pulls in immer's ESM build, which jest cannot parse
jest.mock("../account/account", () => ({
  useAccountStore: { getState: () => ({ account: mockAccount }) },
}));
const mockGetOffer = jest.fn();
jest.mock("./getOffer", () => ({
  getOffer: (id: string) => mockGetOffer(id),
}));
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
const mockIsValid = jest.fn();
jest.mock("./isValidOldOfferIdDeclaration", () => ({
  isValidOldOfferIdDeclaration: (...args: unknown[]) => mockIsValid(...args),
}));
const mockSubmit = jest.fn();
jest.mock("./submitOldOfferIdSignature", () => ({
  submitOldOfferIdSignature: (...args: unknown[]) => mockSubmit(...args),
}));
jest.mock("../log/error", () => ({ error: jest.fn() }));
jest.mock("../log/info", () => ({ info: jest.fn() }));

const sellOffer = (id: string, oldOfferId?: string) => ({
  type: "ask",
  id,
  oldOfferId,
  oldOfferIdSignature: oldOfferId ? "sig" : null,
  validateOldOfferIdSignature: true,
});
/** the offer as GET /v1/offer/{id}/details shows it */
const serverShows = (offer: object) =>
  mockGetOfferDetails.mockResolvedValue({
    result: {
      type: "ask",
      id: "71",
      validateOldOfferIdSignature: true,
      ...offer,
    },
  });
const entry = (newOfferId = "71") =>
  getOldOfferIdDeclaration("seller", newOfferId);
const pendingIds = () =>
  getPendingOldOfferIdDeclarations("seller").map(
    ({ newOfferId }) => newOfferId,
  );

// the retry throttle is kept per run of the app: move past it in each test
let clock = 0;
const later = () => {
  clock += 10 * 60 * 1000;
  jest.setSystemTime(clock);
};

describe("oldOfferId declarations", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ now: clock });
    mockStore.clear();
    mockAccount.publicKey = "seller";
    mockAccount.pgp = { privateKey: "privateKey" };
    mockGetOffer.mockImplementation(async (id: string) => sellOffer(id));
    mockIsValid.mockResolvedValue(true);
  });

  describe("at republish", () => {
    it("signs the republished offer and keeps the pair as done", async () => {
      mockSubmit.mockResolvedValue("declared");
      await expect(declareOldOfferId("71", "52")).resolves.toBe("declared");
      expect(mockSubmit).toHaveBeenCalledWith("71", "52", undefined);
      expect(entry()).toEqual(
        expect.objectContaining({ oldOfferId: "52", status: "done" }),
      );
    });

    it("signs the original offer when the republished one was itself revived", async () => {
      mockGetOffer.mockResolvedValue(sellOffer("60", "52"));
      mockSubmit.mockResolvedValue("declared");
      await declareOldOfferId("71", "60");
      expect(mockIsValid).toHaveBeenCalledWith(
        expect.objectContaining({ id: "60", oldOfferId: "52" }),
      );
      expect(mockSubmit).toHaveBeenCalledWith("71", "52", undefined);
      expect(entry()?.oldOfferId).toBe("52");
    });

    it("lets the same original offer be kept by several revived offers", async () => {
      mockSubmit.mockResolvedValue("declared");
      await declareOldOfferId("60", "52");
      mockGetOffer.mockResolvedValue(sellOffer("60", "52"));
      await declareOldOfferId("71", "60");
      expect(entry("60")?.oldOfferId).toBe("52");
      expect(entry("71")?.oldOfferId).toBe("52");
    });

    it("keeps it pending when the republished offer cannot be loaded", async () => {
      mockGetOffer.mockResolvedValue(null);
      await expect(declareOldOfferId("71", "52")).resolves.toBe("notYet");
      expect(mockSubmit).not.toHaveBeenCalled();
      expect(pendingIds()).toEqual(["71"]);
    });

    it("does not sign while the republished offer has no valid declaration", async () => {
      mockGetOffer.mockResolvedValue(sellOffer("60", "52"));
      mockIsValid.mockResolvedValue(false);
      await expect(declareOldOfferId("71", "60")).resolves.toBe("notYet");
      expect(mockSubmit).not.toHaveBeenCalled();
      expect(pendingIds()).toEqual(["71"]);
    });

    it("marks it done, but keeps it, when there is nothing to declare", async () => {
      mockSubmit.mockResolvedValue("never");
      await declareOldOfferId("71", "52");
      expect(entry()?.status).toBe("done");
    });

    it("keeps it pending when declaring throws", async () => {
      mockGetOffer.mockRejectedValue(new Error("boom"));
      await expect(declareOldOfferId("71", "52")).resolves.toBe("notYet");
      expect(pendingIds()).toEqual(["71"]);
    });
  });

  describe("retried from the home screen", () => {
    it("declares a pending one later, with the pair it saved", async () => {
      mockSubmit.mockResolvedValueOnce("notYet");
      await declareOldOfferId("71", "52");
      expect(pendingIds()).toEqual(["71"]);

      later();
      mockSubmit.mockResolvedValue("declared");
      await runPendingOldOfferIdDeclarations();
      // a single attempt
      expect(mockSubmit).toHaveBeenLastCalledWith("71", "52", 0);
      expect(pendingIds()).toEqual([]);
      expect(entry()?.status).toBe("done");
    });

    it("does not retry a done one", async () => {
      mockSubmit.mockResolvedValue("declared");
      await declareOldOfferId("71", "52");
      later();
      mockSubmit.mockClear();
      await runPendingOldOfferIdDeclarations();
      expect(mockSubmit).not.toHaveBeenCalled();
    });

    it("declares a chain of republishes oldest first", async () => {
      mockSubmit.mockResolvedValue("notYet");
      await declareOldOfferId("60", "52");
      await declareOldOfferId("71", "60");

      later();
      mockSubmit.mockReset().mockResolvedValue("declared");
      await runPendingOldOfferIdDeclarations();
      expect(mockSubmit.mock.calls.map(([id]) => id)).toEqual(["60", "71"]);
      expect(pendingIds()).toEqual([]);
    });

    it("retries a declaration at most once a minute", async () => {
      mockSubmit.mockResolvedValue("notYet");
      await declareOldOfferId("71", "52");
      later();
      await runPendingOldOfferIdDeclarations();
      await runPendingOldOfferIdDeclarations();
      expect(mockSubmit).toHaveBeenCalledTimes(2);
    });

    it("only retries the declarations of the current account", async () => {
      mockSubmit.mockResolvedValue("notYet");
      await declareOldOfferId("71", "52");
      mockAccount.publicKey = "someoneElse";
      later();
      mockSubmit.mockClear();
      await runPendingOldOfferIdDeclarations();
      expect(mockSubmit).not.toHaveBeenCalled();
    });

    it("waits until the PGP key is loaded", async () => {
      mockSubmit.mockResolvedValue("notYet");
      await declareOldOfferId("71", "52");
      mockAccount.pgp = {};
      later();
      mockSubmit.mockClear();
      await runPendingOldOfferIdDeclarations();
      expect(mockSubmit).not.toHaveBeenCalled();
    });

    it("reports a mismatch with the server's data once, and keeps retrying", async () => {
      mockSubmit.mockResolvedValue("mismatch");
      await declareOldOfferId("71", "52");

      const onMismatch = jest.fn();
      later();
      await runPendingOldOfferIdDeclarations(onMismatch);
      later();
      await runPendingOldOfferIdDeclarations(onMismatch);
      expect(mockSubmit).toHaveBeenCalledTimes(3);
      expect(onMismatch).toHaveBeenCalledTimes(1);
      expect(onMismatch).toHaveBeenCalledWith("71");
      expect(pendingIds()).toEqual(["71"]);
    });

    it("does not report a declaration that only failed to reach the server", async () => {
      mockSubmit.mockResolvedValue("notYet");
      await declareOldOfferId("71", "52");
      const onMismatch = jest.fn();
      later();
      await runPendingOldOfferIdDeclarations(onMismatch);
      expect(onMismatch).not.toHaveBeenCalled();
    });
  });

  describe("on the sell offer screen", () => {
    it("trusts the server once for an offer it has no record of, saving the pair first", async () => {
      serverShows({ oldOfferId: "52", oldOfferIdSignature: null });
      let savedBeforeSigning: string | undefined;
      mockSubmit.mockImplementation(async () => {
        savedBeforeSigning = entry()?.oldOfferId;
        return "declared";
      });
      await declareMissingOldOfferId("71");
      expect(savedBeforeSigning).toBe("52");
      expect(mockSubmit).toHaveBeenCalledWith("71", "52", undefined);
      expect(entry()?.status).toBe("done");
    });

    it("re-signs a dropped signature when the server still shows the known pair", async () => {
      saveOldOfferIdDeclaration({
        userId: "seller",
        newOfferId: "71",
        oldOfferId: "52",
        status: "done",
      });
      serverShows({ oldOfferId: "52", oldOfferIdSignature: null });
      mockSubmit.mockResolvedValue("declared");
      await declareMissingOldOfferId("71");
      expect(mockSubmit).toHaveBeenCalledWith("71", "52", undefined);
    });

    it("only offers the known pair when the server dropped the signature and changed the oldOfferId", async () => {
      saveOldOfferIdDeclaration({
        userId: "seller",
        newOfferId: "71",
        oldOfferId: "52",
        status: "done",
      });
      serverShows({ oldOfferId: "60", oldOfferIdSignature: null });
      // submitOldOfferIdSignature refuses to sign 60 when 52 is expected
      mockSubmit.mockResolvedValue("mismatch");
      const onMismatch = jest.fn();
      await declareMissingOldOfferId("71", onMismatch);
      expect(mockSubmit).toHaveBeenCalledWith("71", "52", undefined);
      expect(onMismatch).toHaveBeenCalledWith("71");
      expect(entry()).toEqual(
        expect.objectContaining({ oldOfferId: "52", status: "pending" }),
      );
    });

    it("records a valid signature already on the server, so its pair can't be swapped", async () => {
      serverShows({ oldOfferId: "52", oldOfferIdSignature: "sig" });
      await declareMissingOldOfferId("71");
      expect(mockSubmit).not.toHaveBeenCalled();
      expect(entry()).toEqual(
        expect.objectContaining({ oldOfferId: "52", status: "done" }),
      );
    });

    it("does not record an invalid signature", async () => {
      serverShows({ oldOfferId: "52", oldOfferIdSignature: "sig" });
      mockIsValid.mockResolvedValue(false);
      await declareMissingOldOfferId("71");
      expect(entry()).toBeUndefined();
      expect(mockSubmit).not.toHaveBeenCalled();
    });

    it.each([false, undefined])(
      "does nothing when the server sets validateOldOfferIdSignature to %s",
      async (validateOldOfferIdSignature) => {
        serverShows({
          oldOfferId: "52",
          oldOfferIdSignature: null,
          validateOldOfferIdSignature,
        });
        await declareMissingOldOfferId("71");
        expect(mockSubmit).not.toHaveBeenCalled();
        expect(entry()).toBeUndefined();
      },
    );

    it("does nothing for an offer that was never republished", async () => {
      serverShows({ oldOfferIdSignature: null });
      await declareMissingOldOfferId("71");
      expect(mockSubmit).not.toHaveBeenCalled();
      expect(entry()).toBeUndefined();
    });

    it("does nothing when the server returns another offer", async () => {
      serverShows({ id: "72", oldOfferId: "52", oldOfferIdSignature: null });
      await declareMissingOldOfferId("71");
      expect(mockSubmit).not.toHaveBeenCalled();
      expect(entry()).toBeUndefined();
    });
  });

  describe("the list", () => {
    it("never replaces a known oldOfferId", () => {
      saveOldOfferIdDeclaration({
        userId: "seller",
        newOfferId: "71",
        oldOfferId: "52",
      });
      const saved = saveOldOfferIdDeclaration({
        userId: "seller",
        newOfferId: "71",
        oldOfferId: "60",
      });
      expect(saved.oldOfferId).toBe("52");
      expect(entry()?.oldOfferId).toBe("52");
    });
  });
});
