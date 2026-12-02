import { useAccountStore } from "../account/account";
import { error } from "../log/error";
import { info } from "../log/info";
import { peachAPI } from "../peachAPI";
import { getOffer } from "./getOffer";
import { isSellOffer } from "./isSellOffer";
import { isValidOldOfferIdDeclaration } from "./isValidOldOfferIdDeclaration";
import {
  getOldOfferIdDeclaration,
  getPendingOldOfferIdDeclarations,
  saveOldOfferIdDeclaration,
} from "./oldOfferIdDeclarations";
import {
  OldOfferIdDeclarationResult,
  submitOldOfferIdSignature,
} from "./submitOldOfferIdSignature";

type OnMismatch = (newOfferId: string) => void;

/**
 * the revived offer keeps the escrow of the ORIGINAL offer: the one that was
 * republished or, if that one was itself republished, its own original, but
 * only if that one's oldOfferId was signed by us. Null if not known yet.
 */
async function getOriginalOfferId(republishedOfferId: string) {
  const republishedOffer = await getOffer(republishedOfferId);
  if (!republishedOffer || !isSellOffer(republishedOffer)) {
    error(
      "oldOfferIdSignature: republished offer not found",
      republishedOfferId,
    );
    return null;
  }
  const { oldOfferId, oldOfferIdSignature, validateOldOfferIdSignature } =
    republishedOffer;
  const isValid = await isValidOldOfferIdDeclaration({
    // the id we asked to republish, not one read back from the server
    id: republishedOfferId,
    oldOfferId,
    oldOfferIdSignature,
    validateOldOfferIdSignature,
  });
  if (!isValid) {
    // e.g. its own declaration is still pending: declared before this one,
    // since pending declarations are processed oldest first
    error(
      "oldOfferIdSignature: republished offer has no valid oldOfferId declaration",
      republishedOfferId,
    );
    return null;
  }
  return oldOfferId || republishedOfferId;
}

/**
 * signs the pair this phone knows for the offer. Without one (e.g. after a
 * reinstall), the server's pair is trusted once and saved before signing.
 */
async function declare(
  userId: string,
  newOfferId: string,
  maxRetries?: number,
): Promise<OldOfferIdDeclarationResult> {
  const known = getOldOfferIdDeclaration(userId, newOfferId);
  let oldOfferId = known?.oldOfferId;

  if (!oldOfferId && known?.republishedOfferId) {
    const originalOfferId = await getOriginalOfferId(known.republishedOfferId);
    if (!originalOfferId) return "notYet";
    oldOfferId = saveOldOfferIdDeclaration({
      userId,
      newOfferId,
      oldOfferId: originalOfferId,
    }).oldOfferId;
  }

  if (!oldOfferId) {
    const { result: offer, error: err } =
      await peachAPI.private.offer.getOfferDetails({ offerId: newOfferId });
    if (!offer) {
      error("oldOfferIdSignature: offer not loaded", newOfferId, err);
      return "notYet";
    }
    if (offer.type !== "ask" || String(offer.id) !== newOfferId) {
      error("oldOfferIdSignature: server returned another offer", newOfferId);
      return "mismatch";
    }
    if (!offer.oldOfferId) return "never";
    info(
      "[oldOfferIdSignature] no local record, trusting the server once",
      newOfferId,
      offer.oldOfferId,
    );
    oldOfferId = saveOldOfferIdDeclaration({
      userId,
      newOfferId,
      oldOfferId: offer.oldOfferId,
    }).oldOfferId;
  }

  // oldOfferId is always set here: saveOldOfferIdDeclaration keeps or sets it
  return submitOldOfferIdSignature(
    newOfferId,
    oldOfferId as string,
    maxRetries,
  );
}

const inFlight = new Map<string, Promise<OldOfferIdDeclarationResult>>();

/**
 * declares the oldOfferId of one offer and keeps its status up to date. Calls
 * for the same offer share one run, so it is never signed twice at once.
 * onMismatch is called the first time the server's data does not match.
 * Never throws.
 */
function processDeclaration(
  userId: string,
  newOfferId: string,
  { maxRetries, onMismatch }: { maxRetries?: number; onMismatch?: OnMismatch },
) {
  const key = `${userId}:${newOfferId}`;
  const running = inFlight.get(key);
  if (running) return running;

  const run = declare(userId, newOfferId, maxRetries)
    .catch((e): OldOfferIdDeclarationResult => {
      error("oldOfferIdSignature: declaration failed", newOfferId, e);
      return "notYet";
    })
    .then((result) => {
      const entry = getOldOfferIdDeclaration(userId, newOfferId);
      // nothing was saved when there is nothing to declare
      if (!entry) return result;
      const isDone = result === "declared" || result === "never";
      saveOldOfferIdDeclaration({
        userId,
        newOfferId,
        status: isDone ? "done" : "pending",
      });
      if (result === "mismatch" && !entry.mismatchShown && onMismatch) {
        saveOldOfferIdDeclaration({ userId, newOfferId, mismatchShown: true });
        onMismatch(newOfferId);
      }
      return result;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, run);
  return run;
}

const getUserId = () => useAccountStore.getState().account.publicKey;

/**
 * @description declares the oldOfferId of a freshly republished offer. It is
 * saved on this phone first, so if it does not reach the server now it is
 * retried later (see runPendingOldOfferIdDeclarations). Never throws.
 */
export function declareOldOfferId(
  newOfferId: string,
  republishedOfferId: string,
) {
  const userId = getUserId();
  if (!userId) {
    error("oldOfferIdSignature: no account, cannot declare", newOfferId);
    return Promise.resolve<OldOfferIdDeclarationResult>("notYet");
  }
  saveOldOfferIdDeclaration({ userId, newOfferId, republishedOfferId });
  return processDeclaration(userId, newOfferId, {});
}

/**
 * @description for a sell offer the seller opens: if the server asks for an
 * oldOfferId signature it does not have, signs it, but only the pair this
 * phone knows, or, for an offer it has no record of, the server's pair.
 * A valid signature already on the server is recorded, so its pair can't be
 * swapped later. Never throws.
 */
export async function declareMissingOldOfferId(
  sellOfferId: string,
  onMismatch?: OnMismatch,
) {
  const userId = getUserId();
  const { pgp } = useAccountStore.getState().account;
  if (!userId || !pgp?.privateKey) return;
  try {
    const { result: offer } = await peachAPI.private.offer.getOfferDetails({
      offerId: sellOfferId,
    });
    if (!offer || offer.type !== "ask" || String(offer.id) !== sellOfferId)
      return;
    if (offer.validateOldOfferIdSignature !== true || !offer.oldOfferId) return;

    if (offer.oldOfferIdSignature) {
      if (getOldOfferIdDeclaration(userId, sellOfferId)?.oldOfferId) return;
      if (await isValidOldOfferIdDeclaration(offer)) {
        saveOldOfferIdDeclaration({
          userId,
          newOfferId: sellOfferId,
          oldOfferId: offer.oldOfferId,
          status: "done",
        });
      }
      return;
    }
    await processDeclaration(userId, sellOfferId, { onMismatch });
  } catch (e) {
    error("oldOfferIdSignature: could not check offer", sellOfferId, e);
  }
}

// a declaration that is not stored yet is tried again at most this often
const RETRY_AFTER = 60_000; // one minute
const lastAttempt = new Map<string, number>();

let running: Promise<void> | null = null;

/**
 * @description retries every pending oldOfferId declaration of the current
 * account, oldest first. Errors are only logged, except a mismatch with the
 * server's data: onMismatch is called for it, once per offer. A call while a
 * run is going on is dropped: the next trigger catches up.
 */
export function runPendingOldOfferIdDeclarations(onMismatch?: OnMismatch) {
  if (!running) {
    running = retryAll(onMismatch).finally(() => {
      running = null;
    });
  }
  return running;
}

async function retryAll(onMismatch?: OnMismatch) {
  const userId = getUserId();
  const { pgp } = useAccountStore.getState().account;
  // signing needs the PGP key, which may not be loaded right after login
  if (!userId || !pgp?.privateKey) return;

  const now = Date.now();
  const due = getPendingOldOfferIdDeclarations(userId).filter(
    ({ newOfferId }) =>
      now - (lastAttempt.get(`${userId}:${newOfferId}`) ?? 0) >= RETRY_AFTER,
  );
  if (due.length === 0) return;
  info(
    "[oldOfferIdSignature] retrying",
    due.map(({ newOfferId }) => newOfferId).join(","),
  );

  // one at a time and in order: a revived offer can only be declared once the
  // offer it was revived from is
  for (const { newOfferId } of due) {
    lastAttempt.set(`${userId}:${newOfferId}`, Date.now());
    // a single attempt each: the next visit to the home screen tries again
    // eslint-disable-next-line no-await-in-loop -- deliberately sequential
    const result = await processDeclaration(userId, newOfferId, {
      maxRetries: 0,
      onMismatch,
    });
    info("[oldOfferIdSignature]", newOfferId, result);
  }
}
