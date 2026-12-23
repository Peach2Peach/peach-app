import { createEscrowSecret } from "../escrowV4/escrowSecret";
import { peachAPI } from "../peachAPI";
import { getWallet } from "../wallet/getWallet";
import { getBuyOfferPublicKey } from "./getBuyOfferPublicKey";

const KEY_ALREADY_SUBMITTED = "Public key already submitted";

/**
 * @description makes a created Buy Offer public, with its key and the
 * escrow v4 dispute secret. Safe to retry: the key is derived from the offer
 * id, and a new secret on a retry is fine as long as only one is accepted.
 */
export const submitBuyOfferPublicKey = async (buyOfferId: string) => {
  const { error: err } =
    await peachAPI.private.peach069.submitBuyOfferPublicKey({
      buyOfferId,
      ...getBuyOfferPublicKey(getWallet(), buyOfferId),
      ...(await createEscrowSecret({ buyOfferId })),
    });
  if (!err) return;

  if (err.error === KEY_ALREADY_SUBMITTED) {
    const { result } = await peachAPI.private.peach069.getBuyOfferById({
      buyOfferId,
    });
    if (result?.publicKey) return;
  }
  throw new Error(err.error, { cause: err.details });
};
