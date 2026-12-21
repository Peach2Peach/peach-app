import { NETWORK } from "@env";
import { crypto } from "bitcoinjs-lib";
import { useAccountStore } from "../account/account";
import { getMainAccount } from "../account/getMainAccount";
import { peachAPI } from "../peachAPI";
import { getWallet } from "../wallet/getWallet";

/** a user id is the user's compressed public key */
const USER_ID_REGEX = /^0[23][0-9a-f]{64}$/u;

/**
 * @description our rating of the other trader: their user id, signed with our
 * Peach ID key. The id comes from the server, and the same key signs the escrow
 * messages (see escrowV4Messages), so never sign anything but a user id here.
 * @throws INVALID_USER_ID
 */
export const createUserRating = (
  userId: User["id"],
  rating: Rating["rating"],
): Rating => {
  if (!USER_ID_REGEX.test(userId)) throw Error("INVALID_USER_ID");
  const keyPair =
    peachAPI.apiOptions.peachAccount || getMainAccount(getWallet(), NETWORK);

  const signature = keyPair
    .sign(crypto.sha256(Buffer.from(userId)))
    .toString("hex");

  const ratedBy = useAccountStore.getState().account.publicKey;

  return {
    creationDate: new Date(),
    rating,
    ratedBy,
    signature,
  };
};
