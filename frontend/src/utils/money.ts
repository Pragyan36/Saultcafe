/** Display only. Every real total comes from the server. Same "$22.35" format as the original UI. */
export const money = (cents: number) => '$' + (cents / 100).toFixed(2);
