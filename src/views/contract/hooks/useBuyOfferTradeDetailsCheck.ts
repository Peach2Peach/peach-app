import { useQuery } from "@tanstack/react-query";
import {
  isBuyOfferContract,
  verifyBuyOfferContractTradeDetails,
} from "../../../utils/contract/verifyBuyOfferContractTradeDetails";

type CheckResult = { status: "verified" | "pending" } | {
  status: "failed";
  errorKey: string;
};

/**
 * @description checks a contract from a Buy Offer against the trade details
 * both traders signed (see verifyBuyOfferContractTradeDetails), so the screen
 * never shows the escrow to fund, or the payment details to pay, for a trade
 * nobody agreed to. Verified right away for every other contract.
 */
export const useBuyOfferTradeDetailsCheck = (
  contract: Contract,
  view: ContractViewer,
): CheckResult => {
  const needsCheck =
    contract.validateEncryptedTradeDetails === true &&
    isBuyOfferContract(contract);

  const { data, isError, error } = useQuery({
    queryKey: ["buyOfferTradeDetailsCheck", contract.id, view],
    queryFn: async () => {
      await verifyBuyOfferContractTradeDetails(contract, view);
      return true;
    },
    enabled: needsCheck,
    // the signed fields of a contract never change
    staleTime: Infinity,
    retry: false,
  });

  if (!needsCheck || data) return { status: "verified" };
  if (isError) return { status: "failed", errorKey: error.message };
  return { status: "pending" };
};
