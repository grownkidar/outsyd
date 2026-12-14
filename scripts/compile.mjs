import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import solc from 'solc';

export function compileTicket() {
  const source = 'OutsydTicket.sol';
  const input = {
    language: 'Solidity',
    sources: { [source]: { content: readFileSync('contracts/' + source, 'utf8') } },
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
  };
  const dependencies = resolve('node_modules') + sep;
  const output = JSON.parse(solc.compile(JSON.stringify(input), { import: (name) => {
    const path = resolve(dependencies, name);
    if (!path.startsWith(dependencies)) return { error: 'Invalid import path' };
    try { return { contents: readFileSync(path, 'utf8') }; }
    catch { return { error: 'Missing import ' + name }; }
  }}));
  const errors = output.errors?.filter((item) => item.severity === 'error') ?? [];
  if (errors.length) throw new Error(errors.map((item) => item.formattedMessage).join('\n'));
  return output.contracts[source].OutsydTicket;
}
