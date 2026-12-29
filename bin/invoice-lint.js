#!/usr/bin/env node
/**
 * invoice-lint command-line interface.
 *
 * Usage: invoice-lint <file.json|file.csv> [--json | --sarif] [--strict]
 *
 * Exit codes:
 *   0  pass
 *   1  errors found (or warnings found with --strict)
 *   2  usage error or the file could not be read
 *
 * Copyright (c) 2026 Corey McDaniel. MIT License.
 */

import { readFileSync } from 'node:fs';
import { isAbsolute, sep } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { lint, formatReport, RULES, VERSION } from '../src/linter.js';

const HELP = `invoice-lint ${VERSION}
Check invoice JSON and CSV files for missing fields, math mistakes, duplicate numbers, and e-invoice readiness.

Usage:
  invoice-lint <file.json|file.csv> [options]
  cat invoices.json | invoice-lint - --format json

Options:
  --json             Print the report as JSON
  --sarif            Print a SARIF 2.1.0 log instead of the text report
  --strict           Treat warnings as failures
  --format <type>    Force the input format: json or csv (default: detect from extension or content)
  --no-color         Disable colored output
  -h, --help         Show this help
  -v, --version      Show the version number

Exit codes:
  0  pass
  1  errors found (or warnings found with --strict)
  2  usage error or the file could not be read

Rules:
${Object.values(RULES).map((rule) => `  ${rule.id}  ${rule.title} (${rule.severity})`).join('\n')}
`;

function fail(message) {
  process.stderr.write(`invoice-lint: ${message}\nTry 'invoice-lint --help' for usage.\n`);
  return 2;
}

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch (error) {
    throw new Error(`could not read standard input (${error.message})`);
  }
}

function toSarif(report) {
  const uri = isAbsolute(report.file)
    ? pathToFileURL(report.file).href
    : report.file.split(sep).map(encodeURIComponent).join('/');
  const rules = Object.values(RULES).map(({ id, title, description, severity }) => ({
    id,
    shortDescription: { text: title },
    fullDescription: { text: description },
    defaultConfiguration: { level: severity },
  }));
  const results = report.issues.map(({ rule, severity, message, hint, row, field }) => {
    const physicalLocation = { artifactLocation: { uri } };
    if (row) physicalLocation.region = { startLine: row };
    const location = { physicalLocation };
    if (field) location.logicalLocations = [{ name: field }];
    return {
      ruleId: rule,
      level: severity,
      // SARIF interprets {0} as a placeholder, even when it came from the input.
      message: { text: `${message} Fix: ${hint}`.replace(/[{}]/g, '$&$&') },
      locations: [location],
    };
  });
  const driver = { name: 'invoice-lint', version: VERSION, rules };
  return { version: '2.1.0', runs: [{ tool: { driver }, results }] };
}

export function main(argv) {
  const options = { json: false, sarif: false, strict: false, format: undefined, color: undefined };
  const files = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      process.stdout.write(HELP);
      return 0;
    }
    if (arg === '-v' || arg === '--version') {
      process.stdout.write(`${VERSION}\n`);
      return 0;
    }
    if (arg === '--json') options.json = true;
    else if (arg === '--sarif') options.sarif = true;
    else if (arg === '--strict') options.strict = true;
    else if (arg === '--no-color') options.color = false;
    else if (arg === '--color') options.color = true;
    else if (arg === '--format') {
      options.format = argv[i + 1];
      i += 1;
      if (options.format !== 'json' && options.format !== 'csv') return fail('--format must be json or csv');
    } else if (arg.startsWith('--format=')) {
      options.format = arg.slice('--format='.length);
      if (options.format !== 'json' && options.format !== 'csv') return fail('--format must be json or csv');
    } else if (arg === '-') {
      files.push(arg);
    } else if (arg.startsWith('-') && arg !== '-') {
      return fail(`unknown option '${arg}'`);
    } else {
      files.push(arg);
    }
  }

  if (options.json && options.sarif) return fail('--json and --sarif cannot be used together');
  if (files.length === 0) return fail('no input file given');
  if (files.length > 1) return fail('please check one file at a time');

  const file = files[0];
  let text;
  try {
    text = file === '-' ? readStdin() : readFileSync(file, 'utf8');
  } catch (error) {
    const reason = error.code === 'ENOENT' ? 'file not found' : error.code === 'EISDIR' ? 'path is a directory' : error.message;
    process.stderr.write(`invoice-lint: cannot read ${file}: ${reason}\n`);
    return 2;
  }

  const result = lint(text, {
    filename: file === '-' ? 'stdin' : file,
    format: options.format,
    strict: options.strict,
  });

  if (options.json || options.sarif) {
    const report = options.sarif ? toSarif(result) : result;
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    const color = options.color ?? (process.stdout.isTTY === true && !process.env.NO_COLOR);
    process.stdout.write(`${formatReport(result, { color })}\n`);
  }
  return result.passed ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
