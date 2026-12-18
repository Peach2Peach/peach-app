import { getReleaseFeeRate } from "./escrowV4SellerData";

const mockGetFeeEstimate = jest.fn();
jest.mock("../peachAPI", () => ({
  peachAPI: {
    public: { bitcoin: { getFeeEstimate: () => mockGetFeeEstimate() } },
  },
}));
jest.mock("../wallet/setWallet", () => ({ peachWallet: undefined }));
jest.mock("../wallet/bdkShim", () => ({ AddressIndex: {} }));
jest.mock("../crypto/getRandom", () => ({ getRandom: jest.fn() }));
jest.mock("./escrowSecret", () => ({
  createEscrowSecret: jest.fn(),
  createEscrowSecretWithHash: jest.fn(),
}));
jest.mock("./escrowV4Move", () => ({ createEscrowV4Move: jest.fn() }));
jest.mock("./nonceSeal", () => ({ sealSellerNonce: jest.fn() }));
jest.mock("./signRelease", () => ({ MAX_RELEASE_FEE_RATE: 100 }));

const withEstimate = (halfHourFee: number) =>
  mockGetFeeEstimate.mockResolvedValue({ result: { halfHourFee } });

describe("getReleaseFeeRate", () => {
  it("uses the half hour estimate, rounded up", async () => {
    withEstimate(5.2);
    expect(await getReleaseFeeRate(1000000)).toBe(6);
  });

  it("lowers it on a small trade to what the server accepts", async () => {
    withEstimate(50);
    // 142 vbytes at 7 sat/vB is 994 sats, under 10% of the amount
    expect(await getReleaseFeeRate(10000)).toBe(7);
    expect(await getReleaseFeeRate(20000)).toBe(14);
    expect(await getReleaseFeeRate(1000000)).toBe(50);
  });

  it("stays between 1 and 100 sat/vB", async () => {
    withEstimate(0.2);
    expect(await getReleaseFeeRate(1000000)).toBe(1);
    withEstimate(5000);
    expect(await getReleaseFeeRate(1000000)).toBe(100);
  });

  it("refuses without an estimate", async () => {
    mockGetFeeEstimate.mockResolvedValue({ error: { error: "down" } });
    await expect(getReleaseFeeRate(1000000)).rejects.toThrow("MISSING_DATA");
  });
});
