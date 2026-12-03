import { error } from "../log/error";
import { createStorage } from "../storage/createStorage";

/**
 * The oldOfferId declarations this phone knows of: which revived (republished)
 * sell offer keeps the escrow of which original offer.
 *
 * Entries are NEVER deleted and their oldOfferId is never changed once known:
 * otherwise the server could drop a signature, point the offer at another
 * funded offer of the seller and have it signed again. Once this phone knows
 * the pair, it only ever signs that pair.
 *
 * An offer with no entry (e.g. after a reinstall) trusts the server once: the
 * pair the server shows is saved before it is signed.
 *
 * The same original offer can appear in many entries: a revived offer can be
 * republished again, and every revival keeps the original escrow.
 *
 * Stored per Peach ID: only the account that owns an offer may sign for it.
 */
export type OldOfferIdDeclaration = {
  userId: string;
  /** the revived offer */
  newOfferId: string;
  /** the original offer whose escrow it keeps, once known */
  oldOfferId?: string;
  /** set when republished on this phone: the offer the app asked to
   * republish, from which oldOfferId is derived */
  republishedOfferId?: string;
  /** pending: not on the server yet, retried from the home screen */
  status: "pending" | "done";
  /** the user was already told the server's data does not match */
  mismatchShown?: boolean;
};

const storage = createStorage("oldOfferIdDeclarations");
const LIST_KEY = "declarations";

const isSame = (
  a: Pick<OldOfferIdDeclaration, "userId" | "newOfferId">,
  b: Pick<OldOfferIdDeclaration, "userId" | "newOfferId">,
) => a.userId === b.userId && a.newOfferId === b.newOfferId;

const getAll = () => storage.getArray<OldOfferIdDeclaration>(LIST_KEY) ?? [];

export const getOldOfferIdDeclaration = (userId: string, newOfferId: string) =>
  getAll().find((entry) => isSame(entry, { userId, newOfferId }));

/** oldest first: a chain of republishes must be declared in order */
export const getPendingOldOfferIdDeclarations = (userId: string) =>
  getAll().filter(
    (entry) => entry.userId === userId && entry.status === "pending",
  );

/**
 * adds an entry, or updates the one for the same offer. A known oldOfferId is
 * never replaced: returns the entry as stored.
 */
export const saveOldOfferIdDeclaration = (
  update: Pick<OldOfferIdDeclaration, "userId" | "newOfferId"> &
    Partial<OldOfferIdDeclaration>,
): OldOfferIdDeclaration => {
  const all = getAll();
  const existing = all.find((entry) => isSame(entry, update));
  if (
    existing?.oldOfferId &&
    update.oldOfferId &&
    update.oldOfferId !== existing.oldOfferId
  ) {
    error(
      "oldOfferIdSignature: refusing to change a known oldOfferId",
      update.newOfferId,
      `known: ${existing.oldOfferId}`,
      `new: ${update.oldOfferId}`,
    );
  }
  const saved: OldOfferIdDeclaration = {
    status: "pending",
    ...existing,
    ...update,
    oldOfferId: existing?.oldOfferId ?? update.oldOfferId,
    republishedOfferId:
      existing?.republishedOfferId ?? update.republishedOfferId,
  };
  storage.setArray(
    LIST_KEY,
    existing
      ? // keeps the order: pending ones are processed oldest first
        all.map((entry) => (isSame(entry, update) ? saved : entry))
      : [...all, saved],
  );
  return saved;
};
