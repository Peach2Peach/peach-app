import ecc from "@bitcoinerlab/secp256k1";
import BIP32Factory from "bip32";

/**
 * The app's one bip32 instance, shared so the factory's setup runs once. Its
 * ECC self-test is skipped by patches/bip32+4.0.0.patch.
 */
export const bip32 = BIP32Factory(ecc);
