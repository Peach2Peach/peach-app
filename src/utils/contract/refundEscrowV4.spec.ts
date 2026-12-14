import ecc from "@bitcoinerlab/secp256k1";
import {
  Transaction,
  address as addressUtils,
  crypto,
  initEccLib,
  payments,
} from "bitcoinjs-lib";
import { createTestWallet } from "../../../tests/unit/helpers/createTestWallet";
import { getEscrowV4 } from "../escrowV4/escrowV4";
import { getEscrowV4SellerDataMessage } from "../escrowV4/escrowV4Messages";
import {
  getEscrowV4SellerLeafWallet,
  getEscrowV4SellerWallet,
} from "../escrowV4/escrowV4Wallets";
import { getNetwork } from "../wallet/getNetwork";
import { setWallet } from "../wallet/setWallet";
import { toXOnly } from "../wallet/singleSigEscrow";
import { buildEscrowV4Refund } from "./refundEscrowV4";

initEccLib(ecc);

const mockGetContract = jest.fn();
const mockGetFundingStatus = jest.fn();
jest.mock("../peachAPI", () => ({
  peachAPI: {
    private: {
      contract: { getContract: () => mockGetContract() },
      offer: { getFundingStatus: () => mockGetFundingStatus() },
    },
    public: {
      bitcoin: {
        getFeeEstimate: () => Promise.resolve({ result: { halfHourFee: 2 } }),
      },
    },
  },
}));
const mockAccount = { publicKey: "" };
jest.mock("../account/account", () => ({
  useAccountStore: { getState: () => ({ account: mockAccount }) },
}));
jest.mock("../wallet/isAddressMine", () => ({ isAddressMine: () => true }));
jest.mock("../wallet/validateRefundAddressOwnership", () => ({
  UNKNOWN_REFUND_ADDRESS_ERROR: "REFUND_ADDRESS_NOT_OWNED",
}));

describe("buildEscrowV4Refund", () => {
  const root = createTestWallet();
  setWallet(root);
  const sellerId = root.derivePath("m/1'");
  const buyerId = root.derivePath("m/2'").publicKey.toString("hex");
  const musigKey = getEscrowV4SellerWallet(root, 1);
  const leafKey = getEscrowV4SellerLeafWallet(root, 1);
  const returnAddress = payments.p2wpkh({
    pubkey: root.derivePath("m/84'/1'/0'/1/1").publicKey,
    network: getNetwork(),
  }).address as string;
  const amounts = [50000, 25000];

  const keys = {
    buyerPublicKey: root
      .derivePath("m/84'/1'/0'/55'/4/1")
      .publicKey.toString("hex"),
    sellerPublicKey: musigKey.publicKey.toString("hex"),
    sellerLeafPublicKey: leafKey.publicKey.toString("hex"),
    buyerSecretHash: "11".repeat(20),
    sellerSecretHash: "22".repeat(20),
  };
  const signed = {
    ...keys,
    sellerPublicNonce: "02".repeat(66),
    returnAddress,
    releaseFeeRate: 2,
    peachFeeAddress: returnAddress,
  };
  const contract = {
    id: "1-2",
    escrowVersion: 4,
    buyOffer69Id: 1,
    escrow: getEscrowV4(keys).address,
    buyer: { id: buyerId },
    seller: { id: sellerId.publicKey.toString("hex") },
    escrowV4: {
      ...signed,
      sellerDataSubmitted: true,
      sellerDataSignature: sellerId
        .sign(
          crypto.sha256(
            Buffer.from(
              getEscrowV4SellerDataMessage({
                contractId: "1-2",
                buyerId,
                ...signed,
              }),
            ),
          ),
        )
        .toString("hex"),
    },
  };

  beforeEach(() => {
    mockAccount.publicKey = contract.seller.id;
    mockGetContract.mockResolvedValue({ result: contract });
    mockGetFundingStatus.mockResolvedValue({
      result: {
        returnAddress,
        funding: {
          txIds: ["33".repeat(32), "44".repeat(32)],
          vouts: [0, 3],
          amounts,
        },
      },
    });
  });

  it("signs the seller leaf with the leaf key, not with the MuSig2 key", async () => {
    const { refundTx, signatures } = await buildEscrowV4Refund("1-2");
    const tx = Transaction.fromHex(refundTx);
    expect(tx.outs).toHaveLength(1);
    expect(addressUtils.fromOutputScript(tx.outs[0].script, getNetwork())).toBe(
      returnAddress,
    );

    const escrow = getEscrowV4(keys);
    expect(signatures).toHaveLength(2);
    signatures.forEach((signature, i) => {
      const hash = tx.hashForWitnessV1(
        i,
        [escrow.output, escrow.output],
        amounts,
        Transaction.SIGHASH_DEFAULT,
        escrow.sellerLeafHash,
      );
      const isSignedBy = (publicKey: Buffer) =>
        ecc.verifySchnorr(
          hash,
          toXOnly(publicKey),
          Buffer.from(signature, "hex"),
        );
      expect(isSignedBy(leafKey.publicKey)).toBe(true);
      expect(isSignedBy(musigKey.publicKey)).toBe(false);
    });
  });
});
