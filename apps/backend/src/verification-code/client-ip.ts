/** Client IP after the ECS load balancer hop. Do not read a raw X-Forwarded-For from the browser. */
export function clientIp(req: { ip?: string; socket?: { remoteAddress?: string } }): string | null {
  const value = String(req.ip || req.socket?.remoteAddress || '').trim();
  return value || null;
}
