import { NETWORK } from "@env";
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha2";
import { BIP32Interface } from "bip32";
import CryptoJS from "react-native-crypto-js";
import { getRandom } from "../crypto/getRandom";

/**
 * The seller's MuSig2 secret nonce leaves the phone only sealed, with keys
 * derived from the seed (so they survive a reinstall) that nobody else has,
 * and a different key for every contract. Peach stores the sealed nonce and
 * hands it back at "payment received"; the phone refuses anything whose MAC
 * doesn't check, so Peach can neither read a nonce nor slip in one it knows.
 *
 *   k      = HMAC-SHA256(privkey(m/84'/c'/0'/55'/7'),
 *                        "peach/escrowV4/nonce/v2:<contractId>")
 *   encKey = HMAC-SHA256(k, "enc"), macKey = HMAC-SHA256(k, "mac")
 *   ct     = AES-256-CBC(encKey, iv, secretNonce)   (PKCS#7, random iv)
 *   mac    = HMAC-SHA256(macKey, "v2:<iv>:<ct>:<contractId>:<publicNonce>")
 *   sealed = "v2:<iv>:<ct>:<mac>"                  (all hex)
 *
 * The contract id and the public nonce are in the MAC: a sealed nonce can't be
 * moved to another contract or paired with another public nonce. The contract
 * id is in the key too, so even if the MAC check were ever skipped, a nonce
 * sealed for another contract would not decrypt to that nonce.
 */
const VERSION = "v2";
const IV_BYTES = 16;
const DOMAIN = "peach/escrowV4/nonce/v2:";
const SEALED_REGEX = /^v2:([0-9a-f]{32}):((?:[0-9a-f]{32})+):([0-9a-f]{64})$/u;

const { enc } = CryptoJS;

export const getNonceSealPath = () =>
  `m/84'/${NETWORK === "bitcoin" ? "0" : "1"}'/0'/55'/7'`;

const utf8 = (text: string) => Buffer.from(text, "utf8");
const toHex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

/** @description the two keys that seal the nonces of one contract */
export const getNonceSealKeys = (
  wallet: BIP32Interface,
  contractId: string,
) => {
  const { privateKey } = wallet.derivePath(getNonceSealPath());
  if (!privateKey) throw Error("MISSING_DATA");
  const k = hmac(sha256, privateKey, utf8(`${DOMAIN}${contractId}`));
  return {
    encKey: hmac(sha256, k, utf8("enc")),
    macKey: hmac(sha256, k, utf8("mac")),
  };
};

const macOf = (
  macKey: Uint8Array,
  { iv, ct, contractId, publicNonce }: Record<string, string>,
): string =>
  toHex(
    hmac(
      sha256,
      macKey,
      utf8(`${VERSION}:${iv}:${ct}:${contractId}:${publicNonce}`),
    ),
  );

/** compares two hex strings without stopping at the first difference */
const equalsConstantTime = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    // eslint-disable-next-line no-bitwise
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
};

export const sealSellerNonce = async ({
  wallet,
  contractId,
  publicNonce,
  secretNonce,
}: {
  /** the root wallet */
  wallet: BIP32Interface;
  contractId: string;
  /** hex */
  publicNonce: string;
  secretNonce: Uint8Array;
}) => {
  const { encKey, macKey } = getNonceSealKeys(wallet, contractId);
  const iv = (await getRandom(IV_BYTES)).toString("hex");
  const ct = CryptoJS.AES.encrypt(
    enc.Hex.parse(Buffer.from(secretNonce).toString("hex")),
    enc.Hex.parse(toHex(encKey)),
    {
      iv: enc.Hex.parse(iv),
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    },
  ).ciphertext.toString(enc.Hex);
  const mac = macOf(macKey, { iv, ct, contractId, publicNonce });
  return `${VERSION}:${iv}:${ct}:${mac}`;
};

/** @throws INVALID_SEALED_NONCE unless it was sealed by this seed, for this
 * contract and this public nonce */
export const unsealSellerNonce = ({
  wallet,
  contractId,
  publicNonce,
  sealed,
}: {
  wallet: BIP32Interface;
  contractId: string;
  publicNonce: string;
  sealed: string;
}) => {
  const match = SEALED_REGEX.exec(sealed);
  if (!match) throw Error("INVALID_SEALED_NONCE");
  const [, iv, ct, mac] = match;
  const { encKey, macKey } = getNonceSealKeys(wallet, contractId);
  // check the MAC before touching the ciphertext
  if (
    !equalsConstantTime(macOf(macKey, { iv, ct, contractId, publicNonce }), mac)
  ) {
    throw Error("INVALID_SEALED_NONCE");
  }
  const plain = CryptoJS.AES.decrypt(
    CryptoJS.lib.CipherParams.create({ ciphertext: enc.Hex.parse(ct) }),
    enc.Hex.parse(toHex(encKey)),
    {
      iv: enc.Hex.parse(iv),
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    },
  ).toString(enc.Hex);
  if (!plain) throw Error("INVALID_SEALED_NONCE");
  return Buffer.from(plain, "hex");
};
