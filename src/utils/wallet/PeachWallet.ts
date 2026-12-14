import {
  DocumentDirectoryPath,
  exists,
  mkdir,
  moveFile,
  unlink,
} from "@dr.pogodin/react-native-fs";
import { NETWORK } from "@env";
import type {
  AddressInfo,
  PersisterInterface,
  Psbt,
  TxBuilderInterface,
  UpdateInterface,
  WalletInterface,
} from "bdk-rn";
import {
  BumpFeeTxBuilder,
  KeychainKind,
  LoadWithPersistError_Tags,
  Persister,
  Txid,
  Wallet,
} from "bdk-rn";
import { BIP32Interface } from "bip32";
import { payments } from "bitcoinjs-lib";
import { sign } from "bitcoinjs-message";
import { Platform } from "react-native";
import { offerKeys } from "../../hooks/query/useOfferDetail";
import { getSummariesForWalletQuery } from "../../hooks/query/useOfferSummaries";
import { queryClient } from "../../queryClient";
import { waitForHydration } from "../../store/waitForHydration";
import { error } from "../log/error";
import { info } from "../log/info";
import { parseError } from "../parseError";
import { callWhenInternet } from "../web/callWhenInternet";
import {
  AddressIndex,
  BlockChainNames,
  bdkNetwork,
  bytesToHex,
  canonicalTxToWalletTx,
  transactionToInner,
  type WalletTx,
} from "./bdkShim";
import {
  buildBlockchainConfig,
  isElectrumClient,
  type BlockchainClient,
} from "./buildBlockchainConfig";
import { handleTransactionError } from "./error/handleTransactionError";
import { getDescriptorsBySeedphrase } from "./getDescriptorsBySeedphrase";
import { network } from "./getNetwork";
import { getUTXOAddress } from "./getUTXOAddress";
import { labelAddressByTransaction } from "./labelAddressByTransaction";
import { mapTransactionToOffer } from "./mapTransactionToOffer";
import { NodeConfig, useNodeConfigState } from "./nodeConfigStore";
import { ensureNymProxy, stopNymProxy } from "./nym/ensureNymProxy";
import { isMixnetAllowedNode } from "./nym/isMixnetAllowedNode";
import { BuildTxParams, buildTransaction } from "./transaction";
import { transactionHasBeenMappedToOffers } from "./transactionHasBeenMappedToOffers";
import { useWalletSyncStore } from "./walletSyncStore";
import { useWalletState } from "./walletStore";

const MIN_VERSION_FOR_SQLITE = 16;
const DEFAULT_STOP_GAP = BigInt(25);
const DEFAULT_BATCH_SIZE = BigInt(25);
const DEFAULT_PARALLEL_REQUESTS = BigInt(10);
const RESYNC_MAX_AGE_MS = 30 * 60 * 1000;
/** How often the full scan publishes its address count to the UI. */
const SCAN_PROGRESS_INTERVAL_MS = 100;

function getDbPaths(network: string, nodeType: BlockChainNames) {
  const useMemory =
    Platform.OS === "ios" &&
    parseInt(Platform.Version as string, 10) < MIN_VERSION_FOR_SQLITE;
  const legacyName = `peach-${network}${nodeType}`;
  const walletDir = `${DocumentDirectoryPath}/wallet`;
  return {
    useMemory,
    walletDir,
    legacyPath: `${DocumentDirectoryPath}/${legacyName}`,
    oldSqlitePath: `${DocumentDirectoryPath}/${legacyName}.sqlite`,
    sqlitePath: `${walletDir}/${legacyName}.sqlite`,
  };
}

const getErrorTag = (e: unknown) =>
  typeof e === "object" && e !== null && "tag" in e
    ? String((e as { tag: unknown }).tag)
    : undefined;

async function deleteWalletDb(sqlitePath: string) {
  for (const path of [
    sqlitePath,
    `${sqlitePath}-journal`,
    `${sqlitePath}-wal`,
    `${sqlitePath}-shm`,
  ]) {
    if (await exists(path)) await unlink(path);
  }
}

async function migrateFromPreV1(
  wallet: WalletInterface,
  persister: PersisterInterface,
  legacyPath: string | undefined,
): Promise<boolean> {
  if (!legacyPath) return false;
  try {
    if (!(await exists(legacyPath))) return false;
  } catch {
    return false;
  }

  let legacyPersister: PersisterInterface;
  try {
    legacyPersister = Persister.newSqlite(legacyPath);
  } catch {
    return false;
  }

  let keychains;
  try {
    keychains = legacyPersister.getPreV1WalletKeychains();
  } catch {
    return false;
  }
  if (!keychains?.length) return false;

  for (const kc of keychains) {
    if (wallet.descriptorChecksum(kc.keychain) !== kc.checksum) {
      throw new Error(`pre-v1 migration: checksum mismatch on ${kc.keychain}`);
    }
  }

  for (const kc of keychains) {
    wallet.revealAddressesTo(kc.keychain, kc.lastDerivationIndex);
  }
  await wallet.persistAsync(persister);
  return true;
}

export class PeachWallet {
  initialized: boolean;

  seedphrase: string | undefined;

  sqlitePath?: string;

  syncInProgress: Promise<void> | undefined;

  balance: number;

  transactions: WalletTx[];

  wallet: WalletInterface | undefined;

  persister: PersisterInterface | undefined;

  client: BlockchainClient | undefined;

  gapLimit: number = 25;

  hasScanned: boolean = false;

  /** Timestamp (ms) of the last successful sync of any type, undefined if never synced this session. */
  lastSyncedAt?: number;

  /**
   * Whether the in-memory wallet state may be stale and should be resynced
   * before being relied on (e.g. before funding an escrow). Starts `true` at
   * app startup, is set back to `false` on every successful sync, and is set to
   * `true` whenever we broadcast a transaction directly to a node.
   */
  potentiallyNeedsResync: boolean = true;

  lastUnusedAddress?: Omit<AddressInfo, "address"> & { address: string };
  lastUnusedAddressInternal?: Omit<AddressInfo, "address"> & {
    address: string;
  };

  nodeType?: BlockChainNames;

  jsWallet: BIP32Interface;

  /**
   * Tail of the initWallet calls, which run one after another (see
   * initWallet). Static because a new PeachWallet (e.g. after restoring an
   * account) can start loading while an older one still has the same SQLite
   * file open.
   */
  private static initQueue: Promise<void> = Promise.resolve();

  /** Counts setBlockchain calls, so only the latest one installs its client. */
  private setBlockchainCalls = 0;

  constructor({ wallet }: { wallet: BIP32Interface }) {
    this.jsWallet = wallet;
    this.balance = 0;
    this.transactions = [];
    this.initialized = false;
    this.syncInProgress = undefined;
    this.seedphrase = undefined;
  }

  /**
   * Loading and creating the wallet are async (off the JS thread), so two
   * overlapping calls would open the same SQLite file twice and could race on
   * the reset path below (one deleting the file while the other reads it). Run
   * them one after another instead. Later calls still run: callers like
   * NodeSetup re-init on purpose to pick up a new node.
   */
  initWallet(seedphrase = this.seedphrase): Promise<void> {
    const run = PeachWallet.initQueue
      .catch(() => undefined)
      .then(() => this.initWalletNow(seedphrase));
    PeachWallet.initQueue = run;
    return run;
  }

  private async initWalletNow(seedphrase?: string): Promise<void> {
    await waitForHydration(useWalletState);
    this.transactions = useWalletState.getState().transactions;
    this.balance = useWalletState.getState().balance;
    this.hasScanned = useWalletState.getState().hasScanned;

    return new Promise((resolve, reject) =>
      callWhenInternet(async () => {
        info("PeachWallet - initWallet - start");

        try {
          const { externalDescriptor, internalDescriptor } =
            getDescriptorsBySeedphrase({
              seedphrase,
              network: NETWORK,
            });

          await this.setBlockchain(useNodeConfigState.getState());

          const nodeType = this.nodeType || BlockChainNames.Esplora;
          const {
            useMemory,
            walletDir,
            legacyPath,
            oldSqlitePath,
            sqlitePath,
          } = getDbPaths(NETWORK, nodeType);
          this.sqlitePath = useMemory ? undefined : sqlitePath;

          if (!useMemory) {
            try {
              await mkdir(walletDir, {
                NSURLIsExcludedFromBackupKey: true,
              });
              if (
                (await exists(oldSqlitePath)) &&
                !(await exists(sqlitePath))
              ) {
                await moveFile(oldSqlitePath, sqlitePath);
                info("PeachWallet - initWallet - migrated db to walletDir");
              }
            } catch (e) {
              error(
                "PeachWallet - initWallet - walletDir setup failed",
                parseError(e),
              );
            }
          }

          // Loading and creating the wallet read and write the database off
          // the JS thread (loadAsync / createAsync), so this can run while the
          // PIN keypad is up without freezing it. Opening the persister is
          // sync but only opens the file.
          info("PeachWallet - initWallet - createPersister");
          this.persister = useMemory
            ? Persister.newInMemory()
            : Persister.newSqlite(sqlitePath);

          info("PeachWallet - initWallet - createWallet");
          try {
            this.wallet = await Wallet.loadAsync(
              externalDescriptor,
              internalDescriptor,
              this.persister,
            );
          } catch (loadError) {
            const tag = getErrorTag(loadError);
            if (tag !== LoadWithPersistError_Tags.CouldNotLoad) {
              error(
                "PeachWallet - initWallet - Wallet.loadAsync failed",
                tag,
                parseError(loadError),
              );
            }
            if (tag === LoadWithPersistError_Tags.InvalidChangeSet) {
              // The DB holds a wallet for different descriptors (e.g. left over
              // from an account that was created but never stored, before the
              // user created/restored another one). `new Wallet` would refuse
              // it with DataAlreadyExists, bricking the wallet until reinstall.
              // The DB is only a chain cache, so start fresh and rescan.
              // Release the native SQLite connection before removing the file.
              if (this.persister instanceof Persister)
                this.persister.uniffiDestroy();
              await deleteWalletDb(sqlitePath);
              this.persister = Persister.newSqlite(sqlitePath);
              info("PeachWallet - initWallet - reset mismatching wallet db");
            } else if (tag !== LoadWithPersistError_Tags.CouldNotLoad) {
              // Persist / unknown errors (e.g. transient I/O): don't wipe data.
              throw loadError;
            }
            this.wallet = await Wallet.createAsync(
              externalDescriptor,
              internalDescriptor,
              bdkNetwork(NETWORK),
              this.persister,
            );
            this.hasScanned = false;
            useWalletState.getState().setHasScanned(false);

            if (!useMemory) {
              try {
                await migrateFromPreV1(this.wallet, this.persister, legacyPath);
              } catch (e) {
                error("PeachWallet - pre-v1 migration failed", parseError(e));
              }
            }
          }

          info("PeachWallet - initWallet - createdWallet");

          this.initialized = true;

          info("PeachWallet - initWallet - loaded");
          return resolve();
        } catch (e) {
          error("PeachWallet - initWallet - error", parseError(e));
          return reject(new Error("GENERAL_ERROR"));
        }
      }),
    );
  }

  async loadWallet(seedphrase?: string) {
    this.seedphrase = seedphrase;
    info("PeachWallet - loadWallet - start");
    await waitForHydration(useNodeConfigState);

    this.initWallet(seedphrase).then(() => {
      info("PeachWallet - loadWallet - finished");
    });
  }

  async setBlockchain(nodeConfig: NodeConfig) {
    info("PeachWallet - setBlockchain - start");
    // The mixnet is only usable with an Esplora node (others use ports public
    // exit policies block). For an allowed node, resolve the local SOCKS5
    // endpoint (or throw if it was requested but failed — never silently fall
    // back to a direct, deanonymized connection). For a disallowed node, make
    // sure any running client is torn down.
    const call = ++this.setBlockchainCalls;
    let proxy;
    if (isMixnetAllowedNode(nodeConfig)) {
      proxy = await ensureNymProxy();
    } else {
      await stopNymProxy();
    }
    // Connecting an Electrum client takes a network round trip now that it is
    // async, so calls can overlap (e.g. NodeSetup saving a node while
    // initWallet re-runs this). Only the latest call installs its client.
    const built = await buildBlockchainConfig(nodeConfig, proxy);
    if (call !== this.setBlockchainCalls) {
      info("PeachWallet - setBlockchain - superseded by a newer call");
      return;
    }
    this.client = built.client;
    this.nodeType = built.type;
    this.gapLimit = built.gapLimit;
  }

  syncWallet(revealedSpksOnly = false) {
    if (this.syncInProgress) return this.syncInProgress;

    const run = async () => {
      try {
        await new Promise<void>((resolve) => callWhenInternet(() => resolve()));

        if (!this.wallet || !this.client || !this.persister)
          throw new Error("WALLET_NOT_READY");

        info("PeachWallet - syncWallet - start");

        const wallet = this.wallet;
        const client = this.client;
        const persister = this.persister;

        const now = BigInt(Math.floor(Date.now() / 1000));

        let update: UpdateInterface;
        if (revealedSpksOnly) {
          // Faster, partial sync: only checks already-revealed scripts and does
          // not discover new addresses via the gap limit. Sufficient when we
          // just need an up-to-date UTXO set / balance (e.g. funding escrow).
          // No scan-progress reporting here: this path has no progress UI.
          info("PeachWallet - syncWallet - revealed spks sync start");
          const syncRequest = wallet.startSyncWithRevealedSpksAt(now).build();
          update = isElectrumClient(client)
            ? await client.sync(syncRequest, DEFAULT_BATCH_SIZE, false)
            : await client.sync(syncRequest, DEFAULT_PARALLEL_REQUESTS);
        } else {
          const gapLimit =
            useNodeConfigState.getState().gapLimit ?? this.gapLimit;
          this.gapLimit = gapLimit;
          info(`PeachWallet - syncWallet - full scan start (gap=${gapLimit})`);
          useWalletSyncStore.getState().setExternalScanProgress(0);
          let externalScanned = 0;
          let internalScanned = 0;
          // The scan calls inspect once per address, and each store update
          // re-renders the wallet screen synchronously, so publishing every
          // call blocked the JS thread for most of the scan. Publish the
          // counts at most once per interval instead.
          let progressTimer: ReturnType<typeof setTimeout> | undefined;
          const publishScanProgress = () => {
            progressTimer = undefined;
            const syncStore = useWalletSyncStore.getState();
            syncStore.setExternalScanProgress(externalScanned);
            if (internalScanned > 0) {
              syncStore.setInternalScanProgress(internalScanned);
            }
          };
          const fullScanRequest = wallet
            .startFullScanAt(now)
            .inspectSpksForAllKeychains({
              inspect: (keychain) => {
                if (keychain === KeychainKind.Internal) internalScanned += 1;
                else externalScanned += 1;
                progressTimer ??= setTimeout(
                  publishScanProgress,
                  SCAN_PROGRESS_INTERVAL_MS,
                );
              },
            })
            .build();
          try {
            update = isElectrumClient(client)
              ? await client.fullScan(
                  fullScanRequest,
                  BigInt(gapLimit),
                  DEFAULT_BATCH_SIZE,
                  false,
                )
              : await client.fullScan(
                  fullScanRequest,
                  BigInt(gapLimit),
                  DEFAULT_PARALLEL_REQUESTS,
                );
          } finally {
            // the progress is reset once the sync ends: a late publish would
            // bring it back
            clearTimeout(progressTimer);
          }
        }
        const applyStart = Date.now();
        wallet.applyUpdate(update);
        info(
          `PeachWallet - syncWallet - applyUpdate took ${Date.now() - applyStart}ms`,
        );
        await wallet.persistAsync(persister);
        if (!this.hasScanned) {
          this.hasScanned = true;
          useWalletState.getState().setHasScanned(true);
        }

        const balance = wallet.balance();
        this.balance = Number(balance.total.toSat());
        useWalletState.getState().setBalance(this.balance);

        const mapStart = Date.now();
        const canonicals = wallet.transactions();
        info(`PeachWallet - syncWallet - found ${canonicals.length} txs`);
        this.transactions = canonicals
          .map((canonical) => {
            try {
              const sr = wallet.sentAndReceived(canonical.transaction);
              let fee: bigint | undefined;
              try {
                fee = wallet.calculateFee(canonical.transaction).toSat();
              } catch {
                fee = undefined;
              }
              return canonicalTxToWalletTx(
                canonical,
                sr.sent.toSat(),
                sr.received.toSat(),
                fee,
              );
            } catch (e) {
              error("PeachWallet - syncWallet - tx map failed", parseError(e));
              return undefined;
            }
          })
          .filter((tx): tx is WalletTx => tx !== undefined);
        info(
          `PeachWallet - syncWallet - mapping ${canonicals.length} txs took ${Date.now() - mapStart}ms`,
        );
        useWalletState.getState().setTransactions(this.transactions);

        const { offers, contracts } = await queryClient.fetchQuery({
          queryKey: offerKeys.summariesForWallet(),
          queryFn: getSummariesForWalletQuery,
        });
        this.transactions
          .filter((tx) => !transactionHasBeenMappedToOffers(tx))
          .forEach(mapTransactionToOffer({ offers, contracts }));
        this.transactions
          .filter(transactionHasBeenMappedToOffers)
          .forEach(labelAddressByTransaction);

        this.lastUnusedAddress = undefined;
        this.lastUnusedAddressInternal = undefined;
        this.lastSyncedAt = Date.now();
        this.potentiallyNeedsResync = false;
        info("PeachWallet - syncWallet - synced");
      } catch (e) {
        error(parseError(e));
        throw new Error(parseError(e));
      } finally {
        this.syncInProgress = undefined;
        useWalletSyncStore.getState().resetScanProgress();
      }
    };

    this.syncInProgress = run();
    return this.syncInProgress;
  }

  /**
   * Whether the wallet should be synced before its state is relied on: either it
   * was explicitly flagged as potentially stale (e.g. after a broadcast or at
   * startup) or its last successful sync is older than {@link RESYNC_MAX_AGE_MS}.
   */
  shouldResync(maxAgeMs = RESYNC_MAX_AGE_MS) {
    return (
      this.potentiallyNeedsResync ||
      this.lastSyncedAt === undefined ||
      Date.now() - this.lastSyncedAt > maxAgeMs
    );
  }

  getAddress(
    index: AddressIndex | number = AddressIndex.New,
    keychain: "internal" | "external" = "external",
    reveal: boolean = false,
  ) {
    if (!this.wallet) throw Error("WALLET_NOT_READY");
    info("Getting address at index ", index);

    const kind =
      keychain === "external" ? KeychainKind.External : KeychainKind.Internal;
    const addressInfo = this.resolveAddress(kind, index, reveal);

    // Not awaited, so getAddress stays sync for its many callers. If the write
    // fails, the revealed index stays staged and the next persist writes it.
    if (this.persister) {
      this.wallet.persistAsync(this.persister).catch((e) => {
        error("PeachWallet - getAddress - persist failed", parseError(e));
      });
    }
    return addressInfo;
  }

  private resolveAddress(
    keychain: KeychainKind,
    index: AddressIndex | number,
    reveal: boolean,
  ) {
    if (!this.wallet) throw Error("WALLET_NOT_READY");
    const shouldReveal = reveal && keychain === KeychainKind.External;
    const commitIndex = (target: number) => {
      if (!shouldReveal || !this.wallet) return;
      this.wallet.revealAddressesTo(keychain, target);
      this.wallet.markUsed(keychain, target);
      useWalletState.getState().markExternalIndexUsed(target);
    };
    if (typeof index === "number") {
      if (index < 0) throw new Error("INVALID_ADDRESS_INDEX");
      commitIndex(index);
      const addressInfo = this.wallet.peekAddress(keychain, index);
      return {
        index: addressInfo.index,
        keychain: addressInfo.keychain,
        address: addressInfo.address.toString(),
      };
    }
    if (index === AddressIndex.LastUnused) {
      const nextIndex = this.wallet.nextDerivationIndex(keychain);
      commitIndex(nextIndex);
      const addressInfo = this.wallet.peekAddress(keychain, nextIndex);
      return {
        index: addressInfo.index,
        keychain: addressInfo.keychain,
        address: addressInfo.address.toString(),
      };
    }
    const addressInfo = this.wallet.revealNextAddress(keychain);
    if (shouldReveal) {
      this.wallet.markUsed(keychain, addressInfo.index);
      useWalletState.getState().markExternalIndexUsed(addressInfo.index);
    }
    return {
      index: addressInfo.index,
      keychain: addressInfo.keychain,
      address: addressInfo.address.toString(),
    };
  }

  async getAddressByIndex(index: number) {
    const address = this.getAddress(index);

    return {
      index,
      used: this.isAddressUsed(index),
      address: address.address,
    };
  }

  private isAddressUsed(index: number): boolean {
    if (!this.wallet) return false;

    if (useWalletState.getState().externalUsedIndices.includes(index)) {
      return true;
    }

    const targetScript = bytesToHex(
      this.wallet
        .peekAddress(KeychainKind.External, index)
        .address.scriptPubkey()
        .toBytes(),
    );

    return this.wallet.transactions().some((canonical) =>
      canonical.transaction.output().some((out) => {
        try {
          return bytesToHex(out.scriptPubkey.toBytes()) === targetScript;
        } catch {
          return false;
        }
      }),
    );
  }

  async getLastUnusedAddressInternal() {
    if (!this.lastUnusedAddressInternal) {
      this.lastUnusedAddressInternal = this.getInternalAddress(
        AddressIndex.LastUnused,
      );
    }
    return this.lastUnusedAddressInternal;
  }

  async getLastUnusedAddress() {
    if (!this.lastUnusedAddress) {
      this.lastUnusedAddress = this.getAddress(AddressIndex.LastUnused);
    }
    return this.lastUnusedAddress;
  }

  getInternalAddress(index: AddressIndex | number = AddressIndex.New) {
    return this.getAddress(index, "internal");
  }

  async getAddressUTXO(address: string) {
    if (!this.wallet) throw Error("WALLET_NOT_READY");

    const utxos = this.wallet.listUnspent();
    const getAddr = getUTXOAddress(bdkNetwork(NETWORK));
    return utxos.filter((utxo) => getAddr(utxo) === address);
  }

  /**
   * @description any transaction, ours or not, as the app's own node has it.
   * Throws when the node can't be reached or doesn't have it.
   */
  async fetchTransactionHex(txId: string) {
    if (!this.client) throw Error("WALLET_NOT_READY");
    const txid = Txid.fromString(txId);
    const tx = isElectrumClient(this.client)
      ? this.client.fetchTx(txid)
      : this.client.getTx(txid);
    if (!tx) throw Error("TRANSACTION_NOT_FOUND");
    return bytesToHex(tx.serialize());
  }

  async buildFinishedTransaction(buildParams: BuildTxParams) {
    if (!this.wallet || !this.client) throw Error("WALLET_NOT_READY");
    info("PeachWallet - buildFinishedTransaction - start");

    const transaction = await buildTransaction(buildParams);

    return this.finishTransaction(transaction);
  }

  async finishTransaction(
    transaction: TxBuilderInterface | BumpFeeTxBuilder,
  ): Promise<Psbt> {
    if (!this.wallet || !this.client) throw Error("WALLET_NOT_READY");
    info("PeachWallet - finishTransaction - start");
    try {
      return transaction.finish(this.wallet) as Psbt;
    } catch (e) {
      throw handleTransactionError(e);
    }
  }

  async signAndBroadcastPSBT(psbt: Psbt) {
    if (!this.wallet || !this.client) throw Error("WALLET_NOT_READY");
    info("PeachWallet - signAndBroadcastPSBT - start");
    try {
      this.wallet.sign(psbt, undefined);
      info("PeachWallet - signAndBroadcastPSBT - signed");

      const tx = psbt.extractTx();
      if (isElectrumClient(this.client)) {
        await this.client.transactionBroadcast(tx);
      } else {
        await this.client.broadcast(tx);
      }
      info("PeachWallet - signAndBroadcastPSBT - broadcasted");

      // The broadcast changes our UTXO set, so any cached wallet state is now
      // potentially stale until the next successful sync clears this flag.
      this.potentiallyNeedsResync = true;

      this.syncWallet().catch((e) => {
        error(parseError(e));
      });

      info("PeachWallet - signAndBroadcastPSBT - end");

      return psbt;
    } catch (e) {
      // A failed broadcast leaves our cached state uncertain (e.g. the node
      // rejected it because some inputs were already spent), so force a resync
      // before this wallet's state is relied on again.
      this.potentiallyNeedsResync = true;
      throw handleTransactionError(e);
    }
  }

  signMessage(message: string, index: number) {
    const keyPair = this.jsWallet.derivePath(
      `m/84'/${NETWORK === "bitcoin" ? "0" : "1"}'/0'/0/${index}`,
    );
    if (!keyPair.privateKey) throw Error("Private key not found");
    return sign(message, keyPair.privateKey, true).toString("base64");
  }

  // Derives the external address at the given index directly from the JS
  // (BIP32) wallet, independent of the BDK wallet. Used as a fallback when the
  // BDK wallet fails to resolve an address. Mirrors the derivation path used by
  // signMessage so the derived address matches its signature.
  getAddressFromJsWallet(index: number) {
    const keyPair = this.jsWallet.derivePath(
      `m/84'/${NETWORK === "bitcoin" ? "0" : "1"}'/0'/0/${index}`,
    );
    const { address } = payments.p2wpkh({
      pubkey: keyPair.publicKey,
      network,
    });
    if (!address) throw Error("Could not derive address from JS wallet");
    return address;
  }

  walletTxFromSignedPsbt(signedPsbt: Psbt): WalletTx {
    if (!this.wallet) throw Error("WALLET_NOT_READY");
    const tx = signedPsbt.extractTx();
    const inner = transactionToInner(tx);
    const sr = this.wallet.sentAndReceived(tx);
    let fee: number | undefined;
    try {
      fee = Number(signedPsbt.fee());
    } catch {
      fee = undefined;
    }
    return {
      txid: inner.id,
      sent: Number(sr.sent.toSat()),
      received: Number(sr.received.toSat()),
      fee,
      transaction: inner,
    };
  }
}
