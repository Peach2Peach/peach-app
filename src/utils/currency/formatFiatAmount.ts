import { priceFormat } from "../string/priceFormat";

/** symbols written before the amount, e.g. €12.34 */
const PREFIX_SYMBOLS: Partial<Record<Currency, string>> = {
  EUR: "€",
  USD: "$",
  GBP: "£",
  JPY: "¥",
  INR: "₹",
  BRL: "R$",
  CAD: "CA$",
  AUD: "A$",
  NZD: "NZ$",
  SGD: "S$",
  MXN: "MX$",
  ARS: "AR$",
  CLP: "CL$",
  COP: "CO$",
  UYU: "$U",
  TRY: "₺",
  UAH: "₴",
  ILS: "₪",
  PHP: "₱",
  GHS: "GH₵",
  KES: "KSh",
  ZAR: "R",
  CRC: "₡",
  PEN: "S/",
  GTQ: "Q",
  KZT: "₸",
  PYG: "₲",
};

/** symbols written after the amount, e.g. 12.34 zł */
const SUFFIX_SYMBOLS: Partial<Record<Currency, string>> = {
  PLN: "zł",
  CZK: "Kč",
  HUF: "Ft",
  RON: "lei",
  SEK: "kr",
  NOK: "kr",
  DKK: "kr",
};

/**
 * @description a fiat amount with its currency symbol, e.g. €12.34 or
 * 12.34 zł. Currencies without a well known symbol get their code: 12.34 CHF
 */
export const formatFiatAmount = (amount: number, currency: Currency) => {
  const formatted = priceFormat(amount);
  const prefix = PREFIX_SYMBOLS[currency];
  if (prefix) return `${prefix}${formatted}`;
  return `${formatted} ${SUFFIX_SYMBOLS[currency] ?? currency}`;
};
