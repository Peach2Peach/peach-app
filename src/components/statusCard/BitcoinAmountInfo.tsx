import { memo } from "react";
import { View } from "react-native";
import tw from "../../styles/tailwind";
import i18n from "../../utils/i18n";
import { priceFormat } from "../../utils/string/priceFormat";
import { BTCAmount } from "../bitcoin/BTCAmount";
import { FixedHeightText } from "../text/FixedHeightText";
import { infoContainerStyle } from "./infoContainerStyle";

type Props = {
  amount: number;
  premium?: number;
  /** fiat price of the offer, shown next to the premium */
  price?: { value: number; currency: string; isFixed?: boolean };
};

export const BitcoinAmountInfo = memo(({ amount, premium, price }: Props) => {
  const premiumText =
    premium !== undefined
      ? `${Math.abs(premium)}% ${i18n(
          premium >= 0 ? "offer.summary.premium" : "offer.summary.discount",
        )}`
      : undefined;
  const priceText =
    price && Number.isFinite(price.value) && price.value > 0
      ? `${priceFormat(price.value)} ${price.currency}`
      : undefined;

  const text =
    premiumText && priceText
      ? price?.isFixed
        ? `${priceText} (${premiumText})`
        : `${premiumText} (${priceText})`
      : (premiumText ?? priceText);

  return (
    <View
      // grow past the default width so premium + price stay on one line
      style={[infoContainerStyle, tw`gap-6px w-auto min-w-141px`]}
    >
      <BTCAmount size="small" amount={amount} />
      {!!text && (
        <FixedHeightText
          style={tw`body-m text-black-65`}
          height={17}
          numberOfLines={1}
        >
          {text}
        </FixedHeightText>
      )}
    </View>
  );
});
