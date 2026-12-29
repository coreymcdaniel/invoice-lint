# invoice-lint

A lightweight, zero-dependency checker for invoice **JSON** and **CSV** files. It catches missing required fields, tax and total math mistakes, duplicate invoice numbers, invalid dates and currencies, and basic e-invoice readiness gaps, then prints a clear pass/fail report.

**Live demo:** [coreymcdaniel.github.io/invoice-lint](https://coreymcdaniel.github.io/invoice-lint/)

The same validation engine runs in the command line and in the browser. It has no dependencies, makes no network requests, and never uploads invoice data.

## Why

Invoices exported from spreadsheets, billing scripts, or accounting tools often carry small mistakes: a line total that does not match quantity times price, a grand total that forgot the discount, a due date before the issue date, or the same invoice number used twice. Those mistakes cause rejected e-invoices, payment delays, and messy books. `invoice-lint` finds them before the invoice goes out.

## Features

- JSON input: a single invoice object, an array of invoices, or `{ "invoices": [ ... ] }`
- CSV input: one row per line item, grouped by `invoice_number`, read with a built-in RFC 4180 parser (quoted fields, escaped quotes, commas and line breaks inside quotes)
- Rule IDs, severity (`error` or `warning`), exact location (invoice index or CSV row, plus field), and a fix hint for every issue
- Human-readable table report or structured JSON report
- Exit codes that work in scripts
- Browser checker with drag and drop, file picker, paste, sample files, filters, and report download

## Command line

Requires Node.js 18 or newer.

```bash
git clone https://github.com/coreymcdaniel/invoice-lint.git
cd invoice-lint

node bin/invoice-lint.js examples/valid-invoices.json
node bin/invoice-lint.js examples/broken-invoices.json
node bin/invoice-lint.js examples/sample-invoices.csv
```

Usage:

```text
invoice-lint <file.json|file.csv> [--json | --sarif] [--strict]

  --json             Print the report as JSON
  --sarif            Print a SARIF 2.1.0 log for CI
  --strict           Treat warnings as failures
  --format <type>    Force json or csv (default: detect from extension or content)
  --no-color         Disable colored output
  -h, --help         Show help
  -v, --version      Show version
```

You can also read from standard input:

```bash
cat invoices.json | node bin/invoice-lint.js - --format json
```

For tools that read SARIF, redirect stdout to a file:

```bash
invoice-lint examples/sample-invoices.csv --sarif > report.sarif
```

Each result includes the rule ID, severity, message and fix hint. CSV rows and field paths are included when available. Choose either `--sarif` or `--json`, not both. The exit codes below apply to all output formats.

### Exit codes

| Code | Meaning |
| ---- | ------- |
| 0 | Pass: no errors (warnings are allowed unless `--strict` is set) |
| 1 | Fail: one or more errors, or warnings when `--strict` is set |
| 2 | Usage error, or the file could not be read |

### Example output

```text
invoice-lint: examples/sample-invoices.csv

SEVERITY  RULE     INVOICE   LOCATION                          MESSAGE
ERROR     INV-004  CSV-1002  row 5 · line_items[1].line_total  Line item 2: 1.00 x 25.00 = 25.000, but line_total is 20.00.
                                                                 Fix: Set line_total to 25.00, or correct the quantity or unit price.
...
FAIL  3 invoices checked, 1 passed, 2 failed · 3 errors, 3 warnings
```

## Rules

| Rule | Severity | Check |
| ---- | -------- | ----- |
| `INV-000` | Error | The file is readable JSON or CSV and contains at least one invoice. |
| `INV-001` | Error | Required header fields are present: `invoice_number`, `issue_date`, `currency`, `seller.name`, `buyer.name`, `total`. |
| `INV-002` | Error | `issue_date` and `due_date` are real ISO 8601 calendar dates (`YYYY-MM-DD`), and `due_date` is on or after `issue_date`. |
| `INV-003` | Error | `currency` is an active ISO 4217 alphabetic code in uppercase, such as `USD` or `EUR`. |
| `INV-004` | Error | For each line item, `quantity × unit_price` equals `line_total` within the rounding tolerance (half of one minor unit, so 0.005 for most currencies). |
| `INV-005` | Error | Line totals add up to `subtotal`, and `subtotal + tax − discount` equals `total`. Missing `tax` or `discount` counts as zero. A missing `subtotal` is calculated from the line items when they exist. |
| `INV-006` | Error | No `invoice_number` appears more than once in the file. |
| `INV-007` | Warning | E-invoice readiness: missing seller tax ID (VAT/EIN), missing buyer address, missing payment terms, and negative or zero quantities or totals. |

Warnings do not fail a run unless you use `--strict`.

## File formats

### JSON

```json
{
  "invoice_number": "INV-2026-001",
  "issue_date": "2026-03-02",
  "due_date": "2026-04-01",
  "currency": "USD",
  "seller": {
    "name": "Desert Sun Bookkeeping LLC",
    "tax_id": "EIN 12-3456789",
    "address": "100 W Washington St, Phoenix, AZ 85003, US"
  },
  "buyer": {
    "name": "Saguaro Community Garden",
    "address": "42 E Palm Ln, Phoenix, AZ 85004, US"
  },
  "payment_terms": "Net 30",
  "line_items": [
    { "description": "Monthly bookkeeping", "quantity": 1, "unit_price": 450.00, "line_total": 450.00 },
    { "description": "Payroll processing (per employee)", "quantity": 6, "unit_price": 12.50, "line_total": 75.00 }
  ],
  "subtotal": 525.00,
  "tax": 45.19,
  "discount": 0,
  "total": 570.19
}
```

Nested objects (`seller.name`) and flat dotted keys (`"seller.name"`) both work. Seller tax IDs can be given as `seller.tax_id`, `seller.vat_id`, `seller.vat`, or `seller.ein`.

### CSV

Each row is one line item. Rows with the same `invoice_number` form one invoice, and the header values are repeated on each row.

```csv
invoice_number,issue_date,due_date,currency,seller_name,seller_tax_id,buyer_name,buyer_address,payment_terms,description,quantity,unit_price,line_total,subtotal,tax,discount,total
CSV-1001,2026-03-03,2026-04-02,USD,Desert Sun Bookkeeping LLC,EIN 12-3456789,Saguaro Community Garden,"42 E Palm Ln, Phoenix, AZ 85004, US",Net 30,Monthly bookkeeping,1,450.00,450.00,525.00,45.19,0,570.19
CSV-1001,2026-03-03,2026-04-02,USD,Desert Sun Bookkeeping LLC,EIN 12-3456789,Saguaro Community Garden,"42 E Palm Ln, Phoenix, AZ 85004, US",Net 30,"Payroll processing, per employee",6,12.50,75.00,525.00,45.19,0,570.19
```

Common header aliases are recognized, for example `invoice_no`, `invoice_date`, `qty`, `price`, `grand_total`, `customer_name`, and dotted names such as `seller.name`. Header matching ignores case, spaces, and hyphens.

### JSON report

`node bin/invoice-lint.js examples/broken-invoices.json --json` prints:

```json
{
  "tool": "invoice-lint",
  "version": "1.0.0",
  "file": "examples/broken-invoices.json",
  "format": "json",
  "strict": false,
  "passed": false,
  "status": "fail",
  "summary": { "invoices": 4, "passed": 0, "failed": 4, "errors": 13, "warnings": 7 },
  "invoices": [{ "index": 0, "invoice": "INV-2026-101", "errors": 4, "warnings": 3, "status": "fail" }],
  "rules": { "INV-001": { "title": "Required header fields", "errors": 2, "warnings": 0 } },
  "issues": [
    {
      "rule": "INV-002",
      "severity": "error",
      "invoice": "INV-2026-101",
      "invoice_index": 0,
      "field": "issue_date",
      "row": null,
      "location": "invoice[0] · issue_date",
      "message": "issue_date \"2026-02-30\" is not a valid ISO-8601 date.",
      "hint": "Use the YYYY-MM-DD format with a real calendar date, for example 2026-03-31."
    }
  ]
}
```

The example above is shortened.

## Browser checker

Open the [live demo](https://coreymcdaniel.github.io/invoice-lint/), or serve this folder locally and open `index.html` through a local web server (for example `python3 -m http.server`), because browsers block module imports from `file://` pages.

- Drag and drop a file, choose one with the file picker, or paste JSON or CSV
- Load a valid sample, a broken sample, or the CSV sample with one click
- See a pass/fail badge, summary counts, and a per-invoice status table
- Filter issues by severity or rule
- Download the JSON report or copy the text report

The page is built to meet WCAG 2.2 AA: keyboard access, visible focus rings, a skip link, labelled controls, and high-contrast colors.

## Privacy

All checks run on your own machine or inside your browser. The web checker has no backend, no analytics, and no third-party scripts, and it does not send invoice data anywhere.

## Use as a library

```js
import { lint, formatReport } from './src/linter.js';

const result = lint(text, { filename: 'invoices.csv', strict: false });
console.log(formatReport(result));
```

## Examples

| File | Contents |
| ---- | -------- |
| [`examples/valid-invoices.json`](examples/valid-invoices.json) | Three clean invoices in USD, EUR, and JPY |
| [`examples/broken-invoices.json`](examples/broken-invoices.json) | Invoices that trigger every rule |
| [`examples/sample-invoices.csv`](examples/sample-invoices.csv) | CSV export with one clean invoice and two with mistakes |

## Development

```bash
npm test
```

The tests use the built-in Node.js test runner and cover every rule, rounding edge cases, CSV parsing, report output, and CLI exit codes.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © 2026 Corey McDaniel ([coreymcdaniel.com](https://coreymcdaniel.com))
