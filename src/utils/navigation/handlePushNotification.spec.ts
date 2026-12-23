import { FirebaseMessagingTypes } from "@react-native-firebase/messaging";
import { sellOffer } from "../../../tests/unit/data/offerData";
import { responseUtils } from "../../../tests/unit/helpers/test-utils";
import { peachAPI } from "../peachAPI";
import { Navigation, handlePushNotification } from "./handlePushNotification";

type MessageWithData = FirebaseMessagingTypes.RemoteMessage & { data: object };

const getContractMock = jest.spyOn(peachAPI.private.contract, "getContract");
const getOfferDetailsMock = jest.spyOn(
  peachAPI.private.offer,
  "getOfferDetails",
);

const timestamp = 1231006505000;
describe("handlePushNotification", () => {
  // @ts-expect-error mock only needs these methods here
  const navigationRef: Navigation = { navigate: jest.fn(), reset: jest.fn() };

  it("navigates to contract when shouldGoToContract is true", async () => {
    const remoteMessage = {
      data: {
        type: "contract.paymentMade",
        contractId: "1",
        sentTime: timestamp,
      },
    } as MessageWithData;

    await handlePushNotification(navigationRef, remoteMessage);

    expect(navigationRef.navigate).toHaveBeenCalledWith("contract", {
      contractId: "1",
    });
  });

  it("navigates to contract when shouldGoToContract is true and no contract is locally defined", async () => {
    const remoteMessage = {
      data: {
        type: "contract.paymentMade",
        contractId: "1",
        sentTime: timestamp,
      },
    } as MessageWithData;

    getContractMock.mockResolvedValueOnce(responseUtils);
    await handlePushNotification(navigationRef, remoteMessage);

    expect(navigationRef.navigate).toHaveBeenCalledWith("contract", {
      contract: undefined,
      contractId: "1",
    });
  });

  it("navigates to contract and set payment made date to now if no sentTime is defined", async () => {
    const remoteMessage = {
      data: {
        type: "contract.paymentMade",
        contractId: "1",
      },
    } as MessageWithData;

    await handlePushNotification(navigationRef, remoteMessage);

    expect(navigationRef.navigate).toHaveBeenCalledWith("contract", {
      contractId: "1",
    });
  });

  it("resets to home → sell offer list → matching sell offer", async () => {
    const remoteMessage = {
      data: { type: "offer.newSellOfferMatchesPreferences", offerId: "38" },
    } as MessageWithData;

    await handlePushNotification(navigationRef, remoteMessage);

    expect(navigationRef.reset).toHaveBeenCalledWith({
      index: 2,
      routes: [
        { name: "homeScreen", params: { screen: "home" } },
        { name: "expressBuyBrowseSellOffers" },
        { name: "expressBuyTradeRequest", params: { offerId: "38" } },
      ],
    });
  });

  it("resets to home → buy offer list → matching buy offer", async () => {
    const remoteMessage = {
      data: { type: "offer.newBuyOfferMatchesPreferences", offerId: "38" },
    } as MessageWithData;

    await handlePushNotification(navigationRef, remoteMessage);

    expect(navigationRef.reset).toHaveBeenCalledWith({
      index: 2,
      routes: [
        { name: "homeScreen", params: { screen: "home" } },
        { name: "expressSellBrowseBuyOffers" },
        { name: "expressSellTradeRequest", params: { offerId: "38" } },
      ],
    });
  });

  it("navigates to contract chat when shouldGoToContractChat is true", async () => {
    const remoteMessage = {
      data: {
        type: "contract.chat",
        contractId: "1",
        isChat: "true",
      },
    } as MessageWithData;

    await handlePushNotification(navigationRef, remoteMessage);

    expect(navigationRef.navigate).toHaveBeenCalledWith("contractChat", {
      contractId: "1",
    });
  });

  it("navigates to yourTrades sell when shouldGoToYourTradesSell is true", async () => {
    const remoteMessage = {
      data: { offerId: sellOffer.id, type: "offer.sellOfferExpired" },
    } as MessageWithData;

    await handlePushNotification(navigationRef, remoteMessage);

    expect(navigationRef.navigate).toHaveBeenCalledWith("homeScreen", {
      screen: "yourTrades",
      params: { tab: "yourTrades.sell" },
    });
  });

  it("navigates to yourTrades buy when shouldGoToYourTradesBuy is true", async () => {
    const remoteMessage = {
      data: { offerId: sellOffer.id, type: "offer.buyOfferExpired" },
    } as MessageWithData;

    await handlePushNotification(navigationRef, remoteMessage);

    expect(navigationRef.navigate).toHaveBeenCalledWith("homeScreen", {
      screen: "yourTrades",
      params: { tab: "yourTrades.buy" },
    });
  });

  it("navigates to sell when shouldGoToSell is true", async () => {
    const remoteMessage = {
      data: { offerId: sellOffer.id, type: "offer.notFunded" },
    } as MessageWithData;
    await handlePushNotification(navigationRef, remoteMessage);

    expect(navigationRef.navigate).toHaveBeenCalledWith("homeScreen", {
      screen: "home",
    });
  });

  it("navigates to search when shouldGoToSearch is true and offer is defined", async () => {
    getOfferDetailsMock.mockResolvedValueOnce({
      result: { ...sellOffer, matches: ["2"] },
      ...responseUtils,
    });

    const remoteMessage = {
      data: {
        type: "offer.matchSeller",
        offerId: sellOffer.id,
      },
    } as MessageWithData;

    await handlePushNotification(navigationRef, remoteMessage);

    expect(navigationRef.navigate).toHaveBeenCalledWith("search", {
      offerId: sellOffer.id,
    });
  });

  it("navigates to offer when offerId is defined", async () => {
    const remoteMessage = {
      data: {
        type: "offer.canceled",
        offerId: sellOffer.id,
      },
    } as MessageWithData;

    await handlePushNotification(navigationRef, remoteMessage);

    expect(navigationRef.navigate).toHaveBeenCalledWith("offer", {
      offerId: sellOffer.id,
    });
  });

  it("should do nothing and return false in unknown other case", async () => {
    const remoteMessage = {
      data: { type: "unhandled.messageType" },
    } as MessageWithData;

    const result = await handlePushNotification(navigationRef, remoteMessage);
    expect(result).toEqual(false);
  });
});
