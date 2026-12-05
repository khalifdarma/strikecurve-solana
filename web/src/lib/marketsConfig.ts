export interface BinaryMarketConfig {
  name: string;
  asset: 'SOL' | 'BTC' | 'ETH';
  strike: number;
  marketId: number;
  marketPda: string;
  initialPriceBps: number;
}

export interface GroupLegConfig {
  index: number;
  label: string;
  pda: string;
  marketId: number;
  kind: 'below' | 'band' | 'above';
  strikeLow?: number;
  strikeHigh?: number;
}

export const STRIKECURVE_CONFIG = {
  cluster: 'devnet' as const,
  rpcUrl: 'https://api.devnet.solana.com',
  programId: 'GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y',
  usdcMint: '3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ',
  builderPubkey: 'GAC49ewnhFayV8GbUajEuy3XSQs7nchJgxDmr8nTQjYj',
  durationSecs: 14 * 86400,
  multiOutcomeGroup: {
    name: 'SOL Price Band Dec 19',
    asset: 'SOL' as const,
    lowStrike: 52,
    highStrike: 62,
    groupId: 209524245098910,
    groupPda: 'GYHUREXPUe4qc1wsXQxsHQrhrUv2fw4bDMjxXEKkDrH3',
    legs: [
      {
        index: 0,
        label: 'SOL below $52',
        pda: 'HejiTDoo8Y3oJ6X62DByrYD8QfbFLjYKwiqLGcq9vKQz',
        marketId: 8958937708395,
        kind: 'below',
        strikeLow: 52,
      },
      {
        index: 1,
        label: 'SOL $52 to $62',
        pda: 'BgNcWuPqfs7ntUe5971kP194zf2dmTybscor6AYLENa8',
        marketId: 13911778014769,
        kind: 'band',
        strikeLow: 52,
        strikeHigh: 62,
      },
      {
        index: 2,
        label: 'SOL above $62',
        pda: 'GuEdeJUWiGEXyhgU4aGhuHFNfxmpxHSaxbgxiKViS4pk',
        marketId: 16609508540416,
        kind: 'above',
        strikeHigh: 62,
      },
    ] as GroupLegConfig[],
  },
  binaryMarkets: [
    {
      name: 'SOL above $60 by Dec 19?',
      asset: 'SOL',
      strike: 60,
      marketId: 11777695037374,
      marketPda: 'GVH8DbLkfGq2Nf3mxnEMu7t58cJMSkrrHKmisWS8pWAf',
      initialPriceBps: 3768,
    },
    {
      name: 'BTC above $48,000 by Dec 19?',
      asset: 'BTC',
      strike: 48000,
      marketId: 242877651294233,
      marketPda: 'BCc3vrY1tFbfSxVCfwcBvymFPysJEtgoYhLVm5JkBvjB',
      initialPriceBps: 3538,
    },
    {
      name: 'ETH above $1,500 by Dec 19?',
      asset: 'ETH',
      strike: 1500,
      marketId: 251319877221911,
      marketPda: 'E1eJC4ANMPBfE8VLzqYJ8Wq3J6WabtftX2Tw3jpBefSr',
      initialPriceBps: 3549,
    },
  ] as BinaryMarketConfig[],
};
