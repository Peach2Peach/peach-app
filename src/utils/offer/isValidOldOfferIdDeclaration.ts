import { hasValidSignature } from "../../views/contract/helpers/hasValidSignature";
import { useAccountStore } from "../account/account";
import { getProvenPgpPublicKeys } from "../account/getProvenPgpPublicKeys";
import { error } from "../log/error";
import { peachAPI } from "../peachAPI";
import { getOldOfferIdDeclarationMessage } from "./submitOldOfferIdSignature";

/**
 * our own PGP keys registered on the server (e.g. from another device or an
 * older key), keeping only those our own Peach ID proved: the proofs are
 * checked against the Peach ID stored on this device, never the server's.
 */
const getOwnProvenPgpPublicKeys = async (ownUserId: string) => {
  try {
    const { result: selfUser, error: err } =
      await peachAPI.private.user.getSelfUser();
    if (!selfUser) {
      error("oldOfferId validation: could not load own user", err);
      return [];
    }
    return getProvenPgpPublicKeys({
      userId: ownUserId,
      pgpPublicKeys: selfUser.pgpPublicKeys ?? [],
    });
  } catch (e) {
    error("oldOfferId validation: could not load own user", e);
    return [];
  }
};

/**
 * @description a republished sell offer keeps the escrow, and with it the
 * escrow key index, of the original offer (oldOfferId). The server sets
 * oldOfferId, so it is only trusted when the seller signed
 * "<oldOfferId>-<id>" with one of their own PGP keys when republishing:
 * the key on this device, or any other key of theirs whose ownership proof
 * verifies against their Peach ID.
 * Without that check the server could point oldOfferId at another funded
 * offer of the seller and get its escrow signed away.
 * Only enforced when the server sets validateOldOfferIdSignature: otherwise
 * true. True for an offer that was never republished (no oldOfferId).
 * A missing signature is invalid. Never throws.
 */
export const isValidOldOfferIdDeclaration = async ({
  id,
  oldOfferId,
  oldOfferIdSignature,
  validateOldOfferIdSignature,
}: {
  id: string;
  oldOfferId?: string;
  oldOfferIdSignature?: string | null;
  validateOldOfferIdSignature?: boolean;
}) => {
  if (validateOldOfferIdSignature !== true) return true;
  if (!oldOfferId) return true;
  if (!oldOfferIdSignature) return false;

  const { publicKey: ownUserId, pgp } = useAccountStore.getState().account;
  const message = getOldOfferIdDeclarationMessage(oldOfferId, id);

  // the key on this device first: the usual case, no request needed
  if (
    pgp.publicKey &&
    (await hasValidSignature({
      signature: oldOfferIdSignature,
      message,
      publicKeys: [{ publicKey: pgp.publicKey }],
    }))
  )
    return true;

  if (!ownUserId) return false;
  const ownKeys = await getOwnProvenPgpPublicKeys(ownUserId);
  if (ownKeys.length === 0) return false;

  return hasValidSignature({
    signature: oldOfferIdSignature,
    message,
    publicKeys: ownKeys,
  });
};
