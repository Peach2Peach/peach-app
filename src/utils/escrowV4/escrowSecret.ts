import { getRandom } from "../crypto/getRandom";
import { signAndEncrypt } from "../pgp/signAndEncrypt";
import { getPeachPGPPublicKey } from "../../store/configStore/configStore";

const ESCROW_SECRET_BYTES = 20;

/**
 * @description a fresh escrow v4 dispute secret: 20 random bytes as hex,
 * encrypted to Peach and signed (detached) with our PGP key. We never need it
 * again: Peach uses it to unlock the counterparty's dispute leaf.
 */
export const createEscrowSecret = async () => {
  const secret = (await getRandom(ESCROW_SECRET_BYTES)).toString("hex");
  const { encrypted, signature } = await signAndEncrypt(
    secret,
    getPeachPGPPublicKey(),
  );
  return { escrowSecretEncrypted: encrypted, escrowSecretSignature: signature };
};
