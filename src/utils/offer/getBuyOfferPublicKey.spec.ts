import { createTestWallet } from "../../../tests/unit/helpers/createTestWallet";
import { getBuyOfferWallet } from "../wallet/getBuyOfferWallet";
import { getBuyOfferPublicKey } from "./getBuyOfferPublicKey";

describe("getBuyOfferPublicKey", () => {
  it("is the public key of the Buy Offer's own key, and nothing else", () => {
    const wallet = createTestWallet();
    expect(getBuyOfferPublicKey(wallet, "123")).toEqual({
      publicKey: getBuyOfferWallet(wallet, "123").publicKey.toString("hex"),
    });
  });
});
