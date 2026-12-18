/** the server's MAX_MOVE_FEE_RATE, sat/vB. Keep it equal */
const MAX_MOVE_FEE_RATE = 10;
/** the server's MOVE_TX_VSIZE: a 1-input 1-output key path spend, vB. Keep
 * it equal */
const MOVE_TX_VSIZE = 111;
/** the highest move fee a non-VIP Sell Offer can have. We never fund or sign
 * for more */
export const MAX_MOVE_FEE = MAX_MOVE_FEE_RATE * MOVE_TX_VSIZE;

/** the move fee of a Sell Offer as we accept it: 0 for any offer but a
 * non-VIP one, never above MAX_MOVE_FEE */
export const getAcceptedMoveFee = (moveFee: unknown) =>
  typeof moveFee === "number" && Number.isInteger(moveFee) && moveFee > 0
    ? Math.min(moveFee, MAX_MOVE_FEE)
    : 0;
