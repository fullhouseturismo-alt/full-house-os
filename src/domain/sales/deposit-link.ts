// ¿El link de la seña todavía sirve? El del vendedor IA vale los 15 minutos en que la unidad queda
// guardada, y se anula si se mandó otro después. El que manda una persona vale lo que la cotización.
export function depositLinkActive(
  q: {
    created_by_type: string;
    payment_link: string | null;
    payment_link_expires_at: string | null;
  },
  now: Date = new Date(),
): boolean {
  if (q.created_by_type !== "ai") return true;
  return (
    !!q.payment_link &&
    !!q.payment_link_expires_at &&
    Date.parse(q.payment_link_expires_at) > now.getTime()
  );
}
