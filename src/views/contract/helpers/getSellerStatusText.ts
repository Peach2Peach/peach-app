import { contractIdToHex } from "../../../utils/contract/contractIdToHex";
import { isPaymentTooLate } from "../../../utils/contract/status/isPaymentTooLate";
import i18n from "../../../utils/i18n";
import { isBuyerOnlyEscrow } from "../../../utils/offer/isBuyerOnlyEscrow";
import { getSellerDisputeStatusText } from "./getSellerDisputeStatusText";

export function getSellerStatusText({
  contract,
  sellOffer,
  walletLabel,
}: {
  contract: Contract;
  sellOffer: SellOffer;
  walletLabel: string;
}) {
  if (contract.wasCanceledBySellerBeforeFundingTheEscrow) {
    return i18n("contract.seller.cancelBeforeFunding");
  }
  if (contract.escrowFundingTimeLimitExpired) {
    return i18n("contract.seller.sellerDidntFundEscrowInTime");
  }
  // the server only sends this status once the escrow was refunded
  if (contract.tradeStatus === "wrongAmountFundedOnContract") {
    return i18n(
      "contract.seller.escrowFundedWithWrongAmount.refunded",
      walletLabel,
    );
  }
  if (contract.tradeStatus === "wrongAmountFundedOnContractRefundWaiting") {
    return i18n("contract.seller.escrowFundedWithWrongAmountRefundWaiting");
  }
  const [hasDisputeWinner, paymentWasTooLate] = [
    !!contract.disputeWinner,
    isPaymentTooLate(contract),
  ];

  if (paymentWasTooLate) {
    if (!contract.canceled) {
      return i18n(
        "contract.seller.paymentTimerHasRunOut.text",
        contractIdToHex(contract.id),
      );
    }
    i18n("contract.seller.refundOrRepublish.offer", walletLabel);
  }

  // escrowVersion 3: the buyer signs the refund, so once the contract has left
  // refundTxSignatureRequired the sats are on their way back to the seller
  if (
    isBuyerOnlyEscrow(contract) &&
    contract.canceled &&
    (sellOffer?.refunded || contract.tradeStatus === "tradeCanceled")
  ) {
    return i18n("contract.seller.refund.refundedByBuyer", walletLabel);
  }

  if (sellOffer.newOfferId) return i18n("contract.seller.republished");
  if (sellOffer.refunded) return getRefundedText(contract, walletLabel);
  if (hasDisputeWinner) {
    return getSellerDisputeStatusText(contract);
  }

  if (
    contract.tradeStatus === "refundTxSignatureRequired" &&
    isBuyerOnlyEscrow(contract)
  ) {
    return i18n("contract.seller.refund.waitingForBuyer");
  }

  const isRepublishAvailable =
    contract.tradeStatus === "refundOrReviveRequired";
  if (isRepublishAvailable) {
    if (contract.canceledBy === "buyer") {
      if (!contract.cancelationRequested) {
        return i18n("contract.seller.buyerCanceledWithoutRequest", walletLabel);
      }
      return i18n("contract.seller.buyerAgreedToCancel");
    }
    return i18n("contract.seller.refundOrRepublish.trade", walletLabel);
  }
  return i18n(
    contract.canceledBy === "buyer" && !contract.cancelationRequested
      ? "contract.seller.refund.buyerCanceled"
      : "contract.seller.refund",
  );
}

function getRefundedText(contract: Contract, walletLabel: string) {
  const buyerCanceled =
    contract.canceledBy === "buyer" &&
    !contract.cancelationRequested &&
    !contract.disputeWinner;
  return i18n(
    buyerCanceled
      ? "contract.seller.refund.buyerCanceled.refunded"
      : "contract.seller.refunded",
    walletLabel,
  );
}
