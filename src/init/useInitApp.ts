import ecc from "@bitcoinerlab/secp256k1";
import { API_URL } from "@env";
import CookieManager from "@react-native-cookies/cookies";
import { initEccLib } from "bitcoinjs-lib";
import { useCallback } from "react";
import { initUniqueId } from "../constants";
import { useSettingsStore } from "../store/settingsStore/useSettingsStore";
import { defaultAccount, useAccountStore } from "../utils/account/account";
import { accountStorage } from "../utils/account/accountStorage";
import { chatStorage } from "../utils/account/chatStorage";
import { updateAccount } from "../utils/account/updateAccount";
import { info } from "../utils/log/info";
import { getIndexedMap } from "../utils/storage/getIndexedMap";
import { queryClient } from "../queryClient";
import { waitForHydration } from "../store/waitForHydration";
import { paymentMethodsQuery } from "../views/addPaymentMethod/usePaymentMethodInfo";
import { checkSupportedPaymentMethods } from "./dataMigration/checkSupportedPaymentMethods";
import { getPeachInfo } from "./getPeachInfo";
import { retryInitWhenNetworkReady } from "./retryInitWhenNetworkReady";
import { useUserUpdate } from "./useUserUpdate";

// Skip bitcoinjs' ECC self-test: it is deterministic for the locked
// @bitcoinerlab/secp256k1 version, so rerunning it on every launch only adds
// JS work to app startup.
initEccLib(ecc, { DANGER_DO_NOT_VERIFY_ECCLIB: true });

const SETTINGS_HYDRATION_TIMEOUT_MS = 3000;

// Capped, because the bootsplash stays up until boot ends and the store never
// reports hydration if hydrating it fails.
const settingsHydrated = () =>
  Promise.race([
    waitForHydration(useSettingsStore),
    new Promise((resolve) =>
      setTimeout(resolve, SETTINGS_HYDRATION_TIMEOUT_MS),
    ),
  ]);

export function useInitApp() {
  const setIsLoggedIn = useSettingsStore((state) => state.setIsLoggedIn);
  const userUpdate = useUserUpdate();

  const initApp = useCallback(async () => {
    await initUniqueId();
    // Read the stores now rather than from this hook's render: Screens runs
    // boot once, on its first render, before these stores have caught up.
    await settingsHydrated();
    const cfClearance =
      useSettingsStore.getState().cloudflareChallenge?.cfClearance;
    if (cfClearance) {
      await setCookies(cfClearance);
    }
    const storedPublicKey = useAccountStore.getState().account.publicKey;
    const publicKey = storedPublicKey || (await loadAccount());
    const run = async () => {
      const statusResponse = await getPeachInfo();
      if (!statusResponse?.error && publicKey) {
        setIsLoggedIn(true);
        userUpdate();
        // Not awaited, so the payment methods request doesn't hold the
        // bootsplash.
        queryClient
          .fetchQuery(paymentMethodsQuery)
          .then((methods) => methods && checkSupportedPaymentMethods(methods))
          .catch(() => undefined);
      }
      return statusResponse;
    };
    try {
      const statusResponse = await run();

      // Deliberately not awaited: with the mixnet enabled this attempt was
      // blackholed by the fail-closed kill switch, and the retry waits for the
      // gate to open — minutes, potentially never. Awaiting it here would hold
      // the bootsplash. See retryInitWhenNetworkReady.
      retryInitWhenNetworkReady(run).catch(() => undefined);

      return statusResponse;
    } catch (err) {
      return null;
    }
  }, [setIsLoggedIn, userUpdate]);

  return initApp;
}

async function setCookies(cfClearance: string) {
  await CookieManager.set(API_URL, {
    name: "cf_clearance",
    value: cfClearance,
    secure: true,
    httpOnly: true,
    domain: ".peachbitcoin.com",
  });
}

async function loadAccount() {
  info("Loading full account from secure storage");
  const identity = loadIdentity();

  if (!identity?.publicKey) return null;

  const [tradingLimit, chats] = await Promise.all([
    loadTradingLimit(),
    loadChats(),
  ]);

  const acc = {
    ...identity,
    tradingLimit,
    chats,
  };

  info("Account loaded", acc.publicKey);
  updateAccount(acc);

  return acc.publicKey;
}

async function loadChats() {
  return (await getIndexedMap(chatStorage)) as Account["chats"];
}

const emptyIdentity: Identity = {
  publicKey: "",
  mnemonic: "",
  pgp: {
    publicKey: "",
    privateKey: "",
  },
};

function loadIdentity() {
  const identity = accountStorage.getMap("identity");

  if (identity) return identity as Identity;
  return emptyIdentity;
}

function loadTradingLimit() {
  const tradingLimit = accountStorage.getMap("tradingLimit");

  if (tradingLimit) return tradingLimit as Account["tradingLimit"];
  return defaultAccount.tradingLimit;
}
