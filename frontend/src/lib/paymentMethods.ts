/** Real-world deposit channels for invoice payments (T-361). */

export const PAYMENT_METHODS = [
  { value: "cash_deposit", label: "Cash deposit" },
  { value: "bank_transfer", label: "Online bank transfer" },
  { value: "card", label: "Card payment" },
  { value: "cheque", label: "Cheque" },
  { value: "mobile_wallet", label: "Mobile wallet / UPI" },
  { value: "other", label: "Other" },
] as const;

export type PaymentMethodValue = (typeof PAYMENT_METHODS)[number]["value"];

/** Human label for a stored method value (tolerates legacy values). */
export function paymentMethodLabel(value: string | null | undefined): string {
  if (!value) return "—";
  const found = PAYMENT_METHODS.find((m) => m.value === value);
  if (found) return found.label;
  if (value === "bank") return "Online bank transfer";
  if (value === "cash") return "Cash deposit";
  return value.replace(/_/g, " ");
}
