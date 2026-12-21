import { useAccountStore } from "../account/account";
import { getBuyOfferInstantTradeDeclarationMessage } from "../account/getInstantTradeDeclarationMessage";
import { signWithPeachUserKey } from "../account/signWithPeachUserKey";
import { error } from "../log/error";
import { peachAPI } from "../peachAPI";

const MAX_RETRIES = 4;
const RETRY_INTERVAL = 1000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * declares, signed with the Peach ID key, whether a Buy Offer is an instant
 * trade offer: it is when it was created with instant trade criteria, which
 * cannot change afterwards. Tries once plus up to MAX_RETRIES retries.
 * Never throws: resolves to whether the signature got stored.
 */
export async function submitBuyOfferInstantTradeSignature({
  buyOfferId,
  isInstantTrade,
}: {
  buyOfferId: string;
  isInstantTrade: boolean;
}): Promise<boolean> {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    // sequential on purpose: each retry waits for the previous attempt
    // eslint-disable-next-line no-await-in-loop
    if (attempt > 0) await sleep(RETRY_INTERVAL);
    const message = getBuyOfferInstantTradeDeclarationMessage(
      useAccountStore.getState().account.publicKey,
      buyOfferId,
      isInstantTrade,
    );
    try {
      const { result, error: apiError } =
        // eslint-disable-next-line no-await-in-loop
        await peachAPI.private.peach069.submitBuyOfferInstantTradeSignature({
          buyOfferId,
          instantTradeSignature: signWithPeachUserKey(message),
        });
      if (result?.success) return true;
      error(
        `buy offer instantTradeSignature rejected (attempt ${attempt + 1})`,
        `offer ${buyOfferId}`,
        `server: ${JSON.stringify(apiError)}`,
      );
    } catch (e) {
      error(
        `buy offer instantTradeSignature failed (attempt ${attempt + 1})`,
        `offer ${buyOfferId}`,
        e,
      );
    }
  }
  return false;
}
