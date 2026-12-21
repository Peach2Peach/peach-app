import {
  UseMutationOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { contractKeys } from "../../../hooks/query/useContractDetail";
import { useShowErrorBanner } from "../../../hooks/useShowErrorBanner";

export function useContractMutation<TData = unknown, TVariables = void>(
  optimisticContract: Partial<Contract> & { id: string },
  options: UseMutationOptions<TData, Error, TVariables>,
  {
    optimistic = true,
  }: {
    /**
     * When to show `optimisticContract`: as soon as the request starts
     * (`true`), once it succeeds (`"afterSuccess"`), or not at all (`false`).
     * Use "afterSuccess" when the next screen makes requests of its own, which
     * the server rejects until this one has finished.
     */
    optimistic?: boolean | "afterSuccess";
  } = {},
) {
  const queryClient = useQueryClient();
  const showError = useShowErrorBanner();

  const applyOptimisticContract = () =>
    queryClient.setQueryData(
      contractKeys.detail(optimisticContract.id),
      (oldQueryData: Contract | undefined) => {
        if (!oldQueryData) return oldQueryData;
        return {
          ...oldQueryData,
          ...optimisticContract,
          lastModified: new Date(),
        };
      },
    );

  return useMutation({
    ...options,
    onMutate: async () => {
      await queryClient.cancelQueries({
        queryKey: contractKeys.detail(optimisticContract.id),
      });
      const previousData = queryClient.getQueryData<Contract>(
        contractKeys.detail(optimisticContract.id),
      );
      if (optimistic === true) applyOptimisticContract();

      return { previousData };
    },
    onSuccess: (...args) => {
      if (optimistic === "afterSuccess") applyOptimisticContract();
      return options.onSuccess?.(...args);
    },
    onError: (err, _variables, context) => {
      queryClient.setQueryData(
        contractKeys.detail(optimisticContract.id),
        context?.previousData,
      );
      showError(err.message);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: contractKeys.detail(optimisticContract.id),
        }),
        queryClient.invalidateQueries({ queryKey: contractKeys.summaries() }),
      ]),
  });
}
