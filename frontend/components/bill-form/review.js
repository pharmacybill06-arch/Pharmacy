/**
 * Row-check rules for a scanned bill.
 *
 * Only rows the AI doubted (needsReview) get a check. Ticking the check, or editing
 * any field of the row, marks it seen (humanVerified). Checks never block saving;
 * unseen flagged rows only trigger one "Dekh liya?" prompt.
 */
export const isFlaggedPending = (item) =>
  item?.needsReview === true && item?.humanVerified !== true;
