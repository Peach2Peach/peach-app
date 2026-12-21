import { createStorage } from "../storage/createStorage";

/**
 * Seller MuSig2 nonces this device already signed with. A secret nonce must
 * sign in exactly one session: the same message AND the same public nonce of
 * the buyer. The signature depends on both, so signing the same message again
 * with another buyer nonce is as bad as signing another message: a few of those
 * partial signatures give away our escrow key. The server enforces this too,
 * but it is the party we must not rely on here.
 */
const storage = createStorage("escrowV4UsedNonces");
const KEY = "usedPublicNonces";

type SigningSession = {
  sellerPublicNonce: string;
  buyerPublicNonce: string;
  /** hex, the sighash of the release */
  msg: string;
};

const getUsed = () => new Set(storage.getArray<string>(KEY) ?? []);

/** the session a nonce was used in, so an exact retry stays possible */
const entry = ({ sellerPublicNonce, buyerPublicNonce, msg }: SigningSession) =>
  `${sellerPublicNonce}:${msg}:${buyerPublicNonce}`;

export const canSignWithNonce = (session: SigningSession) => {
  const used = [...getUsed()].filter((item) =>
    item.startsWith(`${session.sellerPublicNonce}:`),
  );
  return used.length === 0 || used.includes(entry(session));
};

/**
 * @description records the session. Has to be called before signing, and the
 * signature must not be made when this throws: read back, as the storage
 * doesn't throw when a write fails.
 * @throws NONCE_NOT_SAVED
 */
export const markNonceUsed = (session: SigningSession) => {
  const used = getUsed();
  used.add(entry(session));
  storage.setArray(KEY, [...used]);
  if (!getUsed().has(entry(session))) throw Error("NONCE_NOT_SAVED");
};
