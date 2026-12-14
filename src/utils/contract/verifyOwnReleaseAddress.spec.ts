import ecc from "@bitcoinerlab/secp256k1";
import { crypto, payments } from "bitcoinjs-lib";
import { sign } from "bitcoinjs-message";
import { ECPairFactory } from "ecpair";
import { getMessageToSignForAddress } from "../account/getMessageToSignForAddress";
import { getNetwork } from "../wallet/getNetwork";
import { verifyOwnReleaseAddress } from "./verifyOwnReleaseAddress";

const ECPair = ECPairFactory(ecc);
const network = getNetwork();

const buyerKey = ECPair.makeRandom({ network });
const ownPeachId = buyerKey.publicKey.toString("hex");
const someoneElse = ECPair.makeRandom({ network });

const addressOf = (key: ReturnType<typeof ECPair.makeRandom>) =>
  payments.p2wpkh({ pubkey: key.publicKey, network }).address as string;
const addressKey = ECPair.makeRandom({ network });
const releaseAddress = addressOf(addressKey);

const addressSignature = (address: string, key = addressKey) =>
  sign(
    getMessageToSignForAddress(ownPeachId, address),
    key.privateKey as Buffer,
    key.compressed,
    { segwitType: "p2wpkh" },
  ).toString("base64");

const peachIdSignature = (address: string, key = buyerKey) =>
  key
    .sign(
      crypto.sha256(
        Buffer.from(getMessageToSignForAddress(ownPeachId, address), "utf8"),
      ),
    )
    .toString("hex");

const validProofs = {
  releaseAddressMessageSignature: addressSignature(releaseAddress),
  peachUserSignature: peachIdSignature(releaseAddress),
};

describe("verifyOwnReleaseAddress", () => {
  it("accepts an address with both of our proofs", () => {
    expect(() =>
      verifyOwnReleaseAddress({ ownPeachId, releaseAddress, ...validProofs }),
    ).not.toThrow();
  });

  it("compares bech32 addresses in lowercase, as they were signed", () => {
    expect(() =>
      verifyOwnReleaseAddress({
        ownPeachId,
        releaseAddress: releaseAddress.toUpperCase(),
        ...validProofs,
      }),
    ).not.toThrow();
  });

  it("refuses the server's own address, even with a valid address signature", () => {
    const serverKey = ECPair.makeRandom({ network });
    const serverAddress = addressOf(serverKey);
    expect(() =>
      verifyOwnReleaseAddress({
        ownPeachId,
        releaseAddress: serverAddress,
        releaseAddressMessageSignature: addressSignature(serverAddress, serverKey),
        peachUserSignature: peachIdSignature(serverAddress, someoneElse),
      }),
    ).toThrow("OWN_RELEASE_ADDRESS_UNVERIFIED");
  });

  it.each([
    ["no Peach ID signature", { peachUserSignature: undefined }],
    ["no address signature", { releaseAddressMessageSignature: undefined }],
    [
      "a Peach ID signature for another address",
      { peachUserSignature: peachIdSignature(addressOf(someoneElse)) },
    ],
    [
      "a Peach ID signature by another key",
      { peachUserSignature: peachIdSignature(releaseAddress, someoneElse) },
    ],
    [
      "an address signature by another key",
      {
        releaseAddressMessageSignature: addressSignature(
          releaseAddress,
          someoneElse,
        ),
      },
    ],
    ["a garbage Peach ID signature", { peachUserSignature: "zz" }],
    ["a garbage address signature", { releaseAddressMessageSignature: "zz" }],
  ])("refuses %s", (_, override) => {
    expect(() =>
      verifyOwnReleaseAddress({
        ownPeachId,
        releaseAddress,
        ...validProofs,
        ...override,
      }),
    ).toThrow("OWN_RELEASE_ADDRESS_UNVERIFIED");
  });
});
