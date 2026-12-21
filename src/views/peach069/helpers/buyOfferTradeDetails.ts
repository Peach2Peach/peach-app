import OpenPGP from "react-native-fast-openpgp";
import {
  getProvenPgpPublicKeys,
  getRecipientPgpPublicKeys,
} from "../../../utils/account/getProvenPgpPublicKeys";
import { useAccountStore } from "../../../utils/account/account";
import { decrypt } from "../../../utils/pgp/decrypt";
import { signAndEncrypt } from "../../../utils/pgp/signAndEncrypt";
import { hasValidSignature } from "../../contract/helpers/hasValidSignature";
import { InvalidTradeDetailsError } from "./countersignEncryptedTradeDetails";
import { TradeDetails } from "./createEncryptedTradeDetails";

/**
 * Trade details of a trade on a Buy Offer: the same fields as on a Sell Offer,
 * plus `offerType`, so details written for a Buy Offer can never pass as the
 * details of the Sell Offer with the same id, or the other way round.
 */
export type BuyOfferTradeDetails = TradeDetails & { offerType: "buyOffer" };

export const BUY_OFFER_TRADE_DETAILS_TYPE = "buyOffer";

type UserWithPgpKeys = { id: string; pgpPublicKeys: PGPPublicKeyProofPair[] };

/**
 * @description written by the seller with a trade request on a Buy Offer:
 * serialized in a fixed field order, encrypted to the proven keys of both
 * traders (each checks the Contract against it later) and signed by us.
 */
export const createBuyOfferTradeDetails = async (
  details: Omit<BuyOfferTradeDetails, "offerType">,
  { buyer, seller }: { buyer: UserWithPgpKeys; seller: UserWithPgpKeys },
) => {
  const plaintext = JSON.stringify({
    offerType: BUY_OFFER_TRADE_DETAILS_TYPE,
    buyer: details.buyer,
    seller: details.seller,
    offerId: details.offerId,
    paymentMethod: details.paymentMethod,
    amount: details.amount,
    price: details.price,
    premium: details.premium,
    currency: details.currency,
  });
  const { encrypted, signature } = await signAndEncrypt(
    plaintext,
    getRecipientPgpPublicKeys([buyer, seller]),
  );
  return {
    encryptedTradeDetails: encrypted,
    encryptedTradeDetailsSellerSignature: signature,
  };
};

/**
 * @description decrypts Buy Offer trade details and checks the given
 * signatures (by the trader's proven PGP keys) and the fields against what we
 * expect. Throws InvalidTradeDetailsError naming what did not check out.
 * @returns the verified plaintext
 */
export const readBuyOfferTradeDetails = async ({
  encryptedTradeDetails,
  signatures,
  expected,
}: {
  encryptedTradeDetails?: string | null;
  signatures: { signature?: string | null; signer: UserWithPgpKeys }[];
  expected: {
    buyer: string;
    seller: string;
    offerId: number | string;
    amount: number | string;
    paymentMethod?: string;
    currency?: string;
  };
}) => {
  if (!encryptedTradeDetails || signatures.some(({ signature }) => !signature))
    throw new InvalidTradeDetailsError("trade details missing");

  let plaintext: string;
  try {
    plaintext = await decrypt(encryptedTradeDetails);
  } catch (e) {
    throw new InvalidTradeDetailsError("could not decrypt trade details");
  }

  const valid = await Promise.all(
    signatures.map(({ signature, signer }) =>
      hasValidSignature({
        signature: signature as string,
        message: plaintext,
        publicKeys: getProvenPgpPublicKeys({
          userId: signer.id,
          pgpPublicKeys: signer.pgpPublicKeys,
        }),
      }),
    ),
  );
  if (valid.includes(false))
    throw new InvalidTradeDetailsError("invalid trade details signature");

  let details: Partial<BuyOfferTradeDetails>;
  try {
    details = JSON.parse(plaintext);
  } catch (e) {
    throw new InvalidTradeDetailsError("trade details are not valid JSON");
  }

  const mismatches = [
    details.offerType !== BUY_OFFER_TRADE_DETAILS_TYPE && "offerType",
    details.buyer !== expected.buyer && "buyer",
    details.seller !== expected.seller && "seller",
    details.offerId !== Number(expected.offerId) && "offerId",
    details.amount !== String(expected.amount) && "amount",
    expected.paymentMethod !== undefined &&
      details.paymentMethod !== expected.paymentMethod &&
      "paymentMethod",
    expected.currency !== undefined &&
      details.currency !== expected.currency &&
      "currency",
  ].filter(Boolean);
  if (mismatches.length)
    throw new InvalidTradeDetailsError(
      `trade details mismatch: ${mismatches.join(", ")}`,
    );
  return plaintext;
};

/**
 * @description run by the buyer when accepting a trade request on their Buy
 * Offer: checks the seller's trade details describe this trade, then signs the
 * same plaintext. Never countersigns details we did not agree to.
 */
export const countersignBuyOfferTradeDetails = async ({
  encryptedTradeDetails,
  encryptedTradeDetailsSellerSignature,
  seller,
  expected,
}: {
  encryptedTradeDetails?: string | null;
  encryptedTradeDetailsSellerSignature?: string | null;
  /** the user who sent the trade request */
  seller: UserWithPgpKeys;
  expected: {
    buyer: string;
    offerId: number | string;
    amount: number;
    paymentMethod: string;
    currency: string;
  };
}) => {
  const plaintext = await readBuyOfferTradeDetails({
    encryptedTradeDetails,
    signatures: [
      { signature: encryptedTradeDetailsSellerSignature, signer: seller },
    ],
    expected: { ...expected, seller: seller.id },
  });
  const { privateKey } = useAccountStore.getState().account.pgp;
  return OpenPGP.sign(plaintext, privateKey, "");
};
