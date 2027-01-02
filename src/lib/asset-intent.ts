// Recognise a narrowly formatted company suffix only on an explicitly kept
// brand. Neither public searches nor arbitrary evidence inherit this exception.
export function dottedTradingName(value:unknown):value is string {
  return typeof value==="string"&&/^\p{Lu}[\p{L}\p{N}]{1,35}\.(?:Co|Ltd|Inc)$/u.test(value.trim());
}
