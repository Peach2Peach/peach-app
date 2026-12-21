import { ParsedPeachText } from "../components/text/ParsedPeachText";
import tw from "../styles/tailwind";
import i18n from "../utils/i18n";
import { InfoPopup } from "./InfoPopup";

/** what a buyer should know about trading with a VIP Seller: the escrow is
 * single-sig, only the seller controls it */
export function VipSellerPopup() {
  return (
    <InfoPopup
      title={i18n("vipSeller.title")}
      content={
        <ParsedPeachText
          style={tw`text-black-100`}
          parse={[
            {
              pattern: new RegExp(i18n.break("vipSeller.text.bold"), "u"),
              style: tw`font-baloo-bold`,
            },
          ]}
        >
          {i18n("vipSeller.text")}
        </ParsedPeachText>
      }
    />
  );
}
