import { useAtom } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import { Modal, Platform, View } from "react-native";
import BootSplash from "react-native-bootsplash";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PeachyBackground } from "./components/PeachyBackground";
import { PinCodeDisplay } from "./components/pin/PinCodeDisplay";
import { PinCodeInput } from "./components/pin/PinCodeInput";
import { PeachText } from "./components/text/PeachText";
import { appPinProtectionLockAtom } from "./PinProtectionLockAtom";
import { useSettingsStore } from "./store/settingsStore/useSettingsStore";
import tw from "./styles/tailwind";
import i18n, { useI18n } from "./utils/i18n";

export function PinProtectionOverlayComponent() {
  useI18n();
  const appPinCode = useSettingsStore((state) => state.appPinCode);
  const [hydrated, setHydrated] = useState(() =>
    useSettingsStore.persist.hasHydrated(),
  );
  const [appIsPinCodeLocked, setAppIsPinCodeLocked] = useAtom(
    appPinProtectionLockAtom,
  );
  const [input, setInput] = useState("");
  // Source of truth for the digits typed so far. Taps that queue up while the
  // JS thread is busy are delivered in one batch, before React re-renders, so
  // reading `input` from the render closure would drop all but the last digit.
  const inputRef = useRef("");
  const [showErrorMessage, setShowErrorMessage] = useState(false);
  // Correct PIN entered: the overlay is hidden first and the lock atom is only
  // released after that has been painted (see the effect below).
  const [isUnlocking, setIsUnlocking] = useState(false);

  useEffect(() => {
    if (hydrated) return undefined;
    if (useSettingsStore.persist.hasHydrated()) {
      setHydrated(true);
      return undefined;
    }
    return useSettingsStore.persist.onFinishHydration(() => setHydrated(true));
  }, [hydrated]);

  const updateInput = useCallback((next: string) => {
    inputRef.current = next;
    setInput(next);
  }, []);

  const onDigitPress = useCallback(
    (digit: string) => {
      if (!appPinCode) return;
      const current = inputRef.current;
      if (current.length >= appPinCode.length) return;

      const next = current + digit;
      setShowErrorMessage(false);

      if (next.length < appPinCode.length) {
        updateInput(next);
      } else if (next === appPinCode) {
        updateInput(next);
        setIsUnlocking(true);
      } else {
        updateInput("");
        setShowErrorMessage(true);
      }
    },
    [appPinCode, updateInput],
  );

  const onDelete = useCallback(() => {
    updateInput(inputRef.current.slice(0, -1));
  }, [updateInput]);

  // Releasing the lock atom wakes everything gated on it (popups, overlays and
  // whatever work they start). If we released it straight from the tap, that
  // work could run before React commits the unlock, leaving the keypad on
  // screen with the last digit missing. So the overlay hides itself first, and
  // the atom is released only once that frame has been handed to the UI thread.
  useEffect(() => {
    if (!isUnlocking) return undefined;
    const frame = requestAnimationFrame(() => {
      updateInput("");
      setShowErrorMessage(false);
      setIsUnlocking(false);
      setAppIsPinCodeLocked(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [isUnlocking, setAppIsPinCodeLocked, updateInput]);

  // Start every lock with an empty keypad.
  useEffect(() => {
    if (appIsPinCodeLocked) return;
    updateInput("");
    setShowErrorMessage(false);
  }, [appIsPinCodeLocked, updateInput]);

  const insets = useSafeAreaInsets();

  const showKeypad = appIsPinCodeLocked && hydrated && !!appPinCode;

  // Android only: once the peach keypad is fully covering the screen, dismiss
  // the native bootsplash instantly (no fade). On Android the splash sits on
  // the activity window behind this transparent Modal (a separate window), so
  // letting Screens fade it out later makes the fade bleed through the Modal as
  // a "splash flash". Hiding it now, behind the already-painted cover, makes
  // the handoff seamless. hide() is idempotent, so Screens' later
  // hide({ fade }) becomes a no-op. iOS doesn't expose the splash that way, so
  // we leave it on Screens' normal faded hide there.
  useEffect(() => {
    if (showKeypad && Platform.OS === "android")
      BootSplash.hide().catch(() => {});
  }, [showKeypad]);

  // The cover must be up from the very first frame so the app content never
  // flashes through. The lock atom defaults to `true`, so we start covered and
  // only lift once we can prove the app should be open: settings hydrated AND
  // either no PIN is set or the user has unlocked. While the settings store is
  // still hydrating (appPinCode unknown) we keep the peachy cover up without
  // the keypad, which reads as a brief launch splash.
  if (!appIsPinCodeLocked || isUnlocking) return null;
  if (hydrated && !appPinCode) return null;

  return (
    <Modal transparent>
      <PeachyBackground />

      <View
        style={[
          tw`flex-1`,
          {
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
          },
        ]}
      >
        <View style={tw`flex-1 justify-center items-center`}>
          <View style={[tw`items-center`, { gap: 16 }]}>
            {showKeypad && (
              <>
                <PeachText
                  style={[
                    tw`text-lg text-center`,
                    { color: tw.color("text-primary-mild-1") },
                  ]}
                >
                  {showErrorMessage && i18n("wrongPinTryAgain")}
                </PeachText>

                <PinCodeDisplay
                  currentPin={input}
                  isOverlay
                  inputSize={appPinCode?.length}
                />

                <PinCodeInput
                  currentPin={input}
                  isOverlay
                  onDigitPress={onDigitPress}
                  onDelete={onDelete}
                />
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}
