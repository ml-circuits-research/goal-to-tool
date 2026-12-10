/** CLI: node quote-cli.mjs EQUIPMENT_ID EURO_CENTS WITHIN_BUDGET
 * stdout contains one English sentence pair. Exit 0 confirms formatting only.
 * Exit 2 means invalid arguments, with no effects. The CLI does not execute SOP.
 */
const [equipmentId, amount, within] = process.argv.slice(2);
if (process.argv.length !== 5 || !equipmentId || !/^\d+$/.test(amount) || !Number.isSafeInteger(Number(amount)) || !['true', 'false'].includes(within)) {
  process.stderr.write('Invalid quote arguments.\n');
  process.exitCode = 2;
} else {
  process.stdout.write(`The service estimate for ${equipmentId} is ${amount} euro-cents. ` +
    (within === 'true' ? 'The estimate is within the declared budget.' : 'The estimate exceeds the declared budget.') + '\n');
}
