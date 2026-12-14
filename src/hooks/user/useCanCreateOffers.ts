import { NETWORK } from "@env";
import { CREATE_OFFER_TRADE_THRESHOLD } from "../../constants";
import { useSelfUser } from "../query/useSelfUser";

/**
 * whether the user can create a Buy Offer, which is also when the home screen
 * shows both the "create Buy Offer" and the "create Sell Offer" buttons: showing
 * only one of them looks off
 */
export const useCanCreateOffers = () => {
  const { user } = useSelfUser();
  return (
    NETWORK === "regtest" || // for testing, comment out to test the other criteria
    !!user?.kyc ||
    !!user?.whitelisted ||
    (user?.trades ?? 0) >= CREATE_OFFER_TRADE_THRESHOLD
  );
};
