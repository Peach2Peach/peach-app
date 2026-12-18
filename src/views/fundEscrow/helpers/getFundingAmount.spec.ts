import { sellOffer } from "../../../../tests/unit/data/offerData";
import {
  getFundingAmount,
  getSellOfferAmountFromFunding,
  getSellOfferFundingAmount,
} from "./getFundingAmount";

describe("getFundingAmount", () => {
  it("should get funding amount for a single sell offer", () => {
    expect(getFundingAmount(undefined, sellOffer.amount)).toEqual(
      sellOffer.amount,
    );
  });
  it("should get funding amount for a multiple sell offers", () => {
    const offerIds = ["1", "2", "3"];
    expect(getFundingAmount(offerIds, sellOffer.amount)).toEqual(
      sellOffer.amount * offerIds.length,
    );
  });
  it("should return 0 if no sell offer has been passed", () => {
    expect(getFundingAmount(undefined)).toEqual(0);
  });
});

describe("getSellOfferFundingAmount", () => {
  it("is the amount for any Sell Offer but a non-VIP one", () => {
    expect(getSellOfferFundingAmount({ amount: 100000 })).toEqual(100000);
  });
  it("adds the move fee of a non-VIP Sell Offer", () => {
    expect(getSellOfferFundingAmount({ amount: 100000, moveFee: 555 })).toEqual(
      100555,
    );
  });
  it("never funds more than the highest move fee the server can set", () => {
    expect(
      getSellOfferFundingAmount({ amount: 100000, moveFee: 50000 }),
    ).toEqual(101110);
  });
  it("ignores a move fee that isn't a positive whole number", () => {
    for (const moveFee of [-1, 0, 1.5, NaN]) {
      expect(getSellOfferFundingAmount({ amount: 100000, moveFee })).toEqual(
        100000,
      );
    }
  });
});

describe("getSellOfferAmountFromFunding", () => {
  const funding = { amounts: [40000] } as FundingStatus;
  it("is everything funded for any Sell Offer but a non-VIP one", () => {
    expect(getSellOfferAmountFromFunding({ funding })).toEqual(40000);
  });
  it("leaves the move fee out for a non-VIP Sell Offer", () => {
    expect(getSellOfferAmountFromFunding({ funding, moveFee: 111 })).toEqual(
      39889,
    );
  });
});
