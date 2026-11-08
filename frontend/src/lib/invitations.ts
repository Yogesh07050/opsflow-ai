/** Accepts a pasted invitation link or a bare token and returns the token, or null. */
export function extractInvitationToken(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/\/invitations\/([A-Za-z0-9_-]+)/);
  if (match?.[1]) return match[1];
  return /^[A-Za-z0-9_-]{16,}$/.test(trimmed) ? trimmed : null;
}
