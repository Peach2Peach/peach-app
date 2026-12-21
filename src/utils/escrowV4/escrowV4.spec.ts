import ecc from "@bitcoinerlab/secp256k1";
import { Transaction, crypto, initEccLib, payments } from "bitcoinjs-lib";
import { createTestWallet } from "../../../tests/unit/helpers/createTestWallet";
import { getMainAccount } from "../account/getMainAccount";
import { signWithPeachUserKey } from "../account/signWithPeachUserKey";
import { getNetwork } from "../wallet/getNetwork";
import { setWallet } from "../wallet/setWallet";
import { getEscrowV4, verifyEscrowV4 } from "./escrowV4";
import {
  getEscrowV4BuyerReleaseMessage,
  getEscrowV4SellerDataMessage,
} from "./escrowV4Messages";
import {
  getEscrowV4SellerLeafWallet,
  getEscrowV4SellerWallet,
  getOwnEscrowV4LeafWallet,
  getOwnEscrowV4Wallet,
} from "./escrowV4Wallets";
import { musig } from "./musig";
import { isEscrowV4Verified } from "./isEscrowV4Verified";
import { sealSellerNonce } from "./nonceSeal";
import {
  createEscrowV4BuyerRelease,
  MAX_PEACH_FEE,
  MAX_RELEASE_FEE_RATE,
  getCappedFeeRate,
  createEscrowV4SellerSignature,
} from "./signRelease";

initEccLib(ecc);

// the real AES, not the app-wide test mock
jest.mock("react-native-crypto-js", () =>
  jest.requireActual("react-native-crypto-js"),
);

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

/** computed with the server's PeachBitcoinDisputeEscrow on regtest */
const SERVER_VECTOR = {
  buyerPublicKey:
    "031b84c5567b126440995d3ed5aaba0565d71e1834604819ff9c17f5e9d5dd078f",
  sellerPublicKey:
    "024d4b6cd1361032ca9bd2aeb9d900aa4d45d9ead80ac9423374c451a7254d0766",
  sellerLeafPublicKey:
    "023c72addb4fdf09af94f0c94d7fe92a386a7e70cf8a1d85916386bb2535c7b1b1",
  buyerSecretHash: "a9592ad6e8b4b5042937a3ee0d425d17c40d04b3",
  sellerSecretHash: "eb7d1249ee380c3bcbe709c1554d7fbb30057576",
  address: "bcrt1p20fd9rhu6dsx6n25sf5d8vg5p27l4umr79xxmq3j3mcld63lpvvs7zn6r8",
  sellerLeafHash:
    "aaba047d712685ea93e0b9786dca8de77c2550ba04ba7572a9bef1f5eae18b6e",
};

describe("getEscrowV4", () => {
  it("builds the same address and seller leaf as the server", () => {
    const escrow = getEscrowV4(SERVER_VECTOR);
    expect(escrow.address).toBe(SERVER_VECTOR.address);
    expect(escrow.sellerLeafHash.toString("hex")).toBe(
      SERVER_VECTOR.sellerLeafHash,
    );
  });
  it("refuses secret hashes that are not 20 bytes", () => {
    expect(() =>
      getEscrowV4({ ...SERVER_VECTOR, buyerSecretHash: "00" }),
    ).toThrow("INVALID_ESCROW_V4");
  });
});

describe("escrow v4 release signing", () => {
  const root = createTestWallet();
  setWallet(root);
  const network = getNetwork();
  // the buyer's Peach ID is the main account of the wallet set above: the
  // buyer's release address signature is made with it
  const buyerId = getMainAccount(root, "regtest").publicKey.toString("hex");
  const sellerIdKey = root.derivePath("m/1'");
  const sellerId = sellerIdKey.publicKey.toString("hex");
  const buyer = root.derivePath("m/84'/1'/0'/55'/4/1");
  const seller = getEscrowV4SellerWallet(root, 1);
  const sellerLeaf = getEscrowV4SellerLeafWallet(root, 1);
  const buyerKeys = {
    publicKey: buyer.publicKey,
    leafPublicKey: buyer.publicKey,
  };
  const sellerKeys = {
    publicKey: seller.publicKey,
    leafPublicKey: sellerLeaf.publicKey,
  };
  const releaseAddress = payments.p2wpkh({
    pubkey: root.derivePath("m/84'/1'/0'/0/1").publicKey,
    network,
  }).address as string;
  const peachFeeAddress = payments.p2wpkh({
    pubkey: root.derivePath("m/84'/1'/0'/0/2").publicKey,
    network,
  }).address as string;
  const returnAddress = payments.p2wpkh({
    pubkey: root.derivePath("m/84'/1'/0'/1/1").publicKey,
    network,
  }).address as string;
  const funding = { txIds: ["11".repeat(32)], vouts: [1], amounts: [100000] };
  const RELEASE_FEE_RATE = 2;
  const contractId = "1-2";

  const signAsSeller = (message: string) =>
    sellerIdKey.sign(crypto.sha256(Buffer.from(message))).toString("hex");

  const setup = async () => {
    const sellerNonce = musig.nonceGenExtractable({
      sessionId: Buffer.from(
        Array.from({ length: 32 }, () => Math.random() * 256),
      ),
      secretKey: seller.privateKey,
      publicKey: seller.publicKey,
    });
    const sellerPublicNonce = hex(sellerNonce.publicNonce);
    const keys = {
      buyerPublicKey: buyer.publicKey.toString("hex"),
      sellerPublicKey: seller.publicKey.toString("hex"),
      sellerLeafPublicKey: sellerLeaf.publicKey.toString("hex"),
      buyerSecretHash: "11".repeat(20),
      sellerSecretHash: "22".repeat(20),
    };
    const escrowV4 = {
      ...keys,
      sellerDataSubmitted: true,
      sellerPublicNonce,
      returnAddress,
      releaseFeeRate: RELEASE_FEE_RATE,
      peachFeeAddress,
      sellerDataSignature: signAsSeller(
        getEscrowV4SellerDataMessage({
          contractId,
          buyerId,
          sellerPublicKey: keys.sellerPublicKey,
          sellerLeafPublicKey: keys.sellerLeafPublicKey,
          sellerPublicNonce,
          releaseFeeRate: RELEASE_FEE_RATE,
          returnAddress,
          peachFeeAddress,
        }),
      ),
      buyerHasSigned: false,
    };
    const contract = {
      id: contractId,
      escrow: getEscrowV4(keys).address,
      buyer: { id: buyerId },
      seller: { id: sellerId },
      amount: 100000,
      buyerFee: 0.02,
      releaseAddress,
      escrowV4,
    };
    const buyerHalf = createEscrowV4BuyerRelease({
      contract,
      wallet: buyer,
      funding,
      releaseAddress,
    });
    const withRelease = {
      ...contract,
      escrowV4: {
        ...escrowV4,
        buyerHasSigned: true,
        release: {
          releaseTx: buyerHalf.escrowV4ReleaseTx,
          buyerPublicNonce: buyerHalf.musigPublicNonce,
          releaseAddressContractSignature:
            buyerHalf.releaseAddressContractSignature,
          sellerPublicNonce,
          sellerSecretNonceSealed: await sealSellerNonce({
            wallet: root,
            contractId,
            publicNonce: sellerPublicNonce,
            secretNonce: sellerNonce.secretNonce,
          }),
        },
      },
    };
    return { keys, contract, buyerHalf, withRelease };
  };
  type WithRelease = Awaited<ReturnType<typeof setup>>["withRelease"];

  const sellerSigns = (contract: WithRelease) =>
    createEscrowV4SellerSignature({
      contract,
      wallet: seller,
      leafPublicKey: sellerLeaf.publicKey,
      rootWallet: root,
      funding,
    });
  const withReleaseFields = (
    contract: WithRelease,
    fields: Partial<WithRelease["escrowV4"]["release"]>,
  ) => ({
    ...contract,
    escrowV4: {
      ...contract.escrowV4,
      release: { ...contract.escrowV4.release, ...fields },
    },
  });

  it("builds the one pinned release: the seller's fee rate and Peach fee address", async () => {
    const { buyerHalf } = await setup();
    const tx = Transaction.fromHex(buyerHalf.escrowV4ReleaseTx);
    expect(tx.version).toBe(2);
    expect(tx.locktime).toBe(0);
    expect(tx.ins).toHaveLength(1);
    expect(tx.ins[0].sequence).toBe(0xfffffffd);
    expect(tx.outs[1].value).toBe(2000);
    expect(tx.outs[1].script).toEqual(
      payments.p2wpkh({ address: peachFeeAddress, network }).output,
    );
    const miningFee = funding.amounts[0] - tx.outs[0].value - tx.outs[1].value;
    expect(miningFee).toBe(
      Math.ceil((tx.virtualSize() + 17) * RELEASE_FEE_RATE),
    );
  });

  /** the buyer's Peach ID signature, as a server can't make it */
  const signAsBuyer = (
    fields: Partial<Parameters<typeof getEscrowV4BuyerReleaseMessage>[0]>,
  ) =>
    signWithPeachUserKey(
      getEscrowV4BuyerReleaseMessage({
        contractId,
        buyerId,
        sellerId,
        releaseAddress,
        buyerPublicNonce: "",
        releaseSighash: "",
        ...fields,
      }),
    );
  const sighashOf = (
    releaseTx: string,
    keys: Parameters<typeof getEscrowV4>[0],
  ) =>
    Transaction.fromHex(releaseTx).hashForWitnessV1(
      0,
      [getEscrowV4(keys).output],
      [funding.amounts[0]],
      Transaction.SIGHASH_DEFAULT,
    );
  /** a valid public nonce, not the one the buyer signed with */
  const otherBuyerNonce = () =>
    hex(
      musig.nonceGenExtractable({
        sessionId: Buffer.from(
          Array.from({ length: 32 }, () => Math.random() * 256),
        ),
        secretKey: buyer.privateKey,
        publicKey: buyer.publicKey,
      }).publicNonce,
    );

  it("binds the release address, nonce and release to the contract with the buyer's Peach ID", async () => {
    const { buyerHalf, keys } = await setup();
    const message = getEscrowV4BuyerReleaseMessage({
      contractId,
      buyerId,
      sellerId,
      releaseAddress,
      buyerPublicNonce: buyerHalf.musigPublicNonce,
      releaseSighash: hex(sighashOf(buyerHalf.escrowV4ReleaseTx, keys)),
    });
    expect(
      ecc.verify(
        crypto.sha256(Buffer.from(message)),
        Buffer.from(buyerId, "hex"),
        Buffer.from(buyerHalf.releaseAddressContractSignature, "hex"),
      ),
    ).toBe(true);
  });

  it("aggregates the buyer's and the seller's halves into a valid key path signature", async () => {
    const { keys, buyerHalf, withRelease } = await setup();
    const tx = Transaction.fromHex(buyerHalf.escrowV4ReleaseTx);

    const { musigPartialSignature } = sellerSigns(withRelease);

    const escrow = getEscrowV4(keys);
    const msg = tx.hashForWitnessV1(
      0,
      [escrow.output],
      [funding.amounts[0]],
      Transaction.SIGHASH_DEFAULT,
    );
    const sessionKey = musig.startSigningSession(
      musig.nonceAgg([
        Buffer.from(buyerHalf.musigPublicNonce, "hex"),
        Buffer.from(withRelease.escrowV4.sellerPublicNonce, "hex"),
      ]),
      msg,
      escrow.publicKeys,
      escrow.tweak,
    );
    const signature = musig.signAgg(
      [
        Buffer.from(buyerHalf.musigPartialSignature, "hex"),
        Buffer.from(musigPartialSignature, "hex"),
      ],
      sessionKey,
    );
    expect(ecc.verifySchnorr(msg, escrow.output.subarray(2), signature)).toBe(
      true,
    );

    // the exact same release again is a retry and fine
    expect(sellerSigns(withRelease).musigPartialSignature).toBe(
      musigPartialSignature,
    );
  });

  it("signs nothing but the release it builds itself", async () => {
    const { withRelease } = await setup();
    const other = Transaction.fromHex(withRelease.escrowV4.release.releaseTx);
    other.outs[0].value -= 1;
    const locktime = Transaction.fromHex(
      withRelease.escrowV4.release.releaseTx,
    );
    locktime.locktime = 1;
    for (const tx of [other, locktime]) {
      expect(() =>
        sellerSigns(withReleaseFields(withRelease, { releaseTx: tx.toHex() })),
      ).toThrow("INVALID_RELEASE");
    }
  });

  it("refuses a release address the buyer didn't bind to this contract", async () => {
    const { withRelease, buyerHalf, keys } = await setup();
    const forOtherContract = signAsBuyer({
      contractId: "1-3",
      buyerPublicNonce: buyerHalf.musigPublicNonce,
      releaseSighash: hex(sighashOf(buyerHalf.escrowV4ReleaseTx, keys)),
    });
    expect(() =>
      sellerSigns(
        withReleaseFields(withRelease, {
          releaseAddressContractSignature: forOtherContract,
        }),
      ),
    ).toThrow("INVALID_RELEASE_ADDRESS_SIGNATURE");
    // another address is another release already
    expect(() =>
      sellerSigns({ ...withRelease, releaseAddress: returnAddress }),
    ).toThrow("INVALID_RELEASE");
  });

  // each setup has a new seller nonce, so nothing is recorded yet: the phone
  // may have been reinstalled
  it("refuses a buyer nonce the buyer didn't sign, with nothing recorded", async () => {
    const { withRelease } = await setup();
    expect(() =>
      sellerSigns(
        withReleaseFields(withRelease, { buyerPublicNonce: otherBuyerNonce() }),
      ),
    ).toThrow("INVALID_RELEASE_ADDRESS_SIGNATURE");
  });

  it("refuses the same release with a second buyer nonce, even one the buyer signed", async () => {
    const { withRelease, buyerHalf, keys } = await setup();
    sellerSigns(withRelease);

    const buyerPublicNonce = otherBuyerNonce();
    const second = withReleaseFields(withRelease, {
      buyerPublicNonce,
      releaseAddressContractSignature: signAsBuyer({
        buyerPublicNonce,
        releaseSighash: hex(sighashOf(buyerHalf.escrowV4ReleaseTx, keys)),
      }),
    });
    expect(() => sellerSigns(second)).toThrow("NONCE_ALREADY_USED");
    // the honest retry still works
    expect(() => sellerSigns(withRelease)).not.toThrow();
  });

  it("refuses a release the buyer didn't sign, even a consistent one", async () => {
    const { withRelease, contract } = await setup();
    // what a server can rewrite together: the fee, or the funding output
    for (const [changed, changedFunding] of [
      [{ buyerFee: 0.03 }, funding],
      [{}, { ...funding, vouts: [0] }],
      [{}, { ...funding, amounts: [99999] }],
    ] as [{ buyerFee?: number }, typeof funding][]) {
      const { escrowV4ReleaseTx } = createEscrowV4BuyerRelease({
        contract: { ...contract, ...changed },
        wallet: buyer,
        funding: changedFunding,
        releaseAddress,
      });
      expect(() =>
        createEscrowV4SellerSignature({
          contract: {
            ...withReleaseFields(withRelease, { releaseTx: escrowV4ReleaseTx }),
            ...changed,
          },
          wallet: seller,
          leafPublicKey: sellerLeaf.publicKey,
          rootWallet: root,
          funding: changedFunding,
        }),
      ).toThrow("INVALID_RELEASE_ADDRESS_SIGNATURE");
    }
  });

  it("refuses a Peach fee above the cap, for both traders", async () => {
    const { contract, withRelease } = await setup();
    const buyerRelease = (buyerFee: number) =>
      createEscrowV4BuyerRelease({
        contract: { ...contract, buyerFee },
        wallet: buyer,
        funding,
        releaseAddress,
      });
    expect(() => buyerRelease(MAX_PEACH_FEE)).not.toThrow();
    expect(() => buyerRelease(MAX_PEACH_FEE + 0.001)).toThrow(
      "INVALID_RELEASE",
    );
    expect(() =>
      sellerSigns({ ...withRelease, buyerFee: MAX_PEACH_FEE + 0.001 }),
    ).toThrow("INVALID_RELEASE");
  });

  it("tells the buyer about a Peach fee above the cap before they pay", async () => {
    const { contract } = await setup();
    const verified = (buyerFee: number) =>
      isEscrowV4Verified(
        {
          ...contract,
          buyerFee,
          escrowVersion: 4,
          buyOffer69Id: 1,
        } as unknown as Parameters<typeof isEscrowV4Verified>[0],
        "buyer",
      );
    expect(verified(MAX_PEACH_FEE)).toBe(true);
    expect(verified(MAX_PEACH_FEE + 0.001)).toBe(false);
  });

  it("refuses a secret nonce it didn't seal itself", async () => {
    const { withRelease } = await setup();
    const sealed = withRelease.escrowV4.release.sellerSecretNonceSealed;
    expect(() =>
      sellerSigns(
        withReleaseFields(withRelease, {
          sellerSecretNonceSealed: `${sealed.slice(0, -1)}${sealed.endsWith("0") ? "1" : "0"}`,
        }),
      ),
    ).toThrow("INVALID_SEALED_NONCE");
  });

  it("refuses escrow data that is not what the seller signed", async () => {
    const { contract } = await setup();
    for (const changed of [
      { releaseFeeRate: RELEASE_FEE_RATE + 1 },
      { peachFeeAddress: returnAddress },
      { returnAddress: peachFeeAddress },
      { sellerLeafPublicKey: buyer.publicKey.toString("hex") },
    ]) {
      const tampered = {
        ...contract,
        escrowV4: { ...contract.escrowV4, ...changed },
      };
      expect(() => verifyEscrowV4(tampered, "buyer", buyerKeys)).toThrow(
        "INVALID_SELLER_DATA_SIGNATURE",
      );
      expect(() =>
        createEscrowV4BuyerRelease({
          contract: tampered,
          wallet: buyer,
          funding,
          releaseAddress,
        }),
      ).toThrow("INVALID_SELLER_DATA_SIGNATURE");
    }
  });

  it("refuses a release fee rate above the cap, even one the seller signed", async () => {
    const { contract } = await setup();
    const signedWithRate = (releaseFeeRate: number) => ({
      ...contract,
      escrowV4: {
        ...contract.escrowV4,
        releaseFeeRate,
        sellerDataSignature: signAsSeller(
          getEscrowV4SellerDataMessage({
            contractId,
            buyerId,
            sellerPublicKey: contract.escrowV4.sellerPublicKey,
            sellerLeafPublicKey: contract.escrowV4.sellerLeafPublicKey,
            sellerPublicNonce: contract.escrowV4.sellerPublicNonce,
            releaseFeeRate,
            returnAddress,
            peachFeeAddress,
          }),
        ),
      },
    });
    const buyerRelease = (releaseFeeRate: number) =>
      createEscrowV4BuyerRelease({
        contract: signedWithRate(releaseFeeRate),
        wallet: buyer,
        funding,
        releaseAddress,
      });

    expect(() => buyerRelease(MAX_RELEASE_FEE_RATE + 1)).toThrow(
      "INVALID_RELEASE",
    );
    expect(() => buyerRelease(MAX_RELEASE_FEE_RATE)).not.toThrow();
  });

  /** a contract the server built around another seller leaf key, with a
   * matching address and even signed with the seller's Peach ID */
  const withLeafKey = (
    contract: Awaited<ReturnType<typeof setup>>["contract"],
    leafKey: Buffer,
  ) => {
    const escrowV4 = {
      ...contract.escrowV4,
      sellerLeafPublicKey: leafKey.toString("hex"),
    };
    return {
      ...contract,
      escrow: getEscrowV4(escrowV4).address,
      escrowV4: {
        ...escrowV4,
        sellerDataSignature: signAsSeller(
          getEscrowV4SellerDataMessage({ contractId, buyerId, ...escrowV4 }),
        ),
      },
    };
  };

  it("has the seller check the leaf key too, not only the MuSig2 key", async () => {
    const { contract } = await setup();
    expect(() => verifyEscrowV4(contract, "seller", sellerKeys)).not.toThrow();

    const servers = root.derivePath("m/9'");
    expect(() =>
      verifyEscrowV4(
        withLeafKey(contract, servers.publicKey),
        "seller",
        sellerKeys,
      ),
    ).toThrow("ESCROW_KEY_MISMATCH");
  });

  it("refuses a leaf key that is also a MuSig2 key", async () => {
    const { contract } = await setup();
    const flipParity = (key: Buffer) =>
      Buffer.concat([Buffer.from([key[0] === 2 ? 3 : 2]), key.subarray(1)]);
    for (const key of [
      seller.publicKey,
      flipParity(seller.publicKey),
      buyer.publicKey,
      flipParity(buyer.publicKey),
    ]) {
      expect(() =>
        verifyEscrowV4(withLeafKey(contract, key), "buyer", buyerKeys),
      ).toThrow("INVALID_ESCROW_V4");
      expect(() =>
        verifyEscrowV4(withLeafKey(contract, key), "seller", {
          publicKey: seller.publicKey,
          leafPublicKey: key,
        }),
      ).toThrow("INVALID_ESCROW_V4");
    }
  });

  it("gives the seller two hardened keys per Buy Offer, and the buyer one", () => {
    const contract = { buyOffer69Id: 1 } as Parameters<
      typeof getOwnEscrowV4Wallet
    >[0];
    const own = (role: "buyer" | "seller") => [
      getOwnEscrowV4Wallet(contract, role).publicKey,
      getOwnEscrowV4LeafWallet(contract, role).publicKey,
    ];
    expect(own("seller")).toEqual([
      root.derivePath("m/84'/1'/0'/55'/6'/1'").publicKey,
      root.derivePath("m/84'/1'/0'/55'/8'/1'").publicKey,
    ]);
    expect(own("buyer")).toEqual([buyer.publicKey, buyer.publicKey]);
  });

  it("refuses to sign before the seller sent the escrow data", async () => {
    const { contract } = await setup();
    expect(() =>
      verifyEscrowV4(
        {
          ...contract,
          escrowV4: { ...contract.escrowV4, sellerDataSubmitted: false },
        },
        "buyer",
        buyerKeys,
      ),
    ).toThrow("ESCROW_NOT_CREATED");
  });
});

describe("getCappedFeeRate", () => {
  it("uses the estimate, rounded up, between 1 and the cap", () => {
    expect(getCappedFeeRate(12.3)).toBe(13);
    expect(getCappedFeeRate(0.2)).toBe(1);
    expect(getCappedFeeRate(MAX_RELEASE_FEE_RATE)).toBe(MAX_RELEASE_FEE_RATE);
    expect(getCappedFeeRate(5000)).toBe(MAX_RELEASE_FEE_RATE);
  });
});
