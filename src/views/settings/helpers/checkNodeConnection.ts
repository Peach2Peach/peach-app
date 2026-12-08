import { ElectrumClient } from "bdk-rn";
import { info } from "../../../utils/log/info";
import { parseError } from "../../../utils/parseError";
import { BlockChainNames } from "../../../utils/wallet/bdkShim";
import { addProtocol } from "../../../utils/web/addProtocol";

const resolveUrl = (url: string, defaultScheme: string) =>
  url.includes("://") ? url : addProtocol(url, defaultScheme);

const ESPLORA_TIMEOUT_MS = 10000;

// Only async calls here: the check runs while the user waits on a popup, and
// the synchronous client methods (ElectrumClient.ping, EsploraClient.getHeight)
// block the JS thread for the whole request, which against an unreachable
// host means the OS's TCP timeout (over a minute).
const checkElectrumConnection = async (address: string, ssl: boolean) => {
  try {
    info("Checking electrum connection...");
    const TIMEOUT_SECONDS = 3;
    const RETRY_ATTEMPTS = 1;
    const client = await ElectrumClient.connect(
      resolveUrl(address, ssl ? "ssl" : "tcp"),
      undefined,
      TIMEOUT_SECONDS,
      RETRY_ATTEMPTS,
      true,
    );
    // Proves the server speaks Electrum. An HTTPS Esplora server also accepts
    // the TLS connection above, so this is the call that tells them apart.
    await client.blockHeadersSubscribe();
    return { result: BlockChainNames.Electrum };
  } catch (e) {
    info("electrum connection failed");
    return { error: parseError(e) };
  }
};
const checkEsploraConnection = async (address: string, ssl: boolean) => {
  try {
    info("Checking esplora connection...");
    // The same request EsploraClient.getHeight makes, via fetch.
    const baseUrl = resolveUrl(address, ssl ? "https" : "http").replace(
      /\/+$/u,
      "",
    );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ESPLORA_TIMEOUT_MS);
    try {
      const response = await fetch(`${baseUrl}/blocks/tip/height`, {
        signal: controller.signal,
      });
      const height = Number(await response.text());
      if (!response.ok || !Number.isInteger(height)) {
        throw new Error(`Unexpected response (HTTP ${response.status})`);
      }
    } finally {
      clearTimeout(timer);
    }
    return { result: BlockChainNames.Esplora };
  } catch (e) {
    info("esplora connection failed");
    return { error: parseError(e) };
  }
};
const connectionChecks = [checkElectrumConnection, checkEsploraConnection];
export const checkNodeConnection = async (address: string, ssl = false) => {
  const errors: unknown[] = [];
  for (const connectionCheck of connectionChecks) {
    // eslint-disable-next-line no-await-in-loop
    const { result, error } = await connectionCheck(address, ssl);
    if (result) return { result };
    errors.push(error);
  }
  return { error: errors.join("\n\n") };
};
