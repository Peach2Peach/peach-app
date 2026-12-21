import { getMessageToSignForAddress } from "../account/getMessageToSignForAddress";
import { isValidPeachUserSignature } from "../account/isValidPeachUserSignature";
import { isValidBitcoinSignature } from "../validation/isValidBitcoinSignature";
import { getNetwork } from "../wallet/getNetwork";
import { normalizeAddress } from "./verifyBuyerReleaseAddress";

/**
 * @description before we, the buyer, sign a release or a claim to the release
 * address the server returned (not one we just picked on this phone), check
 * both proofs we made when we set it:
 * - our Peach ID signature over the address: the server can't make it, so it
 *   can't swap in an address of its own. This is the one that protects us;
 * - the address' own signature over our Peach ID: anyone can make one for an
 *   address they own, so it adds little here, but we check it the same way
 *   the seller does.
 */
export const verifyOwnReleaseAddress = ({
  ownPeachId,
  releaseAddress,
  releaseAddressMessageSignature,
  peachUserSignature,
}: {
  ownPeachId: string;
  releaseAddress: string;
  releaseAddressMessageSignature?: string;
  peachUserSignature?: string;
}) => {
  const address = normalizeAddress(releaseAddress);
  const message = getMessageToSignForAddress(ownPeachId, address);
  if (
    !peachUserSignature ||
    !releaseAddressMessageSignature ||
    !isValidPeachUserSignature(message, ownPeachId, peachUserSignature) ||
    !isValidBitcoinSignature({
      message,
      address,
      signature: releaseAddressMessageSignature,
      network: getNetwork(),
    })
  ) {
    throw new Error("OWN_RELEASE_ADDRESS_UNVERIFIED");
  }
};
