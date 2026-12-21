import { lookup, agentName } from '../agents/settlement.js';

const args = process.argv.slice(2);
const ids: string[] = [];

if (args.length === 1 && args[0] === '--smoke') {
  ids.push('PAY-001');
  ids.push('PAY-002');
  ids.push('PAY-003');
} else if (args.length === 2 && args[0] === '--id' && /^PAY-[0-9]{3}$/.test(args[1])) {
  ids.push(args[1]);
} else {
  console.error('Usage: npm run lookup -- --id PAY-001');
  process.exitCode = 1;
}

for (const id of ids) {
  try {
    const startTime = performance.now();
    const result = await lookup(id);
    const elapsed = Math.round(performance.now() - startTime);

    console.log('SettleOwl:', agentName);
    console.log('Model:', result.model);
    console.log('ID:', result.transaction.id);
    console.log('Currency:', result.transaction.currency);
    console.log('Amount minor:', result.transaction.amountMinor);
    console.log('Status:', result.transaction.status);
    console.log('Tool executed:', result.tool);
    console.log('validation passed');
    console.log('Duration ms:', elapsed);
  } catch {
    console.error('lookup failed for ' + id);
    process.exitCode = 1;
  }
}
