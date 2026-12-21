/**
 * @description The single-sig escrow release added server errors that are plain
 * English sentences instead of error codes. Map them onto keys the app can
 * translate, so the user gets a proper message instead of the raw sentence.
 */
const SERVER_ERROR_MESSAGES: Record<string, string> = {
  "please update the app to the latest version": "APP_UPDATE_REQUIRED",
  "you are not allowed to sell": "SELLING_NOT_ALLOWED",
  "you are not allowed to sell with these payment details. please use payment details you have already used in a previous successful sale":
    "SELLING_ONLY_ALLOWED_WITH_PAST_SUCCESSFUL_SALES_PAYMENT_DETAILS",
  "you are not allowed to buy": "BUYING_NOT_ALLOWED",
  "you are not allowed to buy with these payment details. please use payment details you have already used in a previous successful purchase":
    "BUYING_ONLY_ALLOWED_WITH_PAST_SUCCESSFUL_PURCHASES_PAYMENT_DETAILS",
  "you already have an ongoing trade": "ONGOING_TRADE_EXISTS",
  "the seller already has an ongoing trade": "SELLER_HAS_ONGOING_TRADE",
  "you are not able to republish. please refund": "REPUBLISH_NOT_POSSIBLE",
  "this sell offer can no longer be traded": "SELL_OFFER_NOT_TRADEABLE",
  "this escrow can only be refunded by the seller": "REFUND_ONLY_BY_SELLER",
  "you dont have enough reputation to create a buy offer. please interact with sell offers instead":
    "BUY_OFFER_NOT_ELIGIBLE",
  "buy offer does not have a valid public key": "BUY_OFFER_UNAVAILABLE",
  "the amount is too small for the current network fees":
    "AMOUNT_TOO_SMALL_FOR_FEES",
  "invalid public key ownership proof": "BUY_OFFER_NOT_PUBLISHED",
};

export const getServerErrorMessageKey = (message: string) =>
  SERVER_ERROR_MESSAGES[message.trim().toLowerCase().replace(/\.$/u, "")];
