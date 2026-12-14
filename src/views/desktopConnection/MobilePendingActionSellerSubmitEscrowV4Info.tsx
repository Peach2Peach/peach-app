import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { Header } from "../../components/Header";
import { ConfirmSlider } from "../../components/inputs/confirmSlider/ConfirmSlider";
import { Screen } from "../../components/Screen";
import { PeachText } from "../../components/text/PeachText";
import { useMobilePendingActionSellerSubmitEscrowV4Info } from "../../hooks/query/peach069/useMobilePendingActionSellerSubmitEscrowV4Info";
import { useRoute } from "../../hooks/useRoute";
import { useStackNavigation } from "../../hooks/useStackNavigation";
import tw from "../../styles/tailwind";
import { contractIdToHex } from "../../utils/contract/contractIdToHex";
import { createEscrowV4SellerData } from "../../utils/escrowV4/escrowV4SellerData";
import i18n from "../../utils/i18n";
import { peachAPI } from "../../utils/peachAPI";
import { LoadingScreen } from "../loading/LoadingScreen";
import { ActionImageWithLoader } from "./ActionImageWithLoader";

import peerToPeer from "../../assets/onboarding/peer-to-peer.png";

const ASPECT_RATIO = 0.7;

/**
 * escrow v4: the desktop app asked us, the seller, to set up the escrow of a
 * contract. Only the phone makes our escrow key and our MuSig2 nonce, so the
 * phone writes and signs our part of the escrow and sends it.
 */
export const MobilePendingActionSellerSubmitEscrowV4Info = () => {
  const { id } =
    useRoute<"mobilePendingActionSellerSubmitEscrowV4Info">().params;
  const { width } = useWindowDimensions();
  const navigation = useStackNavigation();
  const [isConfirming, setIsConfirming] = useState(false);

  const { mobilePendingAction, isLoading, refetch } =
    useMobilePendingActionSellerSubmitEscrowV4Info(id);

  useFocusEffect(
    useCallback(() => {
      refetch();
    }, [refetch]),
  );

  if (isLoading) return <LoadingScreen />;
  if (!mobilePendingAction) {
    navigation.goBack();
    return <></>;
  }

  const confirmFunction = async () => {
    setIsConfirming(true);
    try {
      const { result: contract, error: contractError } =
        await peachAPI.private.contract.getContract({
          contractId: mobilePendingAction.contractId,
        });
      if (!contract) throw new Error(contractError?.error || "MISSING_DATA");

      const data = await createEscrowV4SellerData(contract);
      const { error } =
        await peachAPI.private.peach069.postMobilePendingActionSellerSubmitEscrowV4Info(
          { id, ...data },
        );
      if (error) throw new Error(error.error);

      navigation.reset({
        index: 1,
        routes: [
          { name: "homeScreen", params: { screen: "home" } },
          { name: "mobilePendingActionSellerSubmitEscrowV4InfoSuccess" },
        ],
      });
    } catch (err) {
      refetch();
      setIsConfirming(false);
      throw err;
    }
  };

  return (
    <Screen
      header={
        <Header
          title={i18n(
            "connectToDesktop.mobilePendingActions.sellerSubmitEscrowV4Info",
          )}
        />
      }
    >
      <View style={tw`grow flex-1 justify-between px-4`}>
        <View style={tw`flex-1 items-center justify-center`}>
          <ActionImageWithLoader
            source={peerToPeer}
            width={width}
            height={width * ASPECT_RATIO}
            isLoading={isConfirming}
          />

          <PeachText
            style={tw`text-xl font-semibold text-center tracking-wide`}
          >
            {i18n(
              "connectToDesktop.mobilePendingActions.sellerSubmitEscrowV4Info.title",
            )}
          </PeachText>
          <PeachText
            style={tw`text-base text-center font-medium text-gray-500`}
          >
            {i18n(
              "connectToDesktop.mobilePendingActions.sellerSubmitEscrowV4Info.description",
            )}
          </PeachText>

          <View style={tw`mt-6 items-center gap-3`}>
            <PeachText style={tw`text-base font-medium text-gray-500`}>
              {i18n("connectToDesktop.mobilePendingActions.details")}
            </PeachText>
            <PeachText style={tw`text-sm text-center`}>
              {i18n(
                "connectToDesktop.mobilePendingActions.contractId",
                contractIdToHex(mobilePendingAction.contractId),
              )}
            </PeachText>
          </View>
        </View>

        <View style={tw`pb-4`}>
          <ConfirmSlider
            enabled={mobilePendingAction.status === "pending"}
            onConfirm={confirmFunction}
            isCallbackRunning={isConfirming}
            label1={i18n(
              "connectToDesktop.mobilePendingActions.sellerSubmitEscrowV4Info.action",
            )}
            label2={i18n(
              "connectToDesktop.mobilePendingActions.sellerSubmitEscrowV4Info.actionDone",
            )}
          />
        </View>
      </View>
    </Screen>
  );
};
