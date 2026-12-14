import { useEffect, useRef } from "react";
import { BuyOffer69 as ApiBuyOffer69 } from "../../peach-api/src/@types/offer";
import { submitBuyOfferInstantTradeSignature } from "../utils/offer/submitBuyOfferInstantTradeSignature";

/**
 * the Buy Offer's instant trade declaration is normally submitted right after
 * the offer is created. If that failed (the server returns `null` to the
 * owner), submit it here, at most once per offer while the screen is mounted.
 * `undefined` means the server does not support it, so nothing is sent.
 */
export function useSubmitMissingBuyOfferInstantTradeSignature(
  buyOffer?: Pick<
    ApiBuyOffer69,
    "id" | "instantTradeCriteria" | "instantTradeSignature" | "status"
  >,
) {
  const attempted = useRef(new Set<number>());
  const isMissing =
    !!buyOffer &&
    buyOffer.status === "active" &&
    buyOffer.instantTradeSignature === null;

  useEffect(() => {
    if (!buyOffer || !isMissing || attempted.current.has(buyOffer.id)) return;
    attempted.current.add(buyOffer.id);
    submitBuyOfferInstantTradeSignature({
      buyOfferId: String(buyOffer.id),
      isInstantTrade: !!buyOffer.instantTradeCriteria,
    });
    // only re-run when the offer or whether it misses the declaration changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buyOffer?.id, isMissing]);
}
