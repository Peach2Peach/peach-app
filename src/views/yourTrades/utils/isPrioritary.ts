const prioritaryStatus: TradeStatus[] = [
  "releaseEscrow",
  "claimEscrowRequired",
  "confirmCancelation",
  "refundAddressRequired",
  "refundTxSignatureRequired",
  "refundOrReviveRequired",
  "disputeWithoutEscrowFunded",
];

export const isPrioritary = (tradeStatus: TradeStatus, type?: Offer["type"]) =>
  prioritaryStatus.includes(tradeStatus) ||
  (tradeStatus === "wrongAmountFundedOnContractRefundWaiting" &&
    type === "ask");
