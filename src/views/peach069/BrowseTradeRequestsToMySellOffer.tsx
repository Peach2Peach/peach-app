import { getUserProvenPgpPublicKeys } from "../../utils/account/getProvenPgpPublicKeys";
import { useCallback, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { SellOffer69TradeRequest } from "../../../peach-api/src/@types/offer";
import { Header } from "../../components/Header";
import { TradeRequestsReceived } from "../../components/matches/TradeRequestsReceived";
import { getPaymentDataFromOffer } from "../../components/matches/utils/getPaymentDataFromOffer";
import { SellOrBuyOfferSummary } from "../../components/offer/SellOfferSummary";
import { useWalletLabel } from "../../components/offer/useWalletLabel";
import { PeachScrollView } from "../../components/PeachScrollView";
import { useSetPopup } from "../../components/popup/GlobalPopup";
import { Screen } from "../../components/Screen";
import { PeachText } from "../../components/text/PeachText";
import { useSellOfferDetail } from "../../hooks/query/peach069/useSellOffer";
import { useSellOfferTradeRequestsReceived } from "../../hooks/query/peach069/useSellOfferTradeRequests";
import { useRoute } from "../../hooks/useRoute";
import { useDeclareMissingOldOfferId } from "../../hooks/useOldOfferIdDeclarations";
import { useSubmitMissingInstantTradeSignature } from "../../hooks/useSubmitMissingInstantTradeSignature";
import { useStackNavigation } from "../../hooks/useStackNavigation";
import { CancelOfferPopup } from "../../popups/CancelOfferPopup";
import { HelpPopup } from "../../popups/HelpPopup";
import tw from "../../styles/tailwind";
import i18n from "../../utils/i18n";
import { headerIcons } from "../../utils/layout/headerIcons";
import { StackNavigation } from "../../utils/navigation/handlePushNotification";
import { offerIdToHex } from "../../utils/offer/offerIdToHex";
import { cleanPaymentData } from "../../utils/paymentMethod/cleanPaymentData";
import { encryptPaymentData } from "../../utils/paymentMethod/encryptPaymentData";
import { error as logError } from "../../utils/log/error";
import { peachAPI } from "../../utils/peachAPI";
import { decrypt } from "../../utils/pgp/decrypt";
import { getExpiryString } from "../../utils/string/msToLongerTimer";
import { getDefaultOfferCurrency } from "../../utils/paymentMethod/getDefaultOfferCurrency";
import { useSettingsStore } from "../../store/settingsStore/useSettingsStore";
import { decryptSymmetricKey } from "../contract/helpers/decryptSymmetricKey";
import { hasValidSignature } from "../contract/helpers/hasValidSignature";
import { LoadingScreen } from "../loading/LoadingScreen";
import {
  countersignEncryptedTradeDetails,
  isInvalidTradeDetailsError,
} from "./helpers/countersignEncryptedTradeDetails";

const rejectTradeRequest = async (
  sellOfferId: string,
  userId: string,
): Promise<void> => {
  await peachAPI.private.peach069.rejectSellOfferTradeRequestReceivedByIds({
    sellOfferId,
    userId,
  });
};

const goToChat = async (
  navigation: StackNavigation,
  sellOfferId: string,
  userId: string,
): Promise<void> => {
  navigation.navigate("tradeRequestChat", {
    offerId: sellOfferId,
    offerType: "sell",
    requestingUserId: userId,
  });
};

const acceptTradeRequest = async (
  sellOffer: Pick<SellOffer, "id" | "paymentData" | "amount">,
  tradeRequest: SellOffer69TradeRequest,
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

  // the seller countersigns the buyer's trade details, only after checking
  // they are authentic and describe this exact trade
  let encryptedTradeDetailsSellerSignature: string;
  try {
    encryptedTradeDetailsSellerSignature =
      await countersignEncryptedTradeDetails({
        encryptedTradeDetails: tradeRequest.encryptedTradeDetails,
        encryptedTradeDetailsBuyerSignature:
          tradeRequest.encryptedTradeDetailsBuyerSignature,
        buyerPgpPublicKeys: pgpPubKeysOfRequestingUser,
        expected: {
          seller: selfUser.id,
          buyer: tradeRequest.userId,
          offerId: sellOffer.id,
          amount: sellOffer.amount,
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
    sellOffer.paymentData[tradeRequest.paymentMethod as PaymentMethod]
      ?.selfEncrypted;

  const selfEncryptedPaymentDataSignature =
    sellOffer.paymentData[tradeRequest.paymentMethod as PaymentMethod]
      ?.selfEncryptedSignature;

  let paymentData: PaymentData | undefined = undefined;

  const { paymentData: paymentDataMatched } = await getPaymentDataFromOffer(
    sellOffer as unknown as SellOffer,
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
    // only the requesting user (the buyer) creates and signs this key: accepting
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
    await peachAPI.private.peach069.acceptSellOfferTradeRequestReceivedByIds({
      sellOfferId: sellOffer.id,
      userId: tradeRequest.userId,
      paymentDataEncrypted: encryptedPaymentData.encrypted,
      paymentDataSignature: encryptedPaymentData.signature,
      encryptedTradeDetailsSellerSignature,
    });

  if (error) handleError(error);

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

export const BrowseTradeRequestsToMySellOffer = () => {
  const { offerId } = useRoute<"browseTradeRequestsToMySellOffer">().params;
  const navigation = useStackNavigation();
  const { sellOffer, isLoading } = useSellOfferDetail(offerId);
  useSubmitMissingInstantTradeSignature([sellOffer]);
  // a revived offer whose oldOfferId signature never reached the server, e.g.
  // after a reinstall: without it its escrow can't be released or refunded
  useDeclareMissingOldOfferId(offerId);

  const displayCurrency = useSettingsStore((state) => state.displayCurrency);
  const [displayedCurrency, setDisplayedCurrency] = useState<
    Currency | undefined
  >(undefined);

  useEffect(() => {
    if (displayedCurrency === undefined) {
      setDisplayedCurrency(
        sellOffer === undefined
          ? undefined
          : getDefaultOfferCurrency(sellOffer.meansOfPayment, displayCurrency),
      );
    }
  }, [sellOffer]);

  const {
    sellOfferTradeRequests,
    isLoading: isLoadingTradeRequests,
    refetch: refetchTradeRequests,
    error: sellOfferTRError,
  } = useSellOfferTradeRequestsReceived(offerId);

  if (sellOfferTRError) {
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

  const expiryString = getExpiryString(sellOffer?.expiryDate, "sell");

  if (
    isLoading ||
    isLoadingTradeRequests ||
    sellOfferTradeRequests === undefined ||
    sellOffer === undefined ||
    displayedCurrency === undefined
  )
    return <LoadingScreen />;
  return (
    <Screen
      style={!!sellOfferTradeRequests.length && tw`px-0`}
      header={
        <SearchHeader
          offer={sellOffer}
          tradeRequests={sellOfferTradeRequests}
          displayedCurrency={displayedCurrency}
        />
      }
      showTradingLimit
    >
      <PeachScrollView
        contentContainerStyle={tw`justify-center grow`}
        bounces={false}
      >
        {sellOfferTradeRequests.length ? (
          <TradeRequestsReceived
            offer={sellOffer}
            tradeRequests={sellOfferTradeRequests}
            acceptTradeRequestFunction={acceptTradeRequest}
            rejectTradeRequestFunction={rejectTradeRequest}
            refetchTradeRequests={refetchTradeRequests}
            goToChat={goToChat}
            type="sell"
          />
        ) : (
          <NoMatchesYet
            offer={sellOffer}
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

function NoMatchesYet({
  offer,
  setDisplayedCurrency,
  displayedCurrency,
}: {
  offer: SellOffer;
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
        walletLabel={<WalletLabel address={offer.returnAddress} />}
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
  offer,
  tradeRequests,
  displayedCurrency,
}: {
  offer: SellOffer;
  tradeRequests: SellOffer69TradeRequest[];
  displayedCurrency: Currency;
}) {
  const offerId = offer.id;
  const navigation = useStackNavigation();
  const setPopup = useSetPopup();

  const showAcceptTradeRequestPopup = useCallback(
    () => setPopup(<HelpPopup id="acceptTradeRequest" />),
    [setPopup],
  );
  const cancelOffer = useCallback(
    () => setPopup(<CancelOfferPopup offerId={offerId} />),
    [offerId, setPopup],
  );

  const goToEditPremium = useCallback(() => {
    if (offer && "fixedPrice" in offer && offer.fixedPrice !== undefined) {
      navigation.navigate("editFixedPrice", { offerId });
      return;
    }
    navigation.navigate("editPremium", {
      offerId,
      preferedDisplayCurrency: displayedCurrency,
    });
  }, [navigation, offer, offerId, displayedCurrency]);

  const memoizedHeaderIcons = useMemo(() => {
    if (!offer) return undefined;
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
    const editIcon =
      "fixedPrice" in offer && offer.fixedPrice !== undefined
        ? headerIcons.fixedPrice
        : headerIcons.percent;
    return [{ ...editIcon, onPress: goToEditPremium }, ...icons];
  }, [
    offer,
    cancelOffer,
    goToEditPremium,
    showAcceptTradeRequestPopup,
    tradeRequests,
  ]);

  return <Header title={offerIdToHex(offerId)} icons={memoizedHeaderIcons} />;
}
