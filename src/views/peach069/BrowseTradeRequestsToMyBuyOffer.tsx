import { getUserProvenPgpPublicKeys } from "../../utils/account/getProvenPgpPublicKeys";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { BuyOffer69TradeRequest } from "../../../peach-api/src/@types/offer";
import { Button } from "../../components/buttons/Button";
import { Header } from "../../components/Header";
import { useSetToast } from "../../components/toast/Toast";
import { MSINASECOND } from "../../constants";
import { useShowErrorBanner } from "../../hooks/useShowErrorBanner";
import { useSubmitMissingBuyOfferInstantTradeSignature } from "../../hooks/useSubmitMissingBuyOfferInstantTradeSignature";
import { submitBuyOfferPublicKey } from "../../utils/offer/submitBuyOfferPublicKey";
import { TradeRequestsReceived } from "../../components/matches/TradeRequestsReceived";
import { getPaymentDataFromOffer } from "../../components/matches/utils/getPaymentDataFromOffer";
import { SellOrBuyOfferSummary } from "../../components/offer/SellOfferSummary";
import { useWalletLabel } from "../../components/offer/useWalletLabel";
import { PeachScrollView } from "../../components/PeachScrollView";
import { useClosePopup, useSetPopup } from "../../components/popup/GlobalPopup";
import { Screen } from "../../components/Screen";
import { PeachText } from "../../components/text/PeachText";
import { useBuyOfferDetail } from "../../hooks/query/peach069/useBuyOffer";
import { useBuyOfferTradeRequestsReceived } from "../../hooks/query/peach069/useBuyOfferTradeRequests";
import { useRoute } from "../../hooks/useRoute";
import { useStackNavigation } from "../../hooks/useStackNavigation";
import { CancelBuyOffer68Popup } from "../../popups/CancelBuyOffer69Popup";
import { HelpPopup } from "../../popups/HelpPopup";
import tw from "../../styles/tailwind";
import i18n from "../../utils/i18n";
import { headerIcons } from "../../utils/layout/headerIcons";
import { StackNavigation } from "../../utils/navigation/handlePushNotification";
import { offerIdToHex } from "../../utils/offer/offerIdToHex";
import { cleanPaymentData } from "../../utils/paymentMethod/cleanPaymentData";
import { encryptPaymentData } from "../../utils/paymentMethod/encryptPaymentData";
import { peachAPI } from "../../utils/peachAPI";
import { decrypt } from "../../utils/pgp/decrypt";
import { getExpiryString } from "../../utils/string/msToLongerTimer";
import { getDefaultOfferCurrency } from "../../utils/paymentMethod/getDefaultOfferCurrency";
import { useSettingsStore } from "../../store/settingsStore/useSettingsStore";
import { decryptSymmetricKey } from "../contract/helpers/decryptSymmetricKey";
import { hasValidSignature } from "../contract/helpers/hasValidSignature";
import { LoadingScreen } from "../loading/LoadingScreen";
import { error as logError } from "../../utils/log/error";
import { countersignBuyOfferTradeDetails } from "./helpers/buyOfferTradeDetails";
import { isInvalidTradeDetailsError } from "./helpers/countersignEncryptedTradeDetails";

const rejectTradeRequest = async (
  buyOfferId: number,
  userId: string,
): Promise<void> => {
  await peachAPI.private.peach069.rejectBuyOfferTradeRequestReceivedByIds({
    buyOfferId,
    userId,
  });
};

const goToChat = async (
  navigation: StackNavigation,
  buyOfferId: number,
  userId: string,
): Promise<void> => {
  navigation.navigate("tradeRequestChat", {
    offerId: String(buyOfferId),
    offerType: "buy",
    requestingUserId: userId,
  });
};

const acceptTradeRequest = async (
  buyOffer: Pick<BuyOffer69, "id" | "paymentData"> & { amountSats: number },
  tradeRequest: BuyOffer69TradeRequest,
  selfUser: User,
  navigation: StackNavigation,
  handleError: Function,
  myPgpPubKey: string,
): Promise<void> => {
  const ress = await peachAPI.public.user.getUser({
    userId: tradeRequest.userId,
  });
  const pgpPubKeysOfRequestingUser = ress.result?.pgpPublicKeys;

  if (!pgpPubKeysOfRequestingUser)
    throw Error("missing requesting user pgp keys");

  // the buyer countersigns the seller's trade details, only after checking
  // they are authentic and describe this exact trade
  let encryptedTradeDetailsBuyerSignature: string;
  try {
    encryptedTradeDetailsBuyerSignature =
      await countersignBuyOfferTradeDetails({
        encryptedTradeDetails: tradeRequest.encryptedTradeDetails,
        encryptedTradeDetailsSellerSignature:
          tradeRequest.encryptedTradeDetailsSellerSignature,
        seller: {
          id: tradeRequest.userId,
          pgpPublicKeys: pgpPubKeysOfRequestingUser,
        },
        expected: {
          buyer: selfUser.id,
          offerId: buyOffer.id,
          amount: buyOffer.amountSats,
          paymentMethod: tradeRequest.paymentMethod,
          currency: tradeRequest.currency,
        },
      });
  } catch (e) {
    if (!isInvalidTradeDetailsError(e)) throw e;
    logError("refusing to countersign trade details", tradeRequest.userId, e);
    handleError({ error: "INVALID_TRADE_DETAILS" });
    return;
  }

  const selfEncryptedPaymentData =
    buyOffer.paymentData[tradeRequest.paymentMethod as PaymentMethod]
      ?.selfEncrypted;

  const selfEncryptedPaymentDataSignature =
    buyOffer.paymentData[tradeRequest.paymentMethod as PaymentMethod]
      ?.selfEncryptedSignature;

  let paymentData: PaymentData | undefined = undefined;

  const { paymentData: paymentDataMatched } = await getPaymentDataFromOffer(
    buyOffer as unknown as BuyOffer,
    tradeRequest.paymentMethod as PaymentMethod,
  );

  paymentData = paymentDataMatched;

  if (
    !paymentData &&
    selfEncryptedPaymentData &&
    selfEncryptedPaymentDataSignature
  ) {
    // TODO: when more confident, remove this try/catch logic
    try {
      const paymentDataRaw = await decrypt(selfEncryptedPaymentData);

      const validSignature = await hasValidSignature({
        signature: selfEncryptedPaymentDataSignature,
        message: paymentDataRaw,
        publicKeys: [{ publicKey: myPgpPubKey }],
      });

      if (validSignature) {
        paymentData = JSON.parse(paymentDataRaw) as PaymentData;
      }
    } catch (err) {
      console.log("error decrypting selfEncrypted payment details");
    }
  }

  if (!paymentData) throw Error("did not find matching payment data");

  const symmetricKey = await decryptSymmetricKey(
    tradeRequest.symmetricKeyEncrypted,
    tradeRequest.symmetricKeySignature,
    // only the requesting user (the seller) creates and signs this key: accepting
    // our own keys too would let a key we signed in another trade be replayed
    getUserProvenPgpPublicKeys({
      id: tradeRequest.userId,
      pgpPublicKeys: pgpPubKeysOfRequestingUser,
    }),
  );

  if (!symmetricKey) throw Error("error decrypting symmetric key");

  const encryptedPaymentData = await encryptPaymentData(
    cleanPaymentData(paymentData),
    symmetricKey,
  );

  const { result, error } =
    await peachAPI.private.peach069.acceptBuyOfferTradeRequestReceivedByIds({
      buyOfferId: buyOffer.id,
      userId: tradeRequest.userId,
      paymentDataEncrypted: encryptedPaymentData.encrypted,
      paymentDataSignature: encryptedPaymentData.signature,
      encryptedTradeDetailsBuyerSignature,
    });

  if (error) {
    handleError(error);
  }

  if (result) {
    navigation.reset({
      index: 1,
      routes: [
        {
          name: "homeScreen",
          params: {
            screen: "home",
            params: { tab: "home" },
          },
        },
        {
          name: "contract",
          params: { contractId: result.id },
        },
      ],
    });
  }
};

export const BrowseTradeRequestsToMyBuyOffer = () => {
  const { offerId } = useRoute<"browseTradeRequestsToMyBuyOffer">().params;
  const navigation = useStackNavigation();
  const {
    buyOffer: buyOfferApiResp,
    isLoading,
    refetch,
  } = useBuyOfferDetail(offerId);

  const buyOffer = buyOfferApiResp;
  useSubmitMissingBuyOfferInstantTradeSignature(buyOffer);

  const displayCurrency = useSettingsStore((state) => state.displayCurrency);
  const [displayedCurrency, setDisplayedCurrency] = useState<
    Currency | undefined
  >(undefined);

  useEffect(() => {
    if (displayedCurrency === undefined) {
      setDisplayedCurrency(
        buyOffer === undefined
          ? undefined
          : getDefaultOfferCurrency(buyOffer.meansOfPayment, displayCurrency),
      );
    }
  }, [buyOffer]);

  const {
    buyOfferTradeRequests,
    isLoading: isLoadingTradeRequests,
    refetch: refetchTradeRequests,
    error: buyOfferTRError,
  } = useBuyOfferTradeRequestsReceived(offerId);

  if (buyOfferTRError) {
    navigation.reset({
      index: 0,
      routes: [
        {
          name: "homeScreen",
          params: {
            screen: "home",
            params: { tab: "home" },
          },
        },
      ],
    });
  }

  const expiryString = getExpiryString(buyOffer?.expiryDate, "buy");

  if (
    isLoading ||
    isLoadingTradeRequests ||
    buyOfferTradeRequests === undefined ||
    buyOffer === undefined ||
    displayedCurrency === undefined
  )
    return <LoadingScreen />;
  return (
    <Screen
      style={!!buyOfferTradeRequests.length && tw`px-0`}
      header={
        <SearchHeader
          offerId={buyOffer.id}
          tradeRequests={buyOfferTradeRequests}
          displayedCurrency={displayedCurrency}
        />
      }
      showTradingLimit
    >
      <PeachScrollView
        contentContainerStyle={tw`justify-center grow`}
        bounces={false}
      >
        {buyOffer.publicKey === null ? (
          <UnpublishedBuyOffer offerId={offerId} onPublished={refetch} />
        ) : buyOfferTradeRequests.length ? (
          <TradeRequestsReceived
            offer={buyOffer}
            tradeRequests={buyOfferTradeRequests}
            acceptTradeRequestFunction={acceptTradeRequest}
            rejectTradeRequestFunction={rejectTradeRequest}
            refetchTradeRequests={refetchTradeRequests}
            goToChat={goToChat}
            type="buy"
          />
        ) : (
          <NoMatchesYet
            offer={buyOffer}
            setDisplayedCurrency={setDisplayedCurrency}
            displayedCurrency={displayedCurrency}
          />
        )}
      </PeachScrollView>
      <PeachText
        style={tw`text-center text-xs text-gray-400 leading-tight mb-1`}
      >
        {expiryString}
      </PeachText>
    </Screen>
  );
};

function UnpublishedBuyOffer({
  offerId,
  onPublished,
}: {
  offerId: string;
  onPublished: () => void;
}) {
  const showErrorBanner = useShowErrorBanner();
  const { mutate: finishPublishing, isPending } = useMutation({
    mutationFn: () => submitBuyOfferPublicKey(String(offerId)),
    onError: (err: Error) => showErrorBanner(err),
    onSuccess: onPublished,
  });

  return (
    <View style={tw`gap-8`}>
      <PeachText style={tw`text-center subtitle-1`}>
        {i18n("offer.unpublished.text")}
      </PeachText>
      <Button
        style={tw`self-center`}
        loading={isPending}
        onPress={() => finishPublishing()}
      >
        {i18n("offer.requiredAction.finishPublishing")}
      </Button>
    </View>
  );
}

function NoMatchesYet({
  offer,
  setDisplayedCurrency,
  displayedCurrency,
}: {
  offer: BuyOffer69;
  setDisplayedCurrency: Function;
  displayedCurrency: Currency;
}) {
  return (
    <View style={tw`gap-8`}>
      <PeachText style={tw`text-center subtitle-1`}>
        {i18n("search.weWillNotifyYouTradeRequest")}
      </PeachText>

      <SellOrBuyOfferSummary
        offer={offer}
        walletLabel={<WalletLabel address={offer.releaseAddress} />}
        type="buy"
        setDisplayedCurrency={setDisplayedCurrency}
        displayedCurrency={displayedCurrency}
      />
    </View>
  );
}

function WalletLabel({ address }: { address: string }) {
  const walletLabel = useWalletLabel({ address });
  return (
    <PeachText style={tw`text-center subtitle-1`}>{walletLabel}</PeachText>
  );
}

function SearchHeader({
  offerId,
  tradeRequests,
  displayedCurrency,
}: {
  offerId: string;
  tradeRequests: BuyOffer69TradeRequest[];
  displayedCurrency: Currency;
}) {
  const navigation = useStackNavigation();
  const setPopup = useSetPopup();

  const showAcceptTradeRequestPopup = useCallback(
    () => setPopup(<HelpPopup id="acceptTradeRequest" />),
    [setPopup],
  );

  const closePopup = useClosePopup();
  const setToast = useSetToast();

  const cancelOffer = useCallback(
    () =>
      setPopup(
        <CancelBuyOffer68Popup
          cancelFunction={async () => {
            const { error } =
              await peachAPI.private.peach069.deleteBuyOfferById({
                buyOfferId: String(offerId),
              });
            if (!error) {
              setToast({
                msgKey: "offer.deleted",
                bodyArgs: [offerIdToHex(String(offerId))],
                color: "yellow",
                duration: MSINASECOND * 5,
              });
            }
            closePopup();
          }}
        />,
      ),
    [offerId, setPopup, setToast],
  );

  const goToEditPremium = useCallback(() => {
    navigation.navigate("editPremiumOfBuyOffer", {
      offerId,
      preferedDisplayCurrency: displayedCurrency,
    });
  }, [navigation, offerId, displayedCurrency]);

  const memoizedHeaderIcons = useMemo(() => {
    if (!offerId) return undefined;
    const icons = [{ ...headerIcons.cancel, onPress: cancelOffer }];

    if (tradeRequests.length > 0) {
      return [
        ...icons,
        {
          ...headerIcons.help,
          onPress: showAcceptTradeRequestPopup,
        },
      ];
    }
    return [{ ...headerIcons.percentBuy, onPress: goToEditPremium }, ...icons];
  }, [
    offerId,
    cancelOffer,
    showAcceptTradeRequestPopup,
    tradeRequests,
    displayedCurrency,
  ]);

  return (
    <Header title={offerIdToHex(String(offerId))} icons={memoizedHeaderIcons} />
  );
}
