import { QueryFunctionContext, useQuery } from "@tanstack/react-query";
import { FIVE_SECONDS } from "../../../constants";
import { peachAPI } from "../../../utils/peachAPI";

export const user69MobilePendingActionClaimEscrowKeys = {
  all: ["peach069MobilePendingActionClaimEscrow"] as const,
  details: (id: string) =>
    [...user69MobilePendingActionClaimEscrowKeys.all, "details", id] as const,
};

export const useMobilePendingActionClaimEscrow = (id: string) => {
  const { data, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: user69MobilePendingActionClaimEscrowKeys.details(id),
    queryFn: getMobilePendingActionClaimEscrow,
    refetchInterval: FIVE_SECONDS,
  });

  return { mobilePendingAction: data, isLoading, isFetching, refetch, error };
};

async function getMobilePendingActionClaimEscrow({
  queryKey,
}: QueryFunctionContext<
  ReturnType<typeof user69MobilePendingActionClaimEscrowKeys.details>
>) {
  const id = queryKey[2];

  const { result } =
    await peachAPI.private.peach069.getMobilePendingActionClaimEscrow({ id });

  return result;
}
