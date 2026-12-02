import { useFocusEffect } from "@react-navigation/native";
import { useCallback } from "react";
import { useSetToast } from "../components/toast/Toast";
import i18n from "../utils/i18n";
import {
  declareMissingOldOfferId,
  runPendingOldOfferIdDeclarations,
} from "../utils/offer/declareOldOfferId";
import { offerIdToHex } from "../utils/offer/offerIdToHex";
import { useStackNavigation } from "./useStackNavigation";

/** red toast for a revived offer whose server data does not match */
const useShowOldOfferIdMismatch = () => {
  const setToast = useSetToast();
  const navigation = useStackNavigation();
  return useCallback(
    (newOfferId: string) =>
      setToast({
        msgKey: "OLD_OFFER_ID_MISMATCH",
        bodyArgs: [offerIdToHex(newOfferId)],
        color: "red",
        keepAlive: true,
        action: {
          onPress: () => navigation.navigate("contact", {}),
          label: i18n("contactUs"),
          iconId: "mail",
        },
      }),
    [setToast, navigation],
  );
};

/**
 * @description retries the oldOfferId signatures of republished offers that
 * did not reach the server, every time the screen gets focus. Without them
 * the escrow of those offers can't be released or refunded.
 */
export const useRetryPendingOldOfferIdDeclarations = () => {
  const showMismatch = useShowOldOfferIdMismatch();
  useFocusEffect(
    useCallback(() => {
      runPendingOldOfferIdDeclarations(showMismatch);
    }, [showMismatch]),
  );
};

/**
 * @description signs the oldOfferId of the given sell offer if the server
 * asks for it and does not have it yet, every time the screen gets focus
 */
export const useDeclareMissingOldOfferId = (sellOfferId: string) => {
  const showMismatch = useShowOldOfferIdMismatch();
  useFocusEffect(
    useCallback(() => {
      declareMissingOldOfferId(sellOfferId, showMismatch);
    }, [sellOfferId, showMismatch]),
  );
};
