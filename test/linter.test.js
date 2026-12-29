import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  lint,
  lintInvoices,
  parseCsvRecords,
  csvToInvoices,
  isIsoDate,
  toNumber,
  formatReport,
  RULES,
} from '../src/linter.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(root, 'bin', 'invoice-lint.js');
const example = (name) => join(root, 'examples', name);

function baseInvoice(overrides = {}) {
  return {
    invoice_number: 'INV-1',
    issue_date: '2026-03-01',
    due_date: '2026-03-31',
    currency: 'USD',
    seller: { name: 'Seller Co', tax_id: 'EIN 12-3456789', address: '1 Main St' },
    buyer: { name: 'Buyer Co', address: '2 Oak Ave' },
    payment_terms: 'Net 30',
    line_items: [{ description: 'Service', quantity: 2, unit_price: 50, line_total: 100 }],
    subtotal: 100,
    tax: 8,
    discount: 0,
    total: 108,
    ...overrides,
  };
}

const rulesOf = (result, severity) =>
  result.issues.filter((issue) => !severity || issue.severity === severity).map((issue) => issue.rule);

function run(args, options = {}) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', cwd: root, ...options });
}

// ---------------------------------------------------------------------------
// Rule catalog and clean input
// ---------------------------------------------------------------------------

test('rule catalog lists INV-000 through INV-007', () => {
  assert.deepEqual(Object.keys(RULES), ['INV-000', 'INV-001', 'INV-002', 'INV-003', 'INV-004', 'INV-005', 'INV-006', 'INV-007']);
  assert.equal(RULES['INV-007'].severity, 'warning');
});

test('a complete invoice passes with no issues', () => {
  const result = lintInvoices(baseInvoice());
  assert.equal(result.passed, true);
  assert.equal(result.status, 'pass');
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.summary, { invoices: 1, passed: 1, failed: 0, errors: 0, warnings: 0 });
});

test('the valid example file passes', () => {
  const result = lint(readFileSync(example('valid-invoices.json'), 'utf8'), { filename: 'valid-invoices.json' });
  assert.equal(result.passed, true);
  assert.equal(result.summary.invoices, 3);
  assert.equal(result.issues.length, 0);
});

test('flat dotted keys are accepted in JSON', () => {
  const invoice = baseInvoice();
  delete invoice.seller;
  delete invoice.buyer;
  invoice['seller.name'] = 'Seller Co';
  invoice['seller.tax_id'] = 'EIN 1';
  invoice['buyer.name'] = 'Buyer Co';
  invoice['buyer.address'] = '2 Oak Ave';
  const result = lintInvoices(invoice);
  assert.equal(result.issues.length, 0);
});

test('an object with an invoices array is treated as a batch', () => {
  const result = lintInvoices({ invoices: [baseInvoice(), baseInvoice({ invoice_number: 'INV-2' })] });
  assert.equal(result.summary.invoices, 2);
  assert.equal(result.passed, true);
});

// ---------------------------------------------------------------------------
// INV-000 input problems
// ---------------------------------------------------------------------------

test('INV-000: malformed JSON is reported as a file error', () => {
  const result = lint('{ "invoice_number": ', { filename: 'bad.json' });
  assert.equal(result.passed, false);
  assert.equal(result.issues[0].rule, 'INV-000');
  assert.equal(result.format, 'json');
});

test('INV-000: a JSON scalar is not an invoice', () => {
  const result = lint('42', { format: 'json' });
  assert.equal(result.issues[0].rule, 'INV-000');
});

test('INV-000: non-object entries in an array are reported', () => {
  const result = lintInvoices([baseInvoice(), 'oops']);
  assert.ok(result.issues.some((issue) => issue.rule === 'INV-000' && issue.invoice_index === 1));
});

test('INV-000: empty input reports that no invoices were found', () => {
  const result = lint('[]', { format: 'json' });
  assert.equal(result.passed, false);
  assert.match(result.issues[0].message, /No invoices/);
});

test('INV-000: unclosed CSV quote is reported', () => {
  const result = lint('invoice_number,total\n"INV-1,10\n', { format: 'csv' });
  assert.equal(result.issues[0].rule, 'INV-000');
  assert.match(result.issues[0].message, /Unclosed/);
});

test('INV-000: CSV rows with the wrong column count are reported', () => {
  const result = lint('invoice_number,total\nINV-1,10,extra\n', { format: 'csv' });
  assert.ok(result.issues.some((issue) => issue.rule === 'INV-000' && issue.row === 2));
});

// ---------------------------------------------------------------------------
// INV-001 required fields
// ---------------------------------------------------------------------------

for (const field of ['invoice_number', 'issue_date', 'currency', 'seller.name', 'buyer.name', 'total']) {
  test(`INV-001: missing ${field} is an error`, () => {
    const invoice = baseInvoice();
    const parts = field.split('.');
    if (parts.length === 2) delete invoice[parts[0]][parts[1]];
    else delete invoice[field];
    if (field === 'total') {
      delete invoice.subtotal;
      delete invoice.line_items;
    }
    const result = lintInvoices(invoice);
    const hit = result.issues.find((issue) => issue.rule === 'INV-001' && issue.field === field);
    assert.ok(hit, `expected INV-001 for ${field}`);
    assert.equal(hit.severity, 'error');
    assert.equal(result.passed, false);
  });
}

test('INV-001: blank strings count as missing', () => {
  const result = lintInvoices(baseInvoice({ invoice_number: '   ' }));
  assert.ok(rulesOf(result, 'error').includes('INV-001'));
});

test('INV-001: location points at the invoice and field', () => {
  const invoice = baseInvoice();
  delete invoice.buyer.name;
  const [issue] = lintInvoices([baseInvoice({ invoice_number: 'A' }), invoice]).issues;
  assert.equal(issue.location, 'invoice[1] · buyer.name');
  assert.ok(issue.hint.length > 0);
});

// ---------------------------------------------------------------------------
// INV-002 dates
// ---------------------------------------------------------------------------

test('isIsoDate accepts real dates and rejects impossible ones', () => {
  assert.equal(isIsoDate('2026-03-31'), true);
  assert.equal(isIsoDate('2024-02-29'), true);
  assert.equal(isIsoDate('2026-02-29'), false);
  assert.equal(isIsoDate('2000-02-29'), true);
  assert.equal(isIsoDate('1900-02-29'), false);
  assert.equal(isIsoDate('2026-13-01'), false);
  assert.equal(isIsoDate('2026-04-31'), false);
  assert.equal(isIsoDate('2026-00-10'), false);
  assert.equal(isIsoDate('2026-3-1'), false);
  assert.equal(isIsoDate('03/01/2026'), false);
  assert.equal(isIsoDate(20260301), false);
});

test('INV-002: invalid issue_date and due_date are errors', () => {
  const result = lintInvoices(baseInvoice({ issue_date: '2026-02-30', due_date: 'tomorrow' }));
  const fields = result.issues.filter((issue) => issue.rule === 'INV-002').map((issue) => issue.field);
  assert.deepEqual(fields.sort(), ['due_date', 'issue_date']);
});

test('INV-002: due_date before issue_date is an error', () => {
  const result = lintInvoices(baseInvoice({ issue_date: '2026-03-15', due_date: '2026-03-01' }));
  const hit = result.issues.find((issue) => issue.rule === 'INV-002');
  assert.ok(hit);
  assert.match(hit.message, /earlier than/);
});

test('INV-002: due_date equal to issue_date is allowed, and a missing due_date is fine', () => {
  assert.equal(lintInvoices(baseInvoice({ due_date: '2026-03-01' })).passed, true);
  const invoice = baseInvoice();
  delete invoice.due_date;
  assert.equal(lintInvoices(invoice).passed, true);
});

// ---------------------------------------------------------------------------
// INV-003 currency
// ---------------------------------------------------------------------------

test('INV-003: lowercase, wrong length, and unknown codes are errors', () => {
  for (const currency of ['usd', 'US', 'USDD', 'US Dollars', 'XYZ', '$']) {
    const result = lintInvoices(baseInvoice({ currency }));
    assert.ok(rulesOf(result, 'error').includes('INV-003'), `expected INV-003 for ${currency}`);
  }
});

test('INV-003: common uppercase codes pass', () => {
  for (const currency of ['USD', 'EUR', 'GBP', 'MXN', 'CAD', 'JPY']) {
    const result = lintInvoices(baseInvoice({ currency }));
    assert.ok(!rulesOf(result).includes('INV-003'), `did not expect INV-003 for ${currency}`);
  }
});

test('INV-003: numeric currency is an error', () => {
  assert.ok(rulesOf(lintInvoices(baseInvoice({ currency: 840 }))).includes('INV-003'));
});

// ---------------------------------------------------------------------------
// INV-004 line math
// ---------------------------------------------------------------------------

test('INV-004: line total mismatch is an error with the expected value in the hint', () => {
  const invoice = baseInvoice({
    line_items: [{ description: 'x', quantity: 6, unit_price: 12.5, line_total: 70 }],
    subtotal: 70,
    tax: 0,
    total: 70,
  });
  const hit = lintInvoices(invoice).issues.find((issue) => issue.rule === 'INV-004');
  assert.ok(hit);
  assert.equal(hit.field, 'line_items[0].line_total');
  assert.match(hit.hint, /75\.00/);
});

test('INV-004: rounding tolerance accepts half-cent rounding', () => {
  const cases = [
    { quantity: 3, unit_price: 0.335, line_total: 1.01 },
    { quantity: 3, unit_price: 0.335, line_total: 1.0 },
    { quantity: 1, unit_price: 19.99, line_total: 19.99 },
    { quantity: 0.1, unit_price: 0.2, line_total: 0.02 },
    { quantity: 7, unit_price: 1.005, line_total: 7.04 },
  ];
  for (const item of cases) {
    const invoice = baseInvoice({ line_items: [item], subtotal: item.line_total, tax: 0, total: item.line_total });
    const result = lintInvoices(invoice);
    assert.ok(!rulesOf(result).includes('INV-004'), `unexpected INV-004 for ${JSON.stringify(item)}: ${JSON.stringify(result.issues)}`);
  }
});

test('INV-004: a difference larger than one cent is an error', () => {
  const item = { quantity: 3, unit_price: 0.335, line_total: 1.03 };
  const result = lintInvoices(baseInvoice({ line_items: [item], subtotal: 1.03, tax: 0, total: 1.03 }));
  assert.ok(rulesOf(result).includes('INV-004'));
});

test('INV-004: zero-decimal currencies use whole-unit rounding', () => {
  const ok = baseInvoice({ currency: 'JPY', line_items: [{ quantity: 3, unit_price: 333.5, line_total: 1001 }], subtotal: 1001, tax: 0, total: 1001 });
  assert.ok(!rulesOf(lintInvoices(ok)).includes('INV-004'));
  const bad = baseInvoice({ currency: 'JPY', line_items: [{ quantity: 3, unit_price: 333.5, line_total: 1003 }], subtotal: 1003, tax: 0, total: 1003 });
  assert.ok(rulesOf(lintInvoices(bad)).includes('INV-004'));
});

test('INV-004: missing and non-numeric line values are errors', () => {
  const missing = lintInvoices(baseInvoice({ line_items: [{ description: 'x', unit_price: 5, line_total: 5 }] }));
  assert.ok(missing.issues.some((issue) => issue.rule === 'INV-004' && issue.field === 'line_items[0].quantity'));
  const text = lintInvoices(baseInvoice({ line_items: [{ quantity: 1, unit_price: 'eighty', line_total: 80 }] }));
  assert.ok(text.issues.some((issue) => issue.rule === 'INV-004' && /non-numeric unit_price/.test(issue.message)));
});

test('INV-004: qty alias and numeric strings are accepted', () => {
  const result = lintInvoices(baseInvoice({ line_items: [{ qty: '2', unit_price: '50.00', line_total: '100.00' }] }));
  assert.equal(result.issues.length, 0);
});

test('INV-004: line_items that is not a list is an error', () => {
  assert.ok(rulesOf(lintInvoices(baseInvoice({ line_items: { quantity: 1 } }))).includes('INV-004'));
});

// ---------------------------------------------------------------------------
// INV-005 totals
// ---------------------------------------------------------------------------

test('INV-005: subtotal + tax - discount must equal total', () => {
  const result = lintInvoices(baseInvoice({ subtotal: 100, tax: 8, discount: 10, total: 108 }));
  const hit = result.issues.find((issue) => issue.rule === 'INV-005' && issue.field === 'total');
  assert.ok(hit);
  assert.match(hit.hint, /98\.00/);
});

test('INV-005: discount is applied correctly when the total matches', () => {
  const result = lintInvoices(baseInvoice({ subtotal: 100, tax: 8, discount: 10, total: 98 }));
  assert.equal(result.issues.length, 0);
});

test('INV-005: missing tax and discount count as zero', () => {
  const invoice = baseInvoice({ total: 100 });
  delete invoice.tax;
  delete invoice.discount;
  assert.equal(lintInvoices(invoice).issues.length, 0);
});

test('INV-005: line totals must add up to subtotal', () => {
  const invoice = baseInvoice({
    line_items: [
      { quantity: 1, unit_price: 40, line_total: 40 },
      { quantity: 1, unit_price: 60, line_total: 60 },
    ],
    subtotal: 90,
    tax: 0,
    total: 90,
  });
  const hit = lintInvoices(invoice).issues.find((issue) => issue.rule === 'INV-005');
  assert.ok(hit);
  assert.equal(hit.field, 'subtotal');
});

test('INV-005: subtotal is derived from line items when missing', () => {
  const invoice = baseInvoice({ tax: 8, total: 100 });
  delete invoice.subtotal;
  const hit = lintInvoices(invoice).issues.find((issue) => issue.rule === 'INV-005');
  assert.ok(hit);
  assert.match(hit.message, /108\.00/);
});

test('INV-005: one cent of rounding across lines is tolerated', () => {
  const invoice = baseInvoice({
    line_items: [
      { quantity: 1, unit_price: 10.004, line_total: 10.0 },
      { quantity: 1, unit_price: 10.004, line_total: 10.0 },
    ],
    subtotal: 20.01,
    tax: 0,
    total: 20.01,
  });
  assert.ok(!rulesOf(lintInvoices(invoice)).includes('INV-005'));
});

test('INV-005: non-numeric total is an error', () => {
  const result = lintInvoices(baseInvoice({ total: '108 USD' }));
  assert.ok(result.issues.some((issue) => issue.rule === 'INV-005' && issue.field === 'total'));
});

test('INV-005: missing subtotal without lines is a warning', () => {
  const invoice = baseInvoice();
  delete invoice.subtotal;
  delete invoice.line_items;
  const result = lintInvoices(invoice);
  const hit = result.issues.find((issue) => issue.rule === 'INV-005');
  assert.equal(hit.severity, 'warning');
  assert.equal(result.passed, true);
});

test('toNumber parses plain numbers and unambiguous thousands separators', () => {
  assert.equal(toNumber('12.50'), 12.5);
  assert.equal(toNumber('1,234.50'), 1234.5);
  assert.equal(toNumber('-3'), -3);
  assert.equal(toNumber(''), null);
  assert.ok(Number.isNaN(toNumber('12,50')));
  assert.ok(Number.isNaN(toNumber('abc')));
  assert.ok(Number.isNaN(toNumber('1e3')));
});

// ---------------------------------------------------------------------------
// INV-006 duplicates
// ---------------------------------------------------------------------------

test('INV-006: duplicate invoice numbers are flagged on the later invoice', () => {
  const result = lintInvoices([baseInvoice(), baseInvoice({ invoice_number: 'INV-2' }), baseInvoice()]);
  const hits = result.issues.filter((issue) => issue.rule === 'INV-006');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].invoice_index, 2);
  assert.match(hits[0].message, /invoice 1/);
});

test('INV-006: surrounding whitespace does not hide a duplicate', () => {
  const result = lintInvoices([baseInvoice(), baseInvoice({ invoice_number: ' INV-1 ' })]);
  assert.ok(rulesOf(result).includes('INV-006'));
});

// ---------------------------------------------------------------------------
// INV-007 readiness warnings
// ---------------------------------------------------------------------------

test('INV-007: missing seller tax ID, buyer address, and payment terms are warnings', () => {
  const invoice = baseInvoice({ seller: { name: 'Seller Co' }, buyer: { name: 'Buyer Co' } });
  delete invoice.payment_terms;
  const result = lintInvoices(invoice);
  const fields = result.issues.filter((issue) => issue.rule === 'INV-007').map((issue) => issue.field).sort();
  assert.deepEqual(fields, ['buyer.address', 'payment_terms', 'seller.tax_id']);
  assert.ok(result.issues.every((issue) => issue.severity === 'warning'));
  assert.equal(result.passed, true);
});

test('INV-007: seller VAT or EIN fields satisfy the tax ID check', () => {
  for (const key of ['vat_id', 'vat', 'ein']) {
    const result = lintInvoices(baseInvoice({ seller: { name: 'Seller Co', [key]: 'X1' } }));
    assert.ok(!result.issues.some((issue) => issue.field === 'seller.tax_id'), key);
  }
});

test('INV-007: zero or negative quantities and negative totals are warnings', () => {
  const invoice = baseInvoice({
    line_items: [
      { quantity: 0, unit_price: 5, line_total: 0 },
      { quantity: -1, unit_price: 5, line_total: -5 },
    ],
    subtotal: -5,
    tax: 0,
    total: -5,
  });
  const result = lintInvoices(invoice);
  const messages = result.issues.filter((issue) => issue.rule === 'INV-007').map((issue) => issue.message).join('\n');
  assert.match(messages, /zero quantity/);
  assert.match(messages, /negative quantity/);
  assert.match(messages, /negative line_total/);
  assert.match(messages, /total is -5\.00, which is negative/);
});

test('strict mode fails on warnings', () => {
  const invoice = baseInvoice();
  delete invoice.payment_terms;
  assert.equal(lintInvoices(invoice).passed, true);
  const strict = lintInvoices(invoice, { strict: true });
  assert.equal(strict.passed, false);
  assert.equal(strict.summary.failed, 1);
});

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

test('CSV parser handles quotes, escaped quotes, commas, and embedded newlines', () => {
  const records = parseCsvRecords('\uFEFFa,b,c\r\n"x,y","he said ""hi""","line1\nline2"\r\n1,2,3\n');
  assert.deepEqual(records[0].cells, ['a', 'b', 'c']);
  assert.deepEqual(records[1], { row: 2, cells: ['x,y', 'he said "hi"', 'line1\nline2'] });
  assert.deepEqual(records[2], { row: 4, cells: ['1', '2', '3'] });
});

test('CSV parser keeps empty trailing fields', () => {
  const records = parseCsvRecords('a,b,c\n1,,\n');
  assert.deepEqual(records[1].cells, ['1', '', '']);
});

test('CSV rows are grouped into invoices by invoice_number', () => {
  const { invoices } = csvToInvoices(readFileSync(example('sample-invoices.csv'), 'utf8'));
  assert.equal(invoices.length, 3);
  assert.equal(invoices[0].line_items.length, 2);
  assert.equal(invoices[0].__row, 2);
  assert.equal(invoices[1].line_items[1].description, 'Receipt scanning "rush" service');
});

test('the sample CSV reports line math, subtotal, total, and readiness issues with row locations', () => {
  const result = lint(readFileSync(example('sample-invoices.csv'), 'utf8'), { filename: 'sample-invoices.csv' });
  assert.equal(result.format, 'csv');
  assert.equal(result.passed, false);
  assert.equal(result.summary.invoices, 3);
  const line = result.issues.find((issue) => issue.rule === 'INV-004');
  assert.equal(line.row, 5);
  assert.equal(line.location, 'row 5 · line_items[1].line_total');
  assert.ok(result.issues.some((issue) => issue.rule === 'INV-005' && issue.field === 'subtotal' && issue.invoice === 'CSV-1002'));
  assert.ok(result.issues.some((issue) => issue.rule === 'INV-005' && issue.field === 'total' && issue.invoice === 'CSV-1003'));
  assert.ok(result.issues.some((issue) => issue.rule === 'INV-007' && issue.field === 'buyer.address'));
  assert.equal(result.invoices[0].status, 'pass');
});

test('CSV header aliases and dotted names are recognized', () => {
  const csv = 'Invoice No,Invoice Date,Currency,Seller Name,Buyer Name,Grand Total,Qty,Price,Line Total\nA-1,2026-01-05,USD,Seller,Buyer,20,2,10,20\n';
  const result = lint(csv, { format: 'csv' });
  assert.ok(!rulesOf(result).includes('INV-001'), JSON.stringify(result.issues));
  assert.equal(result.summary.errors, 0);
});

test('CSV rows without an invoice number stay separate invoices', () => {
  const csv = 'invoice_number,issue_date,currency,seller_name,buyer_name,total\n,2026-01-05,USD,S,B,10\n,2026-01-06,USD,S,B,10\n';
  const result = lint(csv, { format: 'csv' });
  assert.equal(result.summary.invoices, 2);
  assert.equal(result.issues.filter((issue) => issue.rule === 'INV-001').length, 2);
});

test('CSV conflicting header values within one invoice produce a warning', () => {
  const csv = [
    'invoice_number,issue_date,currency,seller_name,seller_tax_id,buyer_name,buyer_address,payment_terms,quantity,unit_price,line_total,subtotal,total',
    'A-1,2026-01-05,USD,S,T1,B,Addr,Net 30,1,10,10,20,20',
    'A-1,2026-01-05,EUR,S,T1,B,Addr,Net 30,1,10,10,20,20',
  ].join('\n');
  const result = lint(csv, { format: 'csv' });
  const hit = result.issues.find((issue) => /currency is "EUR"/.test(issue.message));
  assert.ok(hit);
  assert.equal(hit.row, 3);
  assert.equal(hit.severity, 'warning');
});

test('format is detected from content when there is no filename', () => {
  assert.equal(lint('invoice_number,total\nA,1').format, 'csv');
  assert.equal(lint('  [{"invoice_number":"A"}]').format, 'json');
});

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

test('human-readable report includes verdict, table, and rule breakdown', () => {
  const broken = lint(readFileSync(example('broken-invoices.json'), 'utf8'), { filename: 'broken.json' });
  const text = formatReport(broken);
  assert.match(text, /SEVERITY\s+RULE/);
  assert.match(text, /Rule breakdown/);
  assert.match(text, /FAIL/);
  assert.match(text, /Fix:/);
  assert.doesNotMatch(text, /\u001b/);

  const valid = formatReport(lint(readFileSync(example('valid-invoices.json'), 'utf8')));
  assert.match(valid, /PASS/);
});

test('every issue has a rule, severity, location, message, and hint', () => {
  const result = lint(readFileSync(example('broken-invoices.json'), 'utf8'), { filename: 'broken-invoices.json' });
  assert.ok(result.issues.length > 10);
  for (const issue of result.issues) {
    assert.ok(RULES[issue.rule]);
    assert.ok(['error', 'warning'].includes(issue.severity));
    assert.ok(issue.location);
    assert.ok(issue.message);
    assert.ok(issue.hint);
  }
  for (const rule of ['INV-001', 'INV-002', 'INV-003', 'INV-004', 'INV-005', 'INV-006', 'INV-007']) {
    assert.ok(result.issues.some((issue) => issue.rule === rule), `broken example should trigger ${rule}`);
  }
});

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

test('CLI exits 0 for the valid example', () => {
  const result = run(['examples/valid-invoices.json']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /PASS/);
});

test('CLI exits 1 for the broken example', () => {
  const result = run(['examples/broken-invoices.json']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL/);
  assert.match(result.stdout, /INV-006/);
});

test('CLI exits 1 for the sample CSV', () => {
  const result = run(['examples/sample-invoices.csv']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /row 5/);
});

test('CLI --json prints a parseable report', () => {
  const result = run(['examples/broken-invoices.json', '--json']);
  assert.equal(result.status, 1);
  const report = JSON.parse(result.stdout);
  assert.equal(report.tool, 'invoice-lint');
  assert.equal(report.passed, false);
  assert.ok(Array.isArray(report.issues));
  assert.ok(report.rules['INV-001']);
});

test('CLI --strict turns warnings into a failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'invoice-lint-'));
  const invoice = baseInvoice();
  delete invoice.payment_terms;
  const file = join(dir, 'warn.json');
  writeFileSync(file, JSON.stringify(invoice));
  assert.equal(run([file]).status, 0);
  const strict = run([file, '--strict']);
  assert.equal(strict.status, 1);
  assert.match(strict.stdout, /strict mode/);
});

test('CLI exits 2 when no file is given', () => {
  const result = run([]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /no input file/);
});

test('CLI exits 2 for a missing file', () => {
  const result = run(['examples/does-not-exist.json']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /file not found/);
});

test('CLI exits 2 for unknown options and multiple files', () => {
  assert.equal(run(['examples/valid-invoices.json', '--bogus']).status, 2);
  assert.equal(run(['examples/valid-invoices.json', 'examples/broken-invoices.json']).status, 2);
  assert.equal(run(['examples/valid-invoices.json', '--format', 'xml']).status, 2);
});

test('CLI --sarif reports the full rule catalog even when the file passes', () => {
  const result = run(['examples/valid-invoices.json', '--sarif']);
  assert.equal(result.status, 0, result.stderr);
  const { version, runs } = JSON.parse(result.stdout);
  assert.equal(version, '2.1.0');
  assert.equal(runs.length, 1);
  const { tool, results } = runs[0];
  assert.equal(tool.driver.name, 'invoice-lint');
  assert.deepEqual(results, []);
  assert.deepEqual(tool.driver.rules.map((rule) => rule.id), Object.keys(RULES));
  for (const rule of tool.driver.rules) {
    assert.equal(rule.shortDescription.text, RULES[rule.id].title);
    assert.equal(rule.fullDescription.text, RULES[rule.id].description);
  }
});

test('CLI --sarif preserves CSV locations, severities and hints', () => {
  const file = 'examples/sample-invoices.csv';
  const result = run([file, '--sarif']);
  assert.equal(result.status, 1, result.stderr);
  const { results } = JSON.parse(result.stdout).runs[0];
  const { issues } = lint(readFileSync(example('sample-invoices.csv'), 'utf8'), { filename: file });
  assert.equal(results.length, issues.length);
  for (const [i, issue] of issues.entries()) {
    const entry = results[i];
    assert.equal(entry.ruleId, issue.rule);
    assert.equal(entry.level, issue.severity);
    assert.ok(entry.message.text.includes(issue.message));
    assert.ok(entry.message.text.includes(issue.hint));
    const { physicalLocation, logicalLocations } = entry.locations[0];
    assert.equal(physicalLocation.artifactLocation.uri, file);
    assert.equal(physicalLocation.region.startLine, issue.row);
    assert.equal(logicalLocations[0].name, issue.field);
  }
});

test('CLI --sarif keeps JSON warnings as warnings even with --strict', () => {
  const input = JSON.stringify(baseInvoice({ payment_terms: '' }));
  const result = run(['-', '--sarif', '--strict'], { input });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(run(['-', '--sarif'], { input }).status, 0);
  const [warning] = JSON.parse(result.stdout).runs[0].results;
  assert.equal(warning.level, 'warning');
  const { physicalLocation, logicalLocations } = warning.locations[0];
  assert.equal(physicalLocation.artifactLocation.uri, 'stdin');
  assert.equal(physicalLocation.region, undefined);
  assert.equal(logicalLocations[0].name, 'payment_terms');
});

test('CLI --sarif treats braces in invoice values as literal text', () => {
  const input = JSON.stringify(baseInvoice({ currency: '{0}' }));
  const result = run(['-', '--sarif'], { input });
  assert.equal(result.status, 1, result.stderr);
  const [issue] = JSON.parse(result.stdout).runs[0].results;
  assert.equal(issue.ruleId, 'INV-003');
  assert.ok(issue.message.text.includes('{{0}}'));
});

test('CLI rejects simultaneous --json and --sarif before reading input', () => {
  const result = run(['-', '--sarif', '--json']);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /--json and --sarif/);
});

test('CLI exits 1 for malformed JSON', () => {
  const dir = mkdtempSync(join(tmpdir(), 'invoice-lint-'));
  const file = join(dir, 'bad.json');
  writeFileSync(file, '{ nope');
  const result = run([file]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /INV-000/);
});

test('CLI --help and --version exit 0', () => {
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  const version = run(['--version']);
  assert.equal(version.status, 0);
  assert.match(version.stdout, /^\d+\.\d+\.\d+/);
});

test('CLI reads from standard input with --format', () => {
  const result = run(['-', '--format', 'json'], { input: readFileSync(example('valid-invoices.json'), 'utf8') });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /stdin/);
});
