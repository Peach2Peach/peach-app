import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { ConfirmSlider } from "../../components/inputs/confirmSlider/ConfirmSlider";
import { useOnBuyerRefunded } from "../../hooks/useAutoRefundBuyerOnlyEscrows";
import { useShowErrorBanner } from "../../hooks/useShowErrorBanner";
import { ClosePopupAction } from "../../components/popup/actions/ClosePopupAction";
import { useClosePopup, useSetPopup } from "../../components/popup/GlobalPopup";
import { PopupAction } from "../../components/popup/PopupAction";
import { PeachText } from "../../components/text/PeachText";
import { useUser69Details } from "../../hooks/query/peach069/useUser69";
import { offerKeys, useOfferDetail } from "../../hooks/query/useOfferDetail";
import { useSelfUser } from "../../hooks/query/useSelfUser";
import { useRoute } from "../../hooks/useRoute";
import { ErrorPopup } from "../../popups/ErrorPopup";
import { patchSellOfferWithRefundTx } from "../../popups/tradeCancelation/patchSellOfferWithRefundTx";
import { useCancelContract } from "../../popups/tradeCancelation/useCancelContract";
import { useStartRefundPopup } from "../../popups/useStartRefundPopup";
import tw from "../../styles/tailwind";
import { getMessageToSignForAddress } from "../../utils/account/getMessageToSignForAddress";
import { signWithPeachUserKey } from "../../utils/account/signWithPeachUserKey";
import { getBuyerReleaseFields } from "../../utils/contract/getBuyerReleaseFields";
import { getSellOfferIdFromContract } from "../../utils/contract/getSellOfferIdFromContract";
import { getRefundSellOfferIdFromContract } from "../../utils/contract/getRefundSellOfferIdFromContract";
import { refundBuyerOnlyEscrow } from "../../utils/contract/refundBuyerOnlyEscrow";
import { claimEscrowV4 } from "../../utils/contract/claimEscrowV4";
import { refundEscrowV4 } from "../../utils/contract/refundEscrowV4";
import { isPaymentTooLate } from "../../utils/contract/status/isPaymentTooLate";
import i18n from "../../utils/i18n";
import { isSellOffer } from "../../utils/offer/isSellOffer";
import { peachAPI } from "../../utils/peachAPI";
import { getNewReleaseAddress } from "../../utils/wallet/getNewReleaseAddress";
import { peachWallet } from "../../utils/wallet/setWallet";
import { useContractContext } from "./context";
import { useConfirmPaymentSeller } from "./hooks/useConfirmPaymentSeller";
import { useContractMutation } from "./hooks/useContractMutation";
import { useRepublishOffer } from "./hooks/useRepublishOffer";

export function RepublishOfferSlider() {
  const { contract } = useContractContext();
  const { mutate: republishOffer, isPending, isSuccess } = useRepublishOffer();
  return (
    <ConfirmSlider
      onConfirm={() => republishOffer(contract)}
      isCallbackRunning={isPending}
      isSuccess={isSuccess}
      label1={i18n("republishOffer")}
      iconId="refreshCw"
    />
  );
}
export function RefundEscrowSlider() {
  const { contract } = useContractContext();
  const startRefund = useStartRefundPopup();
  // a trade on a non-VIP Sell Offer canceled before the move: the sats are
  // still in that Sell Offer's escrow
  const { offer } = useOfferDetail(getRefundSellOfferIdFromContract(contract));
  const onConfirm = () => {
    if (!offer || !isSellOffer(offer)) return;
    startRefund(offer);
  };
  return (
    <ConfirmSlider
      onConfirm={onConfirm}
      enabled={!!offer}
      label1={i18n("refundEscrow")}
      iconId="rotateCounterClockwise"
    />
  );
}

/**
 * @description escrow v4: the seller refunds through their own leaf, signing
 * for its hash only. Peach adds the buyer's secret and broadcasts.
 */
export function EscrowV4RefundSlider() {
  const { contract } = useContractContext();
  const queryClient = useQueryClient();
  const { isPending, isSuccess, mutate } = useContractMutation(
    { id: contract.id },
    {
      mutationFn: () => refundEscrowV4(contract.id).then(() => undefined),
      // the status text reads `refunded` from the sell offer
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: offerKeys.detail(getSellOfferIdFromContract(contract)),
        }),
    },
    { optimistic: false },
  );
  return (
    <ConfirmSlider
      onConfirm={() => mutate()}
      isCallbackRunning={isPending}
      isSuccess={isSuccess}
      label1={i18n("refundEscrow")}
      iconId="rotateCounterClockwise"
    />
  );
}

/**
 * @description escrow v4, after a ruling for the buyer: the seller won't sign
 * the release, so the buyer claims through their own leaf. Peach adds the
 * seller's secret and broadcasts.
 */
export function ClaimEscrowV4Slider() {
  const { contract } = useContractContext();
  const { isPending, isSuccess, mutate } = useContractMutation(
    { id: contract.id },
    { mutationFn: () => claimEscrowV4(contract.id).then(() => undefined) },
    { optimistic: false },
  );
  return (
    <ConfirmSlider
      onConfirm={() => mutate()}
      isCallbackRunning={isPending}
      isSuccess={isSuccess}
      label1={i18n("contract.claimEscrow")}
      iconId="download"
    />
  );
}

/**
 * @description escrowVersion 3: only the buyer can spend the escrow, so a
 * canceled trade needs their signature to give the seller their sats back.
 * It is signed automatically as soon as the screen opens; refundBuyerOnlyEscrow
 * checks the fresh contract and the server first, and does nothing unless a
 * refund is really due. Renders nothing.
 */
export function AutoBuyerRefund() {
  const { contract } = useContractContext();
  const showErrorBanner = useShowErrorBanner();
  const onBuyerRefunded = useOnBuyerRefunded();
  const { mutate } = useMutation({
    mutationFn: (contractId: string) => refundBuyerOnlyEscrow(contractId),
    onError: (err: Error) => showErrorBanner(err),
    onSuccess: (result, contractId) => {
      if (result === "refunded") onBuyerRefunded(contractId);
    },
  });

  // once per screen visit, so a failure doesn't turn into a retry loop
  useEffect(() => {
    mutate(contract.id);
  }, [contract.id, mutate]);

  return null;
}

export function PaymentMadeSlider() {
  const { contractId } = useRoute<"contract">().params;
  const { contract } = useContractContext();
  const { user: selfUser } = useSelfUser();
  const { user: selfUser69 } = useUser69Details();

  const { isPending, isSuccess, mutate } = useContractMutation(
    { id: contract.id },
    {
      mutationFn: async () => {
        if (contract.releaseAddress) {
          const { error: err } =
            await peachAPI.private.contract.confirmPaymentBuyer({
              contractId,
              ...(await getBuyerReleaseFields({
                contractId,
              })),
            });
          if (err) throw new Error(err.error);

          return;
        } else {
          if (!peachWallet) {
            throw Error("Wallet is not defined");
          }
          if (!selfUser) {
            throw Error("Self User is not defined");
          }
          if (!selfUser69) {
            throw Error("Self User69 is not defined");
          }

          const { address: releaseAddress, index } = getNewReleaseAddress(
            selfUser69.lastAddressUsedIndex,
          );

          const message = getMessageToSignForAddress(
            selfUser.id,
            releaseAddress,
          );

          const releaseAddressMessageSignature = peachWallet.signMessage(
            message,
            index,
          );
          const peachUserSignature = signWithPeachUserKey(message);
          const { error: err } =
            await peachAPI.private.contract.confirmPaymentBuyer({
              contractId,
              releaseAddress,
              releaseAddressMessageSignature,
              peachUserSignature,
              ...(await getBuyerReleaseFields({
                contractId,
                releaseAddress,
              })),
            });
          if (err) throw new Error(err.error);
        }
      },
    },
    // keep the slider mounted (showing the spinner) until the request actually
    // resolves, instead of optimistically advancing to the next trade status
    { optimistic: false },
  );

  return (
    <ConfirmSlider
      enabled={!isPaymentTooLate(contract)}
      onConfirm={() => mutate()}
      isCallbackRunning={isPending}
      isSuccess={isSuccess}
      label1={i18n("contract.payment.buyer.confirm")}
      label2={i18n("contract.payment.made")}
    />
  );
}

export function PaymentReceivedSlider() {
  const setPopup = useSetPopup();
  const closePopup = useClosePopup();
  const { contract } = useContractContext();
  const { isPending, mutate } = useConfirmPaymentSeller({
    contract,
    optimisticContract: {
      paymentConfirmed: new Date(),
      tradeStatus: "rateUser",
    },
    // "rateUser" opens the rating screen, whose request the server rejects
    // until this confirmation has finished
    optimistic: "afterSuccess",
  });

  const revolutPopupContent = (
    <>
      <PeachText>
        <PeachText style={tw`text-black-100 font-bold`}>
          {i18n(`contract.seller.revolutWarning1.text`)}
        </PeachText>
        <PeachText style={tw`text-black-100`}>
          {i18n("contract.seller.revolutWarning2.text")}
        </PeachText>
      </PeachText>

      <PeachText style={tw`text-black-100`}>
        {i18n(`contract.seller.confirmPaymentReceivedLastChance.text`)}
      </PeachText>
    </>
  );

  const paypalPopupContent = (
    <>
      <PeachText>
        <PeachText style={tw`text-black-100 font-bold`}>
          {i18n("contract.seller.paypalWarning1.text")}
        </PeachText>
        <PeachText style={tw`text-black-100`}>
          {i18n("contract.seller.paypalWarning2.text")}
        </PeachText>
      </PeachText>

      <PeachText style={tw`text-black-100`}>
        {i18n(`contract.seller.confirmPaymentReceivedLastChance.text`)}
      </PeachText>
    </>
  );

  const getPopupContent = () => {
    if (contract.paymentMethod === "revolut") return revolutPopupContent;
    if (contract.paymentMethod === "paypal") return paypalPopupContent;
    return i18n(`contract.seller.confirmPaymentReceivedLastChance.text`);
  };

  const showLastConfirmationPopup = () => {
    setPopup(
      <ErrorPopup
        title={i18n(`contract.seller.confirmPaymentReceivedLastChance.title`)}
        content={getPopupContent()}
        actions={
          <>
            <PopupAction
              label={i18n("yesProceed")}
              iconId="thumbsUp"
              onPress={() => {
                closePopup();
                mutate();
              }}
            />

            <ClosePopupAction reverseOrder />
          </>
        }
      />,
    );
  };

  const label1 = contract.disputeActive
    ? "contract.payment.disputeIsActive"
    : "contract.payment.confirm";

  return (
    <ConfirmSlider
      enabled={!isPending && !contract.disputeActive}
      onConfirm={showLastConfirmationPopup}
      // Sliding only opens the confirmation popup, so the knob snaps back
      // (undefined) and spins only once the request runs. A defined value
      // would hold it at the end, stuck there if the popup is closed.
      isCallbackRunning={isPending || undefined}
      label1={i18n(label1)}
      label2={i18n("contract.payment.received")}
    />
  );
}
export function CancelTradeSlider() {
  const { contract } = useContractContext();
  const { isPending, isSuccess, mutate } = useCancelContract({
    contractId: contract.id,
    // keep the slider mounted (showing the spinner) until the request actually
    // resolves, instead of optimistically advancing to the next trade status
    optimistic: false,
  });

  const cancelContract = () => {
    mutate(undefined, {
      onSuccess: async ({ psbt }) => {
        if (psbt) await patchSellOfferWithRefundTx(contract, psbt);
      },
    });
  };

  return (
    <ConfirmSlider
      iconId="xCircle"
      onConfirm={cancelContract}
      isCallbackRunning={isPending}
      isSuccess={isSuccess}
      label1={i18n("contract.seller.paymentTimerHasRunOut.cancelTrade")}
    />
  );
}
export function ExtendTimerSlider() {
  const { contractId } = useRoute<"contract">().params;
  const { isPending, isSuccess, mutate } = useContractMutation(
    { id: contractId },
    {
      mutationFn: async () => {
        const { result, error: err } =
          await peachAPI.private.contract.extendPaymentTimer({ contractId });
        if (!result || err)
          throw new Error(err?.error || "Error extending payment timer");
      },
    },
    // keep the slider mounted (showing the spinner) until the request actually
    // resolves, instead of optimistically advancing to the next trade status
    { optimistic: false },
  );

  return (
    <ConfirmSlider
      iconId="arrowRightCircle"
      onConfirm={() => mutate()}
      isCallbackRunning={isPending}
      isSuccess={isSuccess}
      label1={i18n("contract.seller.giveMoreTime")}
    />
  );
}
export function ResolveCancelRequestSliders() {
  const { contractId } = useRoute<"contract">().params;

  const { mutate: continueTrade } = useContractMutation(
    { id: contractId, cancelationRequested: false },
    {
      mutationFn: async () => {
        const { error: err } =
          await peachAPI.private.contract.rejectContractCancelation({
            contractId,
          });
        if (err) throw new Error(err.error);
      },
    },
  );

  const { mutate: cancelTrade } = useContractMutation(
    { id: contractId, canceled: true, cancelationRequested: false },
    {
      mutationFn: async () => {
        const { error: err } =
          await peachAPI.private.contract.confirmContractCancelation({
            contractId,
          });
        if (err) throw new Error(err.error);
      },
    },
  );

  return (
    <>
      <ConfirmSlider
        onConfirm={() => cancelTrade()}
        label1={i18n("contract.cancelationRequested.agree")}
        iconId="xCircle"
      />
      <ConfirmSlider
        onConfirm={() => continueTrade()}
        label1={i18n("contract.cancelationRequested.continueTrade")}
        iconId="arrowRightCircle"
      />
    </>
  );
}
export function ReleaseEscrowSlider() {
  const { contract } = useContractContext();
  const { isPending, isSuccess, mutate } = useConfirmPaymentSeller({
    contract,
    // keep the slider mounted (showing the spinner) until the request actually
    // resolves, instead of optimistically advancing to the next trade status
    optimistic: false,
  });

  return (
    <ConfirmSlider
      label1={i18n("releaseEscrow")}
      onConfirm={() => mutate()}
      isCallbackRunning={isPending}
      isSuccess={isSuccess}
    />
  );
}
