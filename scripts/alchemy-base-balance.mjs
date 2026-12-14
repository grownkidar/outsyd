import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { formatEther } from 'viem';

const address = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';

async function main() {
  function readKey(file) {
    try {
      return parseEnv(readFileSync(new URL(file, import.meta.url), 'utf8')).ALCHEMY_API_KEY?.trim();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const key = readKey('../.env.local') || readKey('../.env');
  if (!key) throw new Error('Set ALCHEMY_API_KEY in the project’s .env.local or .env file.');

  const response = await fetch(`https://base-mainnet.g.alchemy.com/v2/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [address, 'latest'] }),
    signal: AbortSignal.timeout(15000),
  }).catch(cause => {
    const detail = cause.cause?.code ?? cause.name;
    throw new Error(`Could not reach Alchemy Base Mainnet (${detail}).`);
  });
  if (!response.ok) throw new Error(`Alchemy returned HTTP ${response.status}.`);

  const { error, result } = await response.json().catch(() => {
    throw new Error('Alchemy returned an invalid JSON response.');
  });
  if (error) throw new Error(`Alchemy returned JSON-RPC error ${Number.isInteger(error.code) ? error.code : 'with no code'}.`);
  if (typeof result !== 'string' || !/^0x[0-9a-f]+$/i.test(result)) {
    throw new Error('Alchemy did not return a valid balance.');
  }
  console.log(`vitalik.eth on Base Mainnet: ${formatEther(BigInt(result))} ETH`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
