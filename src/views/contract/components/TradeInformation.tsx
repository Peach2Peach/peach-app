import { AddressIndex } from "../../../utils/wallet/bdkShim";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, View } from "react-native";
import txInMempool from "../../../assets/escrow/tx-in-mempool.png";
import { BitcoinAddress } from "../../../components/bitcoin/BitcoinAddress";
import { PeachText } from "../../../components/text/PeachText";
import { SimpleTimer, Timer } from "../../../components/text/Timer";
import { SATSINBTC } from "../../../constants";
import { useContractDetail } from "../../../hooks/query/useContractDetail";
import { useFundingStatus } from "../../../hooks/query/useFundingStatus";
import tw from "../../../styles/tailwind";
import { getSellOfferIdFromContract } from "../../../utils/contract/getSellOfferIdFromContract";
import i18n from "../../../utils/i18n";
import { createEscrowForOffer } from "../../../utils/offer/createEscrowForOffer";
import { peachWallet } from "../../../utils/wallet/setWallet";
import { isEscrowV4Verified } from "../../../utils/escrowV4/isEscrowV4Verified";
import { isEscrowV4 } from "../../../utils/escrowV4/escrowV4";
import { submitEscrowV4SellerData } from "../../../utils/escrowV4/escrowV4SellerData";
import { getOriginSellOfferId } from "../../../utils/escrowV4/escrowV4Wallets";
import { parseError } from "../../../utils/parseError";
import { Button } from "../../../components/buttons/Button";
import { EscrowVerificationFailed } from "../../fundEscrow/components/EscrowVerificationFailed";
import { FundFromPeachWalletButton } from "../../fundEscrow/FundFromPeachWalletButton";
import { FundingAmount } from "../../fundEscrow/FundingAmount";
import { useContractContext } from "../context";
import { useBuyOfferTradeDetailsCheck } from "../hooks/useBuyOfferTradeDetailsCheck";
import { shouldShowTradeStatusInfo } from "../helpers/shouldShowTradeStatusInfo";
import { TradeDetails } from "./TradeDetails";
import { TradeStatusInfo } from "./TradeStatusInfo";

export const isFundingTradeStatus = (
  tradeStatus: string,
  tradeIsCanceled: boolean = false,
): boolean => {
  if (tradeStatus === "disputeWithoutEscrowFunded" && tradeIsCanceled) {
    return false;
  }

  return [
    "createEscrow",
    "fundEscrow",
    "waitingForFunding",
    "escrowWaitingForConfirmation",
    "disputeWithoutEscrowFunded",
  ].includes(tradeStatus);
};

export const TradeInformation = () => {
  const { contract, view } = useContractContext();
  const escrowVerified = useMemo(
    () => isEscrowV4Verified(contract, view),
    [contract, view],
  );
  const tradeDetailsCheck = useBuyOfferTradeDetailsCheck(contract, view);
  const isFunding = isFundingTradeStatus(
    contract.tradeStatus,
    contract.wasCanceledBySellerBeforeFundingTheEscrow,
  );

  // escrow v4: never show the address to fund, or the payment details to pay,
  // for an escrow that isn't the one both traders agreed to
  if (!escrowVerified) return <EscrowVerificationFailed />;

  // trades from a Buy Offer: nor for a trade that doesn't match the trade
  // details both traders signed
  if (tradeDetailsCheck.status === "pending")
    return <ActivityIndicator style={tw`grow`} />;
  if (tradeDetailsCheck.status === "failed") {
    const errorKey =
      isFunding &&
      tradeDetailsCheck.errorKey === "INVALID_CONTRACT_TRADE_DETAILS"
        ? "INVALID_CONTRACT_TRADE_DETAILS_BEFORE_FUNDING"
        : tradeDetailsCheck.errorKey;
    return <EscrowVerificationFailed errorKey={errorKey} />;
  }

  if (isFunding) {
    return <FundEscrow />;
  }
  return shouldShowTradeStatusInfo(contract, view) ? (
    <TradeStatusInfo />
  ) : (
    <TradeDetails />
  );
};

function FundEscrow() {
  const { view } = useContractContext();
  return (
    <View style={tw`grow`}>
      {view === "buyer" ? <BuyerFundEscrow /> : <SellerFundEscrow />}
    </View>
  );
}

function BuyerFundEscrow() {
  const { contract } = useContractContext();
  if (!contract.fundingExpectedBy)
    throw Error("expected contract.fundingExpectedBy");
  const { fundingStatus, isLoading } = useFundingStatus(
    getSellOfferIdFromContract(contract),
  );

  if (isLoading) return <ActivityIndicator size="large" />;
  if (
    fundingStatus?.status === "MEMPOOL" ||
    fundingStatus?.status === "FUNDED" // for regtest purposes TODO validate this (came from p4t)
  ) {
    return (
      <View style={tw`items-center justify-center gap-8 grow`}>
        <PeachText style={tw`text-center body-l`}>
          {i18n("offer.sellerSuccessfullyFunded")}
          {""}
        </PeachText>
        <PeachText style={tw`text-center body-l text-error-main`}>
          {i18n("offer.sellerSuccessfullyFunded2")}
        </PeachText>

        <Image
          source={txInMempool}
          style={{ width: 311, height: 224 }}
          resizeMode="contain"
        />
        <PeachText style={tw`body-s text-center`}>
          {i18n("contract.chatAvailableOnceEscrowFunded")}
        </PeachText>
      </View>
    );
  }
  return (
    <View style={tw`items-center justify-center gap-8 grow`}>
      <PeachText style={tw`body-l text-center`}>
        {i18n("offer.requiredAction.sellerHasntFunded")}
        {""}
      </PeachText>
      <PeachText style={tw`body-l text-center text-error-main`}>
        {i18n("offer.requiredAction.sellerHasntFunded2")}
      </PeachText>
      <PeachText style={tw`body-s text-center`}>
        {i18n("contract.chatAvailableOnceEscrowFunded")}
      </PeachText>
      <Image
        source={txInMempool}
        style={{ width: 311, height: 224 }}
        resizeMode="contain"
      />
      <Timer
        text={i18n("offer.requiredAction.sellerShouldFundIn")}
        end={contract.fundingExpectedBy}
      />
    </View>
  );
}

function SellerFundEscrow() {
  const { contract } = useContractContext();
  if (!contract.fundingExpectedBy)
    throw Error("expected contract.fundingExpectedBy");
  const sellOfferId = getSellOfferIdFromContract(contract);
  const { refetch: refetchContract } = useContractDetail(contract.id);
  const { fundingStatus, isLoading, refetch } = useFundingStatus(sellOfferId);
  const [fundedEscrow, setFundedEscrow] = useState(false);
  const [setupError, setSetupError] = useState<string>();
  // a trade on a non-VIP Sell Offer: the escrow is funded by moving that
  // offer's escrow, never by sending to it
  const isMove = getOriginSellOfferId(contract) !== undefined;

  useEffect(() => {
    const setupEscrow = async () => {
      if (!peachWallet) {
        throw Error("Peach Wallet not Ready");
      }

      // escrow v4: the contract starts without our part of the escrow, which
      // only this phone can make (our key, our nonce), signed with our Peach ID
      if (isEscrowV4(contract)) {
        await submitEscrowV4SellerData(contract);
      } else {
        const { address: returnAddress } = await peachWallet.getAddress(
          AddressIndex.LastUnused,
          "internal",
        );
        await createEscrowForOffer({ offerId: sellOfferId, returnAddress });
      }

      await refetch();
      await refetchContract();
    };

    if (
      contract &&
      !contract.escrow &&
      !contract.canceled &&
      !fundedEscrow &&
      !isLoading
    ) {
      setFundedEscrow(true);
      setSetupError(undefined);
      setupEscrow().catch((e) => {
        // refetch first: another device may have sent it in the meantime
        refetchContract();
        setSetupError(parseError(e));
      });
    }
  }, [contract, sellOfferId, fundedEscrow]);

  if (setupError && !contract.escrow) {
    return (
      <View style={tw`items-center justify-center gap-4 grow px-4`}>
        <PeachText style={tw`text-center h6 text-error-main`}>
          {i18n("CREATE_ESCROW_ERROR.title")}
        </PeachText>
        <PeachText style={tw`text-center body-m`}>
          {i18n("CREATE_ESCROW_ERROR.text")}
        </PeachText>
        <Button onPress={() => setFundedEscrow(false)}>{i18n("retry")}</Button>
      </View>
    );
  }

  // const setOverlay = useSetGlobalOverlay();
  // useEffect(() => {
  //   if (fundingStatus?.status === "FUNDED" && showPopup) {
  //     toggle();
  //     setOverlay(
  //       <EscrowOfContractFunded
  //         shouldGoBack={false}
  //         contractId={contract.id}
  //       />,
  //     );
  //   }
  // }, [fundingStatus, contract.id, setOverlay, toggle, showPopup]);

  if (isLoading) return <ActivityIndicator size="large" />;
  // once sent, the move is shown like any funding in the mempool
  const isMoveSent =
    fundingStatus?.status === "MEMPOOL" || fundingStatus?.status === "FUNDED";
  if (isMove && !isMoveSent) {
    return (
      <View style={tw`items-center justify-center gap-4 grow px-4`}>
        <PeachText style={tw`h6 text-center`}>
          {i18n("contract.escrowV4.move.title")}
        </PeachText>
        <PeachText style={tw`body-m text-center`}>
          {i18n("contract.escrowV4.move.text")}
        </PeachText>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (fundingStatus?.status === "MEMPOOL" || isMove) {
    return (
      <View style={tw`items-center justify-center gap-8 grow`}>
        <PeachText style={tw`body-l`}>
          {i18n("offer.escrow.transactionPending")}
        </PeachText>
        <Image
          source={txInMempool}
          style={{ width: 311, height: 224 }}
          resizeMode="contain"
        />
        <PeachText style={tw`body-s text-center`}>
          {i18n("contract.chatAvailableOnceEscrowFunded")}
        </PeachText>
      </View>
    );
  }
  return (
    <View style={tw`items-center gap-4 grow`}>
      <View style={tw`items-center justify-center gap-1`}>
        <PeachText style={tw`h6 text-center`}>
          {i18n("offer.fundWithin")}
        </PeachText>
        <SimpleTimer
          style={tw`h5 text-error-main`}
          end={contract.fundingExpectedBy}
        />
      </View>
      <FundingAmount fundingAmount={contract.amount} />
      {!!contract.escrow && !!fundingStatus && (
        <>
          <BitcoinAddress
            address={contract.escrow}
            offerId={sellOfferId}
            amount={contract.amount / SATSINBTC}
          />
          <PeachText style={tw`body-s text-center`}>
            {i18n("contract.chatAvailableOnceEscrowFunded")}
          </PeachText>
          <FundFromPeachWalletButton
            address={contract.escrow}
            addresses={[contract.escrow]}
            amount={contract.amount}
            fundingStatus={fundingStatus}
          />
        </>
      )}
    </View>
  );
}
