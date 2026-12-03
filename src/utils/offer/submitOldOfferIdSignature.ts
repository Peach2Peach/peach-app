import OpenPGP from "react-native-fast-openpgp";
import { useAccountStore } from "../account/account";
import { error } from "../log/error";
import { peachAPI } from "../peachAPI";

const MAX_RETRIES = 5;
const RETRY_INTERVAL = 1000;

/**
 * declared: the server has the signature
 * notYet: not stored this time, a later retry may still work
 * mismatch: the server's data does not match what the app expects (another
 *   offer, another oldOfferId). Never signed, but kept for a later retry in
 *   case the server corrects it
 * never: the offer has no oldOfferId, so there is nothing to declare
 */
export type OldOfferIdDeclarationResult =
  | "declared"
  | "notYet"
  | "mismatch"
  | "never";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** must match the server: "<oldOfferId>-<sellOfferId>" */
export const getOldOfferIdDeclarationMessage = (
  oldOfferId: string,
  sellOfferId: string,
) => `${oldOfferId}-${sellOfferId}`;

/**
 * after a sell offer is revived (republished), the seller PGP-signs
 * "<oldOfferId>-<newOfferId>". oldOfferId is read from the new offer itself:
 * the server sets it to the ORIGINAL offer, not the one just republished.
 * It is only signed when it equals expectedOldOfferId, the original offer as
 * the app knows it: the signature is what later lets the escrow key of the
 * original offer be used, so a wrong oldOfferId from the server must never
 * get signed.
 * Tries once plus up to maxRetries retries, RETRY_INTERVAL apart. Each attempt
 * re-reads the offer, so a failed GET is retried too.
 * Never throws.
 */
export async function submitOldOfferIdSignature(
  sellOfferId: string,
  expectedOldOfferId: string,
  maxRetries = MAX_RETRIES,
): Promise<OldOfferIdDeclarationResult> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    // sequential on purpose: each retry waits for the previous attempt
    // eslint-disable-next-line no-await-in-loop
    if (attempt > 0) await sleep(RETRY_INTERVAL);
    const label = `oldOfferIdSignature (attempt ${attempt + 1}/${maxRetries + 1})`;
    try {
      // the same source the escrow key derivation reads oldOfferId and
      // oldOfferIdSignature from
      const { result: offer, error: getError } =
        // eslint-disable-next-line no-await-in-loop
        await peachAPI.private.offer.getOfferDetails({ offerId: sellOfferId });
      if (!offer)
        throw new Error(`offer not loaded: ${JSON.stringify(getError)}`);
      if (offer.type !== "ask" || String(offer.id) !== sellOfferId) {
        // not the sell offer asked for: retrying right away will not change that
        error(`${label} server returned another offer`, sellOfferId, offer.id);
        return "mismatch";
      }
      const sellOffer = offer;
      if (sellOffer.oldOfferIdSignature) return "declared";
      if (!sellOffer.oldOfferId) {
        // nothing to declare: retrying will not change that
        error(`${label} offer has no oldOfferId`, sellOfferId);
        return "never";
      }
      if (sellOffer.oldOfferId !== expectedOldOfferId) {
        // never sign it: retrying right away will not change that either
        error(
          `${label} unexpected oldOfferId`,
          `offer ${sellOfferId}`,
          `server: ${sellOffer.oldOfferId}`,
          `expected: ${expectedOldOfferId}`,
        );
        return "mismatch";
      }

      const message = getOldOfferIdDeclarationMessage(
        sellOffer.oldOfferId,
        sellOfferId,
      );
      const { privateKey } = useAccountStore.getState().account.pgp;
      // eslint-disable-next-line no-await-in-loop
      const oldOfferIdSignature = await OpenPGP.sign(message, privateKey, "");

      const { result, error: apiError } =
        // eslint-disable-next-line no-await-in-loop
        await peachAPI.private.peach069.submitSellOfferOldOfferIdSignature({
          sellOfferId,
          oldOfferIdSignature,
        });
      if (result?.success) return "declared";
      error(
        `${label} rejected`,
        `offer ${sellOfferId}`,
        `server: ${JSON.stringify(apiError)}`,
        `signed: "${message}"`,
      );
    } catch (e) {
      error(`${label} failed`, sellOfferId, e);
    }
  }
  return "notYet";
}
