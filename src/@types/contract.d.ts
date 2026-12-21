type ContractAction = "none" | "sendPayment" | "confirmPayment";
type PaymentReminder = "sixHours" | "oneHour" | "final";

type TradeParticipant = "seller" | "buyer";

type BatchInfo = {
  participants: number;
  maxParticipants: number;
  timeRemaining: number;
  completed: boolean;
  txId?: string;
};

type EncryptionMethod = "aes256" | "asymmetric";

type Contract = {
  creationDate: Date;
  lastModified: Date;
  id: string;
  seller: PublicUser;
  buyer: PublicUser;

  symmetricKeyEncrypted: string;
  symmetricKeySignature: string;

  amount: number;
  currency: Currency;
  price: number;
  priceCHF: number;
  premium: number;
  paymentMethod: PaymentMethod;
  paymentDataEncrypted: string;
  paymentDataSignature: string;
  paymentData?: PaymentData;
  buyerPaymentDataEncrypted: string;
  buyerPaymentDataSignature: string;
  buyerPaymentData?: PaymentData;
  hashedPaymentData: string[];
  buyerHashedPaymentData: string[];
  country?: PaymentMethodCountry;

  paymentMade: Date | null;
  paymentConfirmed: Date | null;
  paymentExpectedBy: Date;
  lastReminderSent?: PaymentReminder;

  escrow: string;
  /** 3 = single-sig taproot escrow only the buyer can spend, 2 = same but only
   * the seller, 0/1/undefined = legacy P2WSH escrow */
  escrowVersion?: number;
  /** escrowVersion 3, for the buyer, once the escrow is funded */
  buyerOnlyEscrowRelease?: { peachFeeAddress?: string; peachFeeSats: number };
  /** the Buy Offer the contract came from, whose key controls escrowVersion 3 */
  buyOffer69Id?: number;
  /** escrowVersion 4: MuSig2(buyer, seller) + hashlocked dispute leaves */
  escrowV4?: import("../../peach-api/src/@types/contract").EscrowV4ContractInfo;
  releaseAddress: string;
  /** seller only: signed by the release address key */
  releaseAddressMessageSignature?: string;
  /** seller only: same message, signed by the buyer's Peach ID key */
  peachUserSignature?: string;
  /** seller only: when true, the seller must validate the buyer's release
   * address proofs before confirming the payment */
  mustValidateBuyerReleaseProofs?: boolean;
  /** seller only: when true, the seller must validate the encrypted trade
   * details before releasing the escrow (skipped for instant trades) */
  validateEncryptedTradeDetails?: boolean;
  /** armored PGP message of the trade details, encrypted to the seller */
  encryptedTradeDetails?: string;
  /** armored detached PGP signature by the buyer over the trade details plaintext */
  encryptedTradeDetailsBuyerSignature?: string;
  /** armored detached PGP signature by the seller over the same plaintext */
  encryptedTradeDetailsSellerSignature?: string;
  /** Contracts from a Buy Offer: the buyer's signed instant trade declaration */
  buyOfferInstantTradeSignature?: string | null;
  releaseTransaction?: string;
  releaseTxId?: string;

  releasePsbt: string;
  batchId?: string;

  disputeActive: boolean;
  disputeDate: Date | null;
  disputeReason?: DisputeReason;
  disputeClaim?: string;
  disputeInitiator?: string;
  disputeAcknowledgedByCounterParty?: boolean;
  disputeOutcome?: DisputeOutcome;
  disputeOutcomeAcknowledgedBy: TradeParticipant[];
  disputeWinner?: DisputeWinner;
  disputeResolvedDate?: Date | null;

  disputeTicketId?: string;
  disputeTicketIdCounterParty?: string;

  cancelationRequested?: boolean;
  canceled: boolean;
  canceledBy?: "buyer" | "seller" | "mediator";

  ratingBuyer: 1 | 0 | -1;
  ratingSeller: 1 | 0 | -1;
  messages: number;

  buyerFee: number;
  sellerFee: number;

  tradeStatus: TradeStatus;
  batchReleasePsbt?: string;
  batchInfo?: BatchInfo;
  isEmailRequired: boolean;
  unreadMessages: number;
  isChatActive: boolean;
  paymentDataEncryptionMethod: EncryptionMethod;

  fundingExpectedBy?: number;
  escrowFundingTimeLimitExpired?: boolean;
  escrowFundedWithWrongAmount?: boolean;
  wasCanceledBySellerBeforeFundingTheEscrow?: boolean;
};

type LocalContract = {
  id: string;
  disputeResultAcknowledged?: boolean;
  cancelConfirmationPending?: boolean;
  cancelConfirmationDismissed?: boolean;
  error?: "DECRYPTION_ERROR";
  hasSeenDisputeEmailPopup?: boolean;
};

type ContractViewer = "buyer" | "seller";
