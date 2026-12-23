import { CREATE_OFFER_TRADE_THRESHOLD } from "../../constants";
import { useSelfUser } from "../query/useSelfUser";

/**
 * whether the user can create a Buy Offer. The home screen always shows the
 * "create Buy Offer" button, but dims it and explains the requirement in a
 * popup when this is false.
 */
export const useCanCreateOffers = () => {
  const { user } = useSelfUser();
  return (
    !!user?.kyc ||
    !!user?.whitelisted ||
    (user?.trades ?? 0) >= CREATE_OFFER_TRADE_THRESHOLD
  );
};
