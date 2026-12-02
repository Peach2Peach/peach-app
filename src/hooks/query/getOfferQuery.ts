import { QueryFunctionContext } from "@tanstack/react-query";
import { error } from "../../utils/log/error";
import { saveOffer } from "../../utils/offer/saveOffer";
import { peachAPI } from "../../utils/peachAPI";
import { offerKeys } from "./useOfferDetail";

export async function getOfferQuery({
  queryKey,
}: QueryFunctionContext<ReturnType<typeof offerKeys.detail>>) {
  const offerId = queryKey[2];
  const { result: offer, error: err } =
    await peachAPI.private.offer.getOfferDetails({ offerId });
  if (err) {
    error("Could not fetch offer information for offer", offerId, err.error);
    throw new Error(err.error);
  }
  if (!offer) {
    throw new Error("NOT_FOUND");
  }
  // escrow keys are derived from the offer's own data: never accept another
  // offer than the one asked for
  if (String(offer.id) !== String(offerId)) {
    error("Server returned another offer", offerId, offer.id);
    throw new Error("NOT_FOUND");
  }
  saveOffer(offer);
  return offer;
}
