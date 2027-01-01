// Synthetic tickets and a deliberately simple set of local sample workers.
// The worker sees a request and a sampling index, never an answer key.
export const tickets = [
  ["The refund has not arrived yet", "billing"],
  ["Export crashes on my laptop", "technical"],
  ["Please resend the invoice", "billing"],
  ["I see an error when I download the report", "technical"],
  ["My monthly charge appeared twice", "billing"],
  ["Can we reverse the payment for the add-on?", "billing"],
  ["It freezes each time I open a dashboard", "technical"],
  ["My company card was billed twice", "billing"],
  ["What should we do next?", "unclear"],
  ["Can someone contact me today?", "unclear"],
  ["Where can I review the invoice total?", "billing"],
  ["Saving the file returns an error", "technical"]
].map(([input, expected]) => ({ input, expected }));

export function ticketChoice(input: string, sample: number) {
  const more = sample === 2 || sample === 3 || sample === 5;
  if (/invoice|billing/i.test(input) || more && /refund|charge|payment|billed/i.test(input)) return "billing";
  if (/error|technical/i.test(input) || more && /crash|freeze/i.test(input)) return "technical";
  return "unclear";
}
