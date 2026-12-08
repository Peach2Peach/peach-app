import { contractIdToHex } from "../contract/contractIdToHex";
import { getOffer } from "../offer/getOffer";
import { isSellOffer } from "../offer/isSellOffer";
import { offerIdToHex } from "../offer/offerIdToHex";
import { isDefined } from "../validation/isDefined";
import { isNotNull } from "../validation/isNotNull";
import type { WalletTx } from "./bdkShim";
import { useWalletState } from "./walletStore";

export async function labelAddressByTransaction(tx: WalletTx) {
  const state = useWalletState.getState();
  // Runs for every trade-related tx on every sync, and each offer fetch is a
  // request, so skip txs whose label can no longer change.
  if (state.finalLabelTxIds[tx.txid]) return;
  const offerIds = state.txOfferMap[tx.txid] || [];
  const offers = (await Promise.all(offerIds.map(getOffer))).filter(isNotNull);
  offers.forEach((offer) => {
    const label = offers
      .map((offerSummary) => {
        const contractId = offerSummary?.contractId;
        if (contractId) return contractIdToHex(contractId);
        if (offerSummary) return offerIdToHex(offerSummary.id);
        return undefined;
      })
      .filter(isDefined)
      .join(", ");
    if (!label) return;

    const address = isSellOffer(offer)
      ? offer.returnAddress
      : offer.releaseAddress;

    useWalletState.getState().labelAddress(address, label);
  });
  // A label built from contract ids never changes, so once every offer is
  // fetched and has a contract, this tx is done.
  const isFinal =
    offers.length > 0 &&
    offers.length === offerIds.length &&
    offers.every((offer) => !!offer.contractId);
  if (isFinal) state.markLabelFinal(tx.txid);
}
