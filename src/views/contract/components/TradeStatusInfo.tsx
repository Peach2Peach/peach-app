import { View } from "react-native";
import { useWalletLabel } from "../../../components/offer/useWalletLabel";
import { PeachText } from "../../../components/text/PeachText";
import { HorizontalLine } from "../../../components/ui/HorizontalLine";
import { useOfferDetail } from "../../../hooks/query/useOfferDetail";
import tw from "../../../styles/tailwind";
import { getRefundSellOfferIdFromContract } from "../../../utils/contract/getRefundSellOfferIdFromContract";
import { isPaymentTooLate } from "../../../utils/contract/status/isPaymentTooLate";
import i18n from "../../../utils/i18n";
import { isSellOffer } from "../../../utils/offer/isSellOffer";
import { isCashTrade } from "../../../utils/paymentMethod/isCashTrade";
import { useContractContext } from "../context";
import { getBuyerDisputeStatusText } from "../helpers/getBuyerDisputeStatusText";
import { getSellerStatusText } from "../helpers/getSellerStatusText";
import { tradeInformationGetters } from "../helpers/tradeInformationGetters";
import { SummaryItem } from "./SummaryItem";

export const TradeStatusInfo = () => {
  const { contract, view } = useContractContext();
  return (
    <View style={tw`justify-center gap-5 grow`}>
      <SummaryItem
        label={i18n(
          `contract.summary.${view === "buyer" ? "seller" : "buyer"}`,
        )}
        value={tradeInformationGetters[view === "buyer" ? "seller" : "buyer"](
          contract,
        )}
      />
      <HorizontalLine />
      {view === "buyer" ? (
        <BuyerStatusText contract={contract} />
      ) : (
        <SellerStatusText contract={contract} />
      )}
    </View>
  );
};

function BuyerStatusText({ contract }: { contract: Contract }) {
  const text = getBuyerStatusText(contract);
  return <PeachText style={tw`md:body-l`}>{text}</PeachText>;
}

function getBuyerStatusText(contract: Contract) {
  if (contract.wasCanceledBySellerBeforeFundingTheEscrow) {
    return i18n("contract.buyer.cancelBeforeFunding");
  }
  if (contract.escrowFundingTimeLimitExpired) {
    return i18n("contract.buyer.sellerDidntFundEscrowInTime");
  }
  if (contract.escrowFundedWithWrongAmount) {
    return i18n("contract.buyer.escrowFundedWithWrongAmount");
  }

  const buyerCanceledTrade =
    !contract.cancelationRequested && contract.canceledBy === "buyer";
  const collaborativeTradeCancel = contract.cancelationRequested;
  const isCash = isCashTrade(contract.paymentMethod);
  if (isCash && contract.canceled) {
    return i18n(
      contract.canceledBy === "buyer"
        ? "contract.buyer.buyerCanceledCashTrade"
        : "contract.buyer.sellerCanceledCashTrade",
    );
  }

  const paymentWasTooLate = isPaymentTooLate(contract);
  if (buyerCanceledTrade) {
    return i18n("contract.buyer.buyerCanceledTrade");
  } else if (collaborativeTradeCancel) {
    const isResolved = contract.canceled;
    return i18n(
      isResolved
        ? "contract.buyer.collaborativeCancel.resolved"
        : "contract.buyer.collaborativeCancel.notResolved",
    );
  } else if (paymentWasTooLate) {
    return i18n(
      contract.canceled
        ? "contract.buyer.paymentWasTooLate"
        : "contract.buyer.paymentWasTooLate.waitingForSeller",
    );
  }

  return getBuyerDisputeStatusText(contract);
}

function SellerStatusText({ contract }: { contract: Contract }) {
  // the Sell Offer whose escrow holds the sats: before the move of a trade on
  // a non-VIP Sell Offer, that Sell Offer
  const { offer } = useOfferDetail(getRefundSellOfferIdFromContract(contract));
  const sellOffer = offer && isSellOffer(offer) ? offer : null;
  const walletLabel = useWalletLabel({ address: sellOffer?.returnAddress });
  const text = !sellOffer
    ? i18n("loading")
    : getSellerStatusText({ contract, sellOffer, walletLabel });

  return <PeachText style={tw`md:body-l`}>{text}</PeachText>;
}
