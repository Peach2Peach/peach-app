import { createTestWallet } from "../../../tests/unit/helpers/createTestWallet";
import { setWallet } from "../wallet/setWallet";
import { getSellOfferTradeEscrowV4BuyerData } from "./getSellOfferTradeEscrowV4BuyerData";
import { isRepublishableEscrow, isSingleSigEscrow } from "./isSingleSigEscrow";

jest.mock("../escrowV4/escrowSecret", () => ({
  createEscrowSecret: () =>
    Promise.resolve({
      escrowSecretEncrypted: "encrypted",
      escrowSecretSignature: "signature",
    }),
}));

describe("getSellOfferTradeEscrowV4BuyerData", () => {
  const root = createTestWallet();
  setWallet(root);

  it("sends the buyer's key for this Sell Offer and a fresh secret to a non-VIP Sell Offer", async () => {
    expect(
      await getSellOfferTradeEscrowV4BuyerData({ id: "42", escrowVersion: 5 }),
    ).toEqual({
      escrowVersion: 4,
      publicKey: root
        .derivePath("m/84'/1'/0'/55'/11/42")
        .publicKey.toString("hex"),
      escrowSecretEncrypted: "encrypted",
      escrowSecretSignature: "signature",
    });
  });

  it("sends nothing to any other Sell Offer, which would refuse it", async () => {
    const results = await Promise.all(
      [undefined, 1, 2, 3, 4].map((escrowVersion) =>
        getSellOfferTradeEscrowV4BuyerData({ id: "42", escrowVersion }),
      ),
    );
    expect(results).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("non-VIP Sell Offer escrow", () => {
  it("is signed like a single-sig escrow, but never republished", () => {
    expect(isSingleSigEscrow({ escrowVersion: 5 })).toBe(true);
    expect(isSingleSigEscrow({ escrowVersion: 2 })).toBe(true);
    expect(isSingleSigEscrow({ escrowVersion: 4 })).toBe(false);
    expect(isRepublishableEscrow({ escrowVersion: 5 })).toBe(false);
    expect(isRepublishableEscrow({ escrowVersion: 2 })).toBe(true);
  });
});
