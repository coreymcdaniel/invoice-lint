# Contributing to invoice-lint

Thanks for your interest in improving invoice-lint. Bug reports, new sample files, documentation fixes, and new checks are all welcome.

## Getting started

1. Fork the repository and clone your fork.
2. Install [Node.js](https://nodejs.org/) 18 or newer. There are no dependencies to install.
3. Run the tests:

   ```bash
   npm test
   ```

4. Try the command line and the browser checker:

   ```bash
   node bin/invoice-lint.js examples/broken-invoices.json
   python3 -m http.server 8000
   ```

   Then open <http://localhost:8000/>.

## Making a change

- Keep the project dependency-free. `src/linter.js` must stay a pure ES module that runs in both Node.js and the browser, so do not use Node.js-only APIs there.
- Keep the web checker fully client-side: no analytics, trackers, or network calls that send invoice data.
- Add or update tests in `test/` for any behavior change.
- If you add a rule, give it the next free ID (`INV-008`, `INV-009`, ...), add it to `RULES` in `src/linter.js`, and document it in the README rule table.
- Use sample data that is fictional. Do not commit real customer, invoice, or payment data.

## Reporting bugs

Open an issue and include:

- The input that caused the problem (with any private details replaced by fictional data)
- The command you ran or the steps in the browser checker
- What you expected and what happened instead
- Your Node.js version (`node --version`) for command-line problems

## Pull requests

1. Create a branch for your change.
2. Make sure `npm test` passes.
3. Fill in the pull request template, describing what changed and why.
4. Keep each pull request focused on one change so it is easy to review.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
