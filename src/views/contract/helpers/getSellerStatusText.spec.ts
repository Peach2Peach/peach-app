import { contract } from "../../../../peach-api/src/testData/contract";
import { getSellerStatusText } from "./getSellerStatusText";

const getText = (
  contractUpdate: Partial<Contract>,
  { refunded }: { refunded: boolean },
) =>
  getSellerStatusText({
    contract: {
      ...contract,
      escrowVersion: 4,
      canceled: true,
      cancelationRequested: false,
      disputeWinner: undefined,
      paymentMade: null,
      paymentExpectedBy: undefined,
      ...contractUpdate,
    } as Contract,
    sellOffer: { type: "ask", refunded } as SellOffer,
    walletLabel: "Peach wallet",
    // i18n puts a non-breaking space before the last word
  }).replace(/\u00a0/gu, " ");

describe("getSellerStatusText", () => {
  it("says the refund is available after the buyer canceled", () => {
    const text = getText(
      { canceledBy: "buyer", tradeStatus: "refundTxSignatureRequired" },
      { refunded: false },
    );
    expect(text).toBe(
      "The buyer canceled the trade and you can now get refunded.",
    );
  });

  it("says the refund was done after the buyer canceled", () => {
    const text = getText(
      { canceledBy: "buyer", tradeStatus: "tradeCanceled" },
      { refunded: true },
    );
    expect(text).toBe(
      "The buyer canceled the trade and you have been refunded. Check your Peach wallet.",
    );
  });

  it("says the refund is available after a wrong funding amount", () => {
    const text = getText(
      { tradeStatus: "wrongAmountFundedOnContractRefundWaiting" },
      { refunded: false },
    );
    expect(text).toMatch(/You can get refunded now\.$/u);
  });

  it("says the refund was done after a wrong funding amount", () => {
    const text = getText(
      { tradeStatus: "wrongAmountFundedOnContract" },
      { refunded: true },
    );
    expect(text).toBe(
      "You funded the escrow with the wrong amount, so the trade was canceled and you have been refunded. Check your Peach wallet.",
    );
  });

  it("keeps the general refund text after a dispute", () => {
    const text = getText(
      {
        canceledBy: "buyer",
        disputeWinner: "seller",
        tradeStatus: "tradeCanceled",
      },
      { refunded: true },
    );
    expect(text).toBe(
      "You've decided to refund this trade to your Peach wallet.",
    );
  });
});
