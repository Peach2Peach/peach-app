import { DEV, NETWORK } from "@env";
import { useFocusEffect } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { ActivityIndicator, TouchableOpacity, View } from "react-native";
import Share from "react-native-share";
import { LogoIcons } from "../../assets/logo";
import { CurrencyDrawer } from "../../components/CurrencyDrawer";
import { DiamondGradientBackground } from "../../components/DiamondGradientBackground";
import { Icon } from "../../components/Icon";
import { RadialGradientBorder } from "../../components/RadialGradientBorder";
import { Screen } from "../../components/Screen";
import { Snowfall } from "../../components/Snowfall";
import { TouchableIcon } from "../../components/TouchableIcon";
import { Button } from "../../components/buttons/Button";
import { useSetPopup } from "../../components/popup/GlobalPopup";
import { PeachText } from "../../components/text/PeachText";
import { RollingNumber } from "../../components/text/RollingNumber";
import { HorizontalLine } from "../../components/ui/HorizontalLine";
import { MSINAMINUTE } from "../../constants";
import { marketKeys } from "../../hooks/query/useMarketPrices";
import { useCanCreateOffers } from "../../hooks/user/useCanCreateOffers";
import { useBitcoinPrices } from "../../hooks/useBitcoinPrices";
import { useIsMediumScreen } from "../../hooks/useIsMediumScreen";
import { useRetryPendingOldOfferIdDeclarations } from "../../hooks/useOldOfferIdDeclarations";
import { useRegisterPGP } from "../../hooks/useRegisterPGP";
import { useStackNavigation } from "../../hooks/useStackNavigation";
import { AppPopup } from "../../popups/AppPopup";
import { InfoPopup } from "../../popups/InfoPopup";
import { useThemeStore } from "../../store/theme";
import { useNymProxyState } from "../../utils/wallet/nymProxyStore";
import tw from "../../styles/tailwind";
import i18n, { useI18n } from "../../utils/i18n";
import { info } from "../../utils/log/info";
import { peachAPI } from "../../utils/peachAPI";
import { groupChars } from "../../utils/string/groupChars";
import { priceFormat } from "../../utils/string/priceFormat";
import { thousands } from "../../utils/string/thousands";
import { openURL } from "../../utils/web/openURL";
import { systemKeys } from "../addPaymentMethod/usePaymentMethodInfo";

export function Home() {
  useI18n();
  const navigation = useStackNavigation();
  const goToProfile = () => navigation.navigate("myProfile");
  const isMediumScreen = useIsMediumScreen();
  const { isDarkMode } = useThemeStore();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  useRegisterPGP();
  // republished offers whose oldOfferId signature did not reach the server:
  // without it their escrow can't be released or refunded
  useRetryPendingOldOfferIdDeclarations();

  const setPopup = useSetPopup();
  useFocusEffect(
    useCallback(() => {
      if (DEV === "false" && NETWORK !== "bitcoin") {
        setPopup(<AppPopup id="isTestApp" />);
      }
    }, [setPopup]),
  );

  return (
    <>
      <Screen
        showTradingLimit
        style={
          isDarkMode
            ? tw`bg-backgroundMain-dark`
            : tw`bg-primary-background-dark-color`
        }
        actions={
          <View
            style={tw`flex-row gap-10px px-sm md:px-md border-t-[px] py-sm md:py-md border-primary-mild-1`}
          >
            <ExpressBuyButton />
            <ExpressSellButton />
          </View>
        }
      >
        <Snowfall />
        <View style={tw`items-center flex-1 gap-2 md:gap-4`}>
          <View style={tw`self-stretch gap-2`}>
            <View style={tw`flex-row items-center justify-between w-full px-2`}>
              {isMediumScreen ? (
                <LogoIcons.homeLogo />
              ) : (
                <LogoIcons.homeLogoSmall />
              )}
              <View style={tw`flex-row items-center`}>
                <NymVpnIndicator />
                <TouchableIcon
                  id="user"
                  onPress={goToProfile}
                  iconSize={20}
                  style={tw`items-center justify-center py-px px-10px md:py-2`}
                />
              </View>
            </View>
            {DEV === "false" && (
              <BTCPriceInfo onPress={() => setIsDrawerOpen(!isDrawerOpen)} />
            )}
          </View>
          <View style={tw`self-stretch gap-2 md:gap-4`}>
            <News />
            <MarketStats />
          </View>
        </View>
      </Screen>

      <CurrencyDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
      />
    </>
  );
}
/** Shown in the home header only while the Nym mixnet ("VPN") is enabled, so the
 *  user can see at a glance that their traffic is routed through it. Tapping it
 *  jumps to the mixnet settings. */
function NymVpnIndicator() {
  const enabled = useNymProxyState((state) => state.enabled);
  const navigation = useStackNavigation();
  if (!enabled) return null;
  return (
    <TouchableOpacity
      onPress={() => navigation.navigate("mixnet")}
      style={tw`items-center justify-center py-px px-10px md:py-2`}
    >
      <View style={tw`relative`}>
        {/* Nym's own mark, so the badge reads as "routed through Nym" rather
            than a generic security indicator. Ships as a bare glyph on a
            transparent ground, so it takes the header's tint like every other
            icon here. */}
        <Icon id="nymIcon" size={20} color={tw.color("primary-main")} />
        {/* Green shield badge = the VPN is currently active. */}
        <View style={tw`absolute -bottom-1 -right-1`}>
          <Icon id="shield" size={13} color={tw.color("success-main")} />
        </View>
      </View>
    </TouchableOpacity>
  );
}

const GROUP_SIZE = 3;
function BTCPriceInfo({ onPress }: { onPress: () => void }) {
  const { bitcoinPrice, moscowTime, displayCurrency } = useBitcoinPrices();
  const { isDarkMode } = useThemeStore();
  if (!bitcoinPrice) return null;

  return (
    <DiamondGradientBackground
      style={tw`self-stretch rounded-2xl`}
      centerColor={isDarkMode ? "#DD8B75" : "#FFBD71"}
      middleColor={isDarkMode ? "#C1705C" : "#FF9472"}
      edgeColor={isDarkMode ? "#8F4A35" : "#FFA59F"}
    >
      <View style={tw`flex-row items-center justify-between p-2 md:p-4`}>
        <View>
          <View style={tw`flex-row gap-5px`}>
            <LogoIcons.newBitcoinLogo />
            <PeachText
              style={tw`leading-normal subtitle-0`}
            >{`1 ${i18n("btc")}`}</PeachText>
          </View>
          <View style={tw`flex-row`}>
            <RollingNumber
              style={tw`h5 text-primary-background-light-color`}
              value={
                displayCurrency === "SAT"
                  ? groupChars(bitcoinPrice.toFixed(), GROUP_SIZE)
                  : priceFormat(bitcoinPrice, true)
              }
            />
            <PeachText style={tw`h5 text-primary-background-light-color`}>
              {`\u00A0${displayCurrency}`}
            </PeachText>
          </View>
        </View>
        <View style={tw`items-end`}>
          <TouchableOpacity
            style={tw`flex-row items-center justify-center gap-2`}
            onPress={onPress}
          >
            <PeachText style={tw`leading-normal subtitle-0`}>
              {`1 ${displayCurrency}`}
            </PeachText>
            <Icon
              size={16}
              color={tw.color(
                isDarkMode ? "backgroundLight-light" : "black-100",
              )}
              id="chevronDown"
            />
          </TouchableOpacity>

          <SatsPrice sats={moscowTime} />
        </View>
      </View>
    </DiamondGradientBackground>
  );
}

// Stands in for the number while splitting the translated "$0 sats" template.
const NUMBER_MARKER = "\u0000";
function SatsPrice({ sats }: { sats: number }) {
  const style = tw`h5 text-primary-background-dark-color`;
  // no-break spaces, so the space next to the number can't collapse
  const [before, after, ...rest] = i18n
    .break("currency.format.sats", NUMBER_MARKER)
    .split(NUMBER_MARKER);
  // a translation without the placeholder: show it as it is
  if (after === undefined || rest.length > 0) {
    return (
      <PeachText style={style}>
        {i18n("currency.format.sats", thousands(sats))}
      </PeachText>
    );
  }
  return (
    <View style={tw`flex-row`}>
      {!!before && <PeachText style={style}>{before}</PeachText>}
      <RollingNumber style={style} value={thousands(sats)} />
      {!!after && <PeachText style={style}>{after}</PeachText>}
    </View>
  );
}

const NUMBER_OF_MINUTES = 5;
function useNews() {
  return useQuery({
    queryKey: systemKeys.news(),
    queryFn: async () => {
      const { result, error } = await peachAPI.public.system.getNews();
      if (error || !result?.[0]) throw error || new Error("No message found");
      return result?.[0];
    },
    refetchInterval: MSINAMINUTE * NUMBER_OF_MINUTES,
  });
}

function News() {
  const { data: message } = useNews();
  const { isDarkMode } = useThemeStore();
  if (!message) return null;

  const onSharePress = () => {
    Share.open({
      message: message.shareText || message.text,
      url: message.url,
    }).catch((e) => {
      info("User did not share", e);
    });
  };

  const onTextPress = () => {
    openURL(message.url);
  };

  return (
    <RadialGradientBorder
      style={tw`self-stretch rounded-2xl`}
      centerColor={isDarkMode ? "#DD8B75" : "#FFB76F"}
      middleColor={isDarkMode ? "#C1705C" : "#FFAB90"}
      edgeColor={isDarkMode ? "#8F4A35" : "#FF837B"}
    >
      <View
        style={[
          tw`self-stretch justify-center p-2 gap-10px bg-primary-background-light-color rounded-2xl md:p-4`,
          isDarkMode && tw`bg-[#3F221C]`,
        ]}
      >
        <View style={tw`flex-row items-center self-stretch justify-between`}>
          <View style={tw`rounded-md bg-primary-main px-5px`}>
            <PeachText
              style={tw`uppercase text-primary-background-light-color subtitle-1`}
            >
              {i18n("home.news")}
            </PeachText>
          </View>
          <TouchableIcon
            onPress={onSharePress}
            id="externalLink"
            iconColor={tw.color("primary-main")}
            iconSize={20}
            style={tw`pr-12.5px`}
          />
        </View>
        <PeachText
          onPress={onTextPress}
          disabled={!message.url}
          style={tw`body-s`}
          numberOfLines={3}
        >
          {message.text}
        </PeachText>
      </View>
    </RadialGradientBorder>
  );
}

function useOfferStats() {
  return useQuery({
    queryKey: marketKeys.offerStats(),
    queryFn: async () => {
      const { result, error } = await peachAPI.public.market.getOffersStats();
      if (error) throw error;
      return result;
    },
    placeholderData: {
      buy: {
        open: 0,
        avgPremium: 0,
      },
      sell: {
        open: 0,
        avgPremium: 0,
      },
      totalAvgPremium: 0,
    },
    refetchInterval: MSINAMINUTE,
  });
}

function MarketStats() {
  const { data } = useOfferStats();
  const { isDarkMode } = useThemeStore();
  return (
    <RadialGradientBorder
      style={tw`self-stretch rounded-2xl`}
      centerColor={isDarkMode ? "#DD8B75" : "#FFB76F"}
      middleColor={isDarkMode ? "#C1705C" : "#FFAB90"}
      edgeColor={isDarkMode ? "#8F4A35" : "#FF837B"}
    >
      <View
        style={[
          tw`self-stretch justify-center gap-2 p-2 md:gap-4 bg-primary-background-light-color rounded-2xl md:p-4`,
          isDarkMode && tw`bg-[#3F221C]`,
        ]}
      >
        <View style={tw`flex-row items-center self-stretch justify-between`}>
          <View style={tw`rounded-md bg-primary-main px-5px`}>
            <PeachText
              style={tw`uppercase text-primary-background-light-color subtitle-1`}
            >
              {i18n("offer.openOffers")}
            </PeachText>
          </View>
        </View>
        <View style={tw`gap-1 md:gap-2`}>
          <View style={tw`flex-row items-center py-2 gap-14px`}>
            <OfferCounter
              numberOfOffers={data?.buy.open}
              averagePremium={data?.buy.avgPremium}
              type="buy"
            />
            <View style={tw`w-px h-full bg-black-10`} />
            <OfferCounter
              numberOfOffers={data?.sell.open}
              averagePremium={data?.sell.avgPremium}
              type="sell"
            />
          </View>
          <HorizontalLine />
          <View style={tw`flex-row pt-2 gap-10px`}>
            <BuyButton />
            <SellButton />
          </View>
        </View>
      </View>
    </RadialGradientBorder>
  );
}

const buttonStyle = tw`flex-1 px-1 py-1 md:py-2`;

function TradeRequestBadge({
  count,
  color,
}: {
  count: number;
  color?: string;
}) {
  if (count <= 0) return null;
  return (
    <View
      style={[
        tw`absolute z-10 items-center justify-center w-5 h-5 border-2 border-white rounded-full -top-2.5 -right-1`,
        { backgroundColor: color },
      ]}
    >
      <Icon
        id="clock"
        size={11}
        color={tw.color("primary-background-light-color")}
      />
    </View>
  );
}

function ExpressSellButton() {
  const navigation = useStackNavigation();
  const goToExpressSell = () =>
    navigation.navigate("expressSellBrowseBuyOffers");
  // const { buyOffers } = useExpressSellBuyOffers();
  // const tradeRequestCount =
  //   buyOffers?.filter((offer) => offer.hasPerformedTradeRequest).length ?? 0;
  return (
    <View style={tw`relative flex-row flex-1`}>
      <Button style={[buttonStyle]} onPress={goToExpressSell}>
        {i18n("sell") + " BTC"}
      </Button>
      {/* <TradeRequestBadge
        count={tradeRequestCount}
        color={tw.color("primary-main")}
      /> */}
    </View>
  );
}
function ExpressBuyButton() {
  const navigation = useStackNavigation();
  const goToExpressBuy = () =>
    navigation.navigate("expressBuyBrowseSellOffers");
  // const { sellOffers } = useExpressBuySellOffers();
  // const tradeRequestCount =
  //   sellOffers?.filter((offer) => offer.hasPerformedTradeRequest).length ?? 0;

  return (
    <View style={tw`relative flex-row flex-1`}>
      <Button
        style={[buttonStyle, tw`bg-success-main`]}
        onPress={goToExpressBuy}
      >
        {i18n("buy") + " BTC"}
      </Button>
      {/* <TradeRequestBadge
        count={tradeRequestCount}
        color={tw.color("success-main")}
      /> */}
    </View>
  );
}

function BuyButton() {
  const navigation = useStackNavigation();
  const { isDarkMode } = useThemeStore();
  const setPopup = useSetPopup();
  const canCreateBuyOffer = useCanCreateOffers();

  const onPress = () => {
    if (!canCreateBuyOffer) {
      setPopup(
        <InfoPopup
          title={i18n("offer.create.buy.expertOnly.title")}
          content={i18n("offer.create.buy.expertOnly.text")}
          dontShowHelpButton
        />,
      );
      return;
    }
    navigation.navigate("createBuyOffer");
  };

  return (
    <Button
      style={[
        buttonStyle,
        tw`border`,
        isDarkMode && tw`bg-backgroundMain-dark`,
        !canCreateBuyOffer && tw`opacity-50`,
      ]}
      textColor={tw.color("success-main")}
      onPress={onPress}
      ghost
    >
      {i18n("offer.create.buy")}
    </Button>
  );
}

function SellButton() {
  const navigation = useStackNavigation();
  const goToSellOfferPreferences = () =>
    navigation.navigate("sellOfferPreferences");
  const { isDarkMode } = useThemeStore();
  return (
    <Button
      style={[
        buttonStyle,
        tw`border`,
        isDarkMode && tw`bg-backgroundMain-dark`,
      ]}
      ghost
      textColor={tw.color("primary-main")}
      onPress={goToSellOfferPreferences}
    >
      {i18n("offer.create.sell")}
    </Button>
  );
}

function OfferCounter({
  numberOfOffers,
  averagePremium,
  type,
}: {
  numberOfOffers?: number;
  averagePremium?: number;
  type: "buy" | "sell";
}) {
  const navigation = useStackNavigation();
  const { isDarkMode } = useThemeStore();
  return (
    <TouchableOpacity
      style={tw`flex-1`}
      onPress={() => {
        if (type === "buy") {
          navigation.navigate("expressSellBrowseBuyOffers");
        } else if (type === "sell") {
          navigation.navigate("expressBuyBrowseSellOffers");
        }
      }}
    >
      <View style={tw`flex-row items-center gap-6px`}>
        <View
          style={[
            tw`items-center px-2 rounded-1 grow`,
            type === "buy"
              ? isDarkMode
                ? tw`bg-success-mild-2`
                : tw`bg-success-mild-1-color`
              : isDarkMode
                ? tw`bg-primary-mild-1`
                : tw`bg-primary-background-dark-color`,
          ]}
        >
          {numberOfOffers === undefined ? (
            <ActivityIndicator
              size="small"
              color={tw.color(type === "buy" ? "success-main" : "error-main")}
            />
          ) : (
            <PeachText
              style={[
                tw`text-xl font-medium leading-normal tracking-normal font-baloo`,
                isDarkMode && tw`text-black-90`,
              ]}
            >
              {numberOfOffers}
            </PeachText>
          )}
        </View>
        <PeachText
          style={tw`flex-wrap text-xs font-medium leading-6 font-baloo shrink`}
        >
          {i18n(type === "buy" ? "offer.buyOffers" : "offer.sellOffers")}
        </PeachText>
      </View>
      <PeachText
        style={[
          tw`font-semibold font-baloo text-3xs text-black-50`,
          isDarkMode && tw`text-black-25`,
        ]}
      >
        {i18n("offer.averagePremium")}{" "}
        {averagePremium !== undefined
          ? `${averagePremium >= 0 ? "+" : ""}${averagePremium}%`
          : "-"}
      </PeachText>
    </TouchableOpacity>
  );
}
