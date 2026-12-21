import ecc from "@bitcoinerlab/secp256k1";
import BIP32Factory from "bip32";
import { networks } from "bitcoinjs-lib";
import { createTestWallet } from "../../../tests/unit/helpers/createTestWallet";
import CryptoJS from "react-native-crypto-js";
import {
  getNonceSealKeys,
  sealSellerNonce,
  unsealSellerNonce,
} from "./nonceSeal";

// the real AES, not the app-wide test mock
jest.mock("react-native-crypto-js", () =>
  jest.requireActual("react-native-crypto-js"),
);

const bip32 = BIP32Factory(ecc);

describe("nonceSeal", () => {
  const wallet = createTestWallet();
  const contractId = "12-34";
  const publicNonce = "02".repeat(66);
  const secretNonce = Uint8Array.from(Buffer.alloc(97, 0xab));

  const seal = () =>
    sealSellerNonce({ wallet, contractId, publicNonce, secretNonce });

  it("seals in the v2 format the server accepts and unseals it again", async () => {
    const sealed = await seal();
    expect(sealed).toMatch(
      /^v2:[0-9a-f]{32}:(?:[0-9a-f]{32}){1,16}:[0-9a-f]{64}$/u,
    );
    expect(
      unsealSellerNonce({ wallet, contractId, publicNonce, sealed }),
    ).toEqual(Buffer.from(secretNonce));
  });

  it("uses a fresh iv every time", async () => {
    expect(await seal()).not.toBe(await seal());
  });

  it("refuses a nonce sealed for another contract or public nonce", async () => {
    const sealed = await seal();
    expect(() =>
      unsealSellerNonce({ wallet, contractId: "12-35", publicNonce, sealed }),
    ).toThrow("INVALID_SEALED_NONCE");
    expect(() =>
      unsealSellerNonce({
        wallet,
        contractId,
        publicNonce: "03".repeat(66),
        sealed,
      }),
    ).toThrow("INVALID_SEALED_NONCE");
  });

  it("refuses a nonce sealed by another seed", async () => {
    const other = bip32.fromSeed(Buffer.alloc(32, 1), networks.regtest);
    const sealed = await sealSellerNonce({
      wallet: other,
      contractId,
      publicNonce,
      secretNonce,
    });
    expect(() =>
      unsealSellerNonce({ wallet, contractId, publicNonce, sealed }),
    ).toThrow("INVALID_SEALED_NONCE");
  });

  it("refuses a changed ciphertext, iv or mac, and anything malformed", async () => {
    const sealed = await seal();
    const [version, iv, ct, mac] = sealed.split(":");
    const flip = (h: string) => (h[0] === "0" ? "1" : "0") + h.slice(1);
    for (const tampered of [
      [version, iv, flip(ct), mac].join(":"),
      [version, flip(iv), ct, mac].join(":"),
      [version, iv, ct, flip(mac)].join(":"),
      ["v1", iv, ct, mac].join(":"),
      "-----BEGIN PGP MESSAGE-----",
    ]) {
      expect(() =>
        unsealSellerNonce({
          wallet,
          contractId,
          publicNonce,
          sealed: tampered,
        }),
      ).toThrow("INVALID_SEALED_NONCE");
    }
  });

  it("derives different keys for every contract", () => {
    const a = getNonceSealKeys(wallet, "12-34");
    const b = getNonceSealKeys(wallet, "12-35");
    expect(Buffer.from(a.encKey)).not.toEqual(Buffer.from(b.encKey));
    expect(Buffer.from(a.macKey)).not.toEqual(Buffer.from(b.macKey));
    expect(Buffer.from(a.encKey)).not.toEqual(Buffer.from(a.macKey));
    expect(getNonceSealKeys(wallet, "12-34")).toEqual(a);
  });

  it("can't decrypt a nonce sealed for another contract, even without the MAC check", async () => {
    const [, iv, ct] = (await seal()).split(":");
    const { enc } = CryptoJS;
    const { encKey } = getNonceSealKeys(wallet, "12-35");
    const plain = CryptoJS.AES.decrypt(
      CryptoJS.lib.CipherParams.create({ ciphertext: enc.Hex.parse(ct) }),
      enc.Hex.parse(Buffer.from(encKey).toString("hex")),
      {
        iv: enc.Hex.parse(iv),
        mode: CryptoJS.mode.CBC,
        padding: CryptoJS.pad.Pkcs7,
      },
    ).toString(enc.Hex);
    expect(plain).not.toBe(Buffer.from(secretNonce).toString("hex"));
  });
});
