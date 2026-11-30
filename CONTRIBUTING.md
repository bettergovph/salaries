# Contributing to BetterGov.ph Salaries Explorer

Thank you for helping make Philippine public compensation data clearer, more accurate, and more accessible!

## How to Contribute

1. **Fork & branch** from `main`.
2. **Install dependencies** with `pnpm install --frozen-lockfile`.
3. **Run checks locally** before opening a pull request:
   ```bash
   pnpm run lint
   pnpm run build
   ```
4. **Preserve source data fidelity:**
   - Do not alter or "smooth out" figures published in official Commission on Audit (COA) ROSA PDFs.
   - Document any known COA source-PDF quirks transparently on the Methodology page (`src/components/MethodologyTab.tsx`) rather than silently modifying extracted totals.
   - Keep the COA ROSA scope notice clear: figures cover primarily senior officials, executives, and governing board members (not rank-and-file civil servants).
5. **Security & privacy:**
   - Never commit credentials, `.env` files, API tokens, or private hostnames.
   - Keep all API/MCP endpoints strictly read-only with validated query parameters and safe output escaping.

## Reporting Data Discrepancies

If you spot a figure that appears to differ from an official COA ROSA PDF, please open a GitHub issue with:
- The reporting year (e.g. `Year 2024`)
- The official or agency URL on `https://salaries.bettergov.ph`
- The exact page number and quoted line from the corresponding COA PDF (`https://salaries-assets.bettergov.ph/pdfs/CY-YYYY.pdf`)
