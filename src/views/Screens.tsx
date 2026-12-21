import { createStackNavigator } from "@react-navigation/stack";
import { useEffect, useRef, useState } from "react";
import BootSplash from "react-native-bootsplash";
import { useSetPopup } from "../components/popup/GlobalPopup";
import { useSetPriorityToast, useSetToast } from "../components/toast/Toast";
import { useStackNavigation } from "../hooks/useStackNavigation";
import { checkBlockedCountry } from "../init/checkBlockedCountry";
import { requestUserPermissions } from "../init/requestUserPermissions";
import { useInitApp } from "../init/useInitApp";
import { VerifyYouAreAHumanPopup } from "../popups/warning/VerifyYouAreAHumanPopup";
import { useSettingsStore } from "../store/settingsStore/useSettingsStore";
import { useThemeStore } from "../store/theme";
import tw from "../styles/tailwind";
import { useGlobalHandlers } from "../useGlobalHandlers";
import i18n from "../utils/i18n";
import { screenTransition } from "../utils/layout/screenTransition";
import { isIOS } from "../utils/system/isIOS";
import { isExpectedMixnetBlackhole } from "../utils/wallet/nym/nymGate";
import { useWSQueryInvalidation } from "./useWSQueryInvalidation";
import { onboardingViews, views } from "./views";

const RootStack = createStackNavigator<RootStackParamList>();

const SETTINGS_HYDRATION_TIMEOUT_MS = 3000;

// Capped, so a failed hydration (which never reports finishing) can't leave
// the app without screens.
function useSettingsHydrated() {
  const [hydrated, setHydrated] = useState(() =>
    useSettingsStore.persist.hasHydrated(),
  );
  useEffect(() => {
    if (hydrated) return undefined;
    const unsubscribe = useSettingsStore.persist.onFinishHydration(() =>
      setHydrated(true),
    );
    if (useSettingsStore.persist.hasHydrated()) setHydrated(true);
    const timer = setTimeout(
      () => setHydrated(true),
      SETTINGS_HYDRATION_TIMEOUT_MS,
    );
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [hydrated]);
  return hydrated;
}

export function Screens() {
  const isLoggedIn = useSettingsStore((state) => state.isLoggedIn);
  const settingsHydrated = useSettingsHydrated();
  const { isDarkMode } = useThemeStore();
  useWSQueryInvalidation();

  const backgroundStyle = isDarkMode
    ? "bg-backgroundMain-dark"
    : "bg-backgroundMain-light";

  useGlobalHandlers();

  const setToast = useSetToast();
  const setPriorityToast = useSetPriorityToast();
  const navigation = useStackNavigation();
  const setPopup = useSetPopup();
  const initApp = useInitApp();
  // Boot runs once per launch. The effect below re-runs when a dependency
  // changes (several do while booting), and a second boot would duplicate all
  // of its work, including loading the account and creating a PeachWallet.
  const bootStarted = useRef(false);
  useEffect(() => {
    const boot = async () => {
      const [blockedCountry, statusResponse] = await Promise.all([
        checkBlockedCountry(),
        initApp(),
      ]);
      if (blockedCountry) {
        // a blocked country explains any init failure, so prefer this message
        // and use a priority toast so background errors can't override it
        setPriorityToast({
          msgKey: "COUNTRY_BLOCKED",
          bodyArgs: [blockedCountry],
          color: "red",
          keepAlive: true,
        });
      } else if (!statusResponse || statusResponse.error) {
        if (statusResponse?.error === "HUMAN_VERIFICATION_REQUIRED") {
          setPopup(<VerifyYouAreAHumanPopup />);
        } else if (
          // Expected while the mixnet is blackholing traffic during connect
          // (fail-closed) — its own connecting/failed toast owns the UX; a red
          // network-error toast here would just overwrite it.
          !isExpectedMixnetBlackhole(statusResponse?.error ?? "NETWORK_ERROR")
        ) {
          setToast({
            msgKey: statusResponse?.error || "NETWORK_ERROR",
            color: "red",
            action: {
              onPress: () =>
                navigation.navigate("contact", {
                  errorMessage: statusResponse?.error,
                }),
              label: i18n("contactUs"),
              iconId: "mail",
            },
          });
        }
      }
      requestUserPermissions();
    };

    // The bootsplash covers the whole app, so hiding it must not depend on boot
    // succeeding: ANY failure in `boot` (a rejected init, a throwing handler)
    // would otherwise leave the user staring at the splash forever — and
    // release builds don't even surface the unhandled rejection.
    const initialize = async () => {
      try {
        await boot();
      } finally {
        await BootSplash.hide({ fade: true }).catch(() => undefined);
      }
    };
    if (bootStarted.current) return;
    bootStarted.current = true;
    initialize();
  }, [initApp, navigation, setPopup, setToast, setPriorityToast]);

  // Until settings load, isLoggedIn is its default (false), so rendering now
  // would mount the onboarding screens for a logged-in user and then replace
  // them. The bootsplash covers this wait.
  if (!settingsHydrated) return null;

  return (
    <RootStack.Navigator
      screenOptions={{
        gestureEnabled: isIOS(),
        headerShown: false,
        cardStyle: tw`flex-1 ${backgroundStyle}`,
      }}
    >
      <>
        {(isLoggedIn ? views : onboardingViews).map(
          ({ name, component, animation }) => (
            <RootStack.Screen
              {...{ name, component }}
              key={name}
              options={{
                animation: animation || "default",
                transitionSpec: {
                  open: screenTransition,
                  close: screenTransition,
                },
              }}
            />
          ),
        )}
      </>
    </RootStack.Navigator>
  );
}
