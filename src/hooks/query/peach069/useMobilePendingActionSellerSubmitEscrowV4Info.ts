import { QueryFunctionContext, useQuery } from "@tanstack/react-query";
import { FIVE_SECONDS } from "../../../constants";
import { peachAPI } from "../../../utils/peachAPI";

export const user69MobilePendingActionSellerSubmitEscrowV4InfoKeys = {
  all: ["peach069MobilePendingActionSellerSubmitEscrowV4Info"] as const,
  details: (id: string) =>
    [
      ...user69MobilePendingActionSellerSubmitEscrowV4InfoKeys.all,
      "details",
      id,
    ] as const,
};

export const useMobilePendingActionSellerSubmitEscrowV4Info = (id: string) => {
  const { data, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: user69MobilePendingActionSellerSubmitEscrowV4InfoKeys.details(id),
    queryFn: getMobilePendingActionSellerSubmitEscrowV4Info,
    refetchInterval: FIVE_SECONDS,
  });

  return { mobilePendingAction: data, isLoading, isFetching, refetch, error };
};

async function getMobilePendingActionSellerSubmitEscrowV4Info({
  queryKey,
}: QueryFunctionContext<
  ReturnType<
    typeof user69MobilePendingActionSellerSubmitEscrowV4InfoKeys.details
  >
>) {
  const id = queryKey[2];

  const { result } =
    await peachAPI.private.peach069.getMobilePendingActionSellerSubmitEscrowV4Info(
      { id },
    );

  return result;
}
