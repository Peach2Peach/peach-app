import { Transaction } from "bitcoinjs-lib";
import { peachWallet } from "../wallet/setWallet";

/** shown with a "try again": nothing was signed */
export const FUNDING_CHECK_FAILED = "FUNDING_CHECK_FAILED";

type Funding = Pick<FundingStatus, "txIds" | "vouts" | "amounts">;

const fetchFundingTransaction = async (txId: string) => {
  if (!peachWallet) throw Error(FUNDING_CHECK_FAILED);
  try {
    return Transaction.fromHex(await peachWallet.fetchTransactionHex(txId));
  } catch {
    throw Error(FUNDING_CHECK_FAILED);
  }
};

/**
 * @description the funding output the server told us about is real: the app's
 * own Bitcoin node has the transaction, and that output pays the escrow the
 * amount of the trade. The seller checks it before signing the release, as a
 * made-up output would be a second message for the seller's nonce.
 * Whether it is still unspent doesn't matter: a release of a spent output is
 * simply not valid.
 * @throws FUNDING_CHECK_FAILED when the node can't be reached or doesn't have
 * the transaction, INVALID_RELEASE when the output isn't the escrow's
 */
export const verifyFundingOutput = async ({
  funding: { txIds, vouts, amounts },
  escrowOutput,
  amount,
}: {
  funding: Funding;
  /** the output script of the escrow, rebuilt with verifyEscrowV4 */
  escrowOutput: Buffer;
  /** the amount of the trade, in sats */
  amount: number;
}) => {
  if (txIds.length !== 1 || vouts.length !== 1 || amounts.length !== 1) {
    throw Error("MULTIPLE_FUNDING_OUTPUTS");
  }
  if (amounts[0] !== amount) throw Error("INVALID_RELEASE");

  const tx = await fetchFundingTransaction(txIds[0]);
  // the id commits to the outputs: the node can't hand us another transaction
  if (tx.getId() !== txIds[0]) throw Error("INVALID_RELEASE");
  const output = tx.outs[vouts[0]];
  if (!output || output.value !== amount) throw Error("INVALID_RELEASE");
  if (!output.script.equals(escrowOutput)) throw Error("INVALID_RELEASE");
};
