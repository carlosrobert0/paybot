export interface SolanaPayLinkOpts {
  appBaseUrl: string;
  actionId: string;
  actionType: "approve" | "reject";
}

export function buildSolanaPayLink(opts: SolanaPayLinkOpts): string {
  const { appBaseUrl, actionId, actionType } = opts;
  const url = `${appBaseUrl}/api/sign/${actionType}/${actionId}`;
  return `solana:${url}`;
}

export function buildInteractiveSolanaPayLink(opts: SolanaPayLinkOpts): string {
  return buildSolanaPayLink(opts);
}

export function buildPhantomConnectUrl(opts: SolanaPayLinkOpts): string {
  const { appBaseUrl, actionId, actionType } = opts;
  return `${appBaseUrl}/sign/${actionType}/${actionId}`;
}
