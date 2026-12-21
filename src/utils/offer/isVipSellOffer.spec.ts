import { isVipSellOffer } from "./isVipSellOffer";

describe("isVipSellOffer", () => {
  it("is true for the single-sig escrow of a VIP Sell Offer", () => {
    expect(isVipSellOffer({ escrowVersion: 2 })).toBe(true);
  });
  it.each([0, 1, 3, 4, 5, undefined])(
    "is false for escrowVersion %s",
    (escrowVersion) => {
      expect(isVipSellOffer({ escrowVersion })).toBe(false);
    },
  );
  it("is false without an offer", () => {
    expect(isVipSellOffer(undefined)).toBe(false);
    expect(isVipSellOffer(null)).toBe(false);
  });
});
