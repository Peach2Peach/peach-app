import { crypto } from "bitcoinjs-lib";
import { getRandom } from "../crypto/getRandom";
import { signAndEncrypt } from "../pgp/signAndEncrypt";
import { getPeachPGPPublicKey } from "../../store/configStore/configStore";
import {
  EscrowV4KeyOffer,
  saveEscrowV4RecoveryData,
} from "./escrowV4Recovery";

const ESCROW_SECRET_BYTES = 20;

/**
 * @description createEscrowSecret, plus hash160 of the secret (hex): what
 * locks the other trader's leaf, computed as the server does. For when we
 * build the escrow address ourselves before sending the secret.
 */
export const createEscrowSecretWithHash = async () => {
  const secretBytes = await getRandom(ESCROW_SECRET_BYTES);
  const secret = secretBytes.toString("hex");
  const { encrypted, signature } = await signAndEncrypt(
    secret,
    getPeachPGPPublicKey(),
  );
  return {
    escrowSecretEncrypted: encrypted,
    escrowSecretSignature: signature,
    secretHash: crypto.hash160(Buffer.from(secret, "hex")).toString("hex"),
  };
};

/**
 * @description the buyer's fresh escrow v4 dispute secret: 20 random bytes as
 * hex, encrypted to Peach and signed (detached) with our PGP key. We never need
 * it again: Peach uses it to unlock the counterparty's dispute leaf. Its hash
 * is saved for recovery, by the offer our key comes from, before it is sent.
 */
export const createEscrowSecret = async (offer: EscrowV4KeyOffer) => {
  const { escrowSecretEncrypted, escrowSecretSignature, secretHash } =
    await createEscrowSecretWithHash();
  saveEscrowV4RecoveryData(offer, {
    role: "buyer",
    buyerSecretHash: secretHash,
  });
  return { escrowSecretEncrypted, escrowSecretSignature };
};
