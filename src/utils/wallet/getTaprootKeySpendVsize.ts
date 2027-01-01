/** version + locktime + input and output counts, plus the segwit marker and flag */
const TX_OVERHEAD_VBYTES = 10 + 2 / 4;
/** outpoint + empty scriptSig + sequence, plus a 1 item witness with the signature */
const INPUT_VBYTES = 41 + 66 / 4;
/** value + script length, before the script itself */
const OUTPUT_BASE_VBYTES = 9;

/**
 * @description virtual size of a transaction spending only single-sig taproot
 * escrows by key path. Known before signing: the signature is always 64 bytes
 * (SIGHASH_DEFAULT).
 */
export const getTaprootKeySpendVsize = (
  inputCount: number,
  outputs: { script: Uint8Array }[],
) =>
  Math.ceil(
    TX_OVERHEAD_VBYTES +
      inputCount * INPUT_VBYTES +
      outputs.reduce(
        (total, { script }) => total + OUTPUT_BASE_VBYTES + script.length,
        0,
      ),
  );
