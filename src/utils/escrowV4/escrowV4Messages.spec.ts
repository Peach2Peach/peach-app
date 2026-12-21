import {
  getEscrowV4BuyerReleaseMessage,
  getEscrowV4SellerDataMessage,
} from "./escrowV4Messages";

// the same vectors as the server's escrowV4SellerData.spec.ts
describe("escrow v4 signed messages", () => {
  it("builds the seller data message with a fixed key order", () => {
    expect(
      getEscrowV4SellerDataMessage({
        peachFeeAddress: "bcrt1qfee",
        returnAddress: "bcrt1qreturn",
        releaseFeeRate: 3,
        sellerPublicNonce: "aa",
        sellerPublicKey: "02bb",
        sellerLeafPublicKey: "02cc",
        buyerId: "03buyer",
        contractId: "1-2",
      }),
    ).toBe(
      '{"type":"peachEscrowV4SellerData","contractId":"1-2","buyerId":"03buyer",' +
        '"sellerPublicKey":"02bb","sellerLeafPublicKey":"02cc",' +
        '"sellerPublicNonce":"aa","releaseFeeRate":3,' +
        '"returnAddress":"bcrt1qreturn","peachFeeAddress":"bcrt1qfee"}',
    );
  });

  it("builds the buyer release message with a fixed key order", () => {
    expect(
      getEscrowV4BuyerReleaseMessage({
        releaseSighash: "dd",
        buyerPublicNonce: "cc",
        releaseAddress: "bcrt1qrelease",
        sellerId: "02seller",
        buyerId: "03buyer",
        contractId: "1-2",
      }),
    ).toBe(
      '{"type":"peachEscrowV4BuyerRelease","contractId":"1-2",' +
        '"buyerId":"03buyer","sellerId":"02seller",' +
        '"releaseAddress":"bcrt1qrelease","buyerPublicNonce":"cc",' +
        '"releaseSighash":"dd"}',
    );
  });
});
