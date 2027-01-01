# Revenue Data Fixtures

This directory contains synthetic revenue fixtures for testing. All data is anonymised - no real names, PAN, GSTIN, account numbers, or addresses are included.

## CSV: revenue_data.csv

| Column | Description |
|--------|-------------|
| `INV_ID` | Invoice identifier |
| `Date` | Invoice date |
| `Description` | Invoice description |
| `Amount` | Pre-tax amount (synthetic) |
| `PAN` | Permanently Redacted - `PAN-REDACTED` |
| `GSTIN` | Goods and Services Tax Identification Number - `GSTIN-REDACTED` |
| `Address` | Synthetic address |

## PDF Fixtures

The following PDF files represent supporting documentation for invoices:

- `G_0409_1.pdf` - Contains INV-0001 and INV-0002 (dated 2026-04-08 and 2026-04-09)
- `G_0410_1.pdf` - Contains INV-0003 and INV-0004 (dated 2026-04-10 and 2026-04-11)
- `G_0411_1.pdf` - Contains INV-0005, INV-0006, INV-0007, INV-0008 (dated 2026-04-12 to 2026-04-15)

**Note:** The `Amount` column in the CSV represents the pre-tax value. The PDFs may show totals including GST. This is expected behavior.

## Test Usage

Tests should import and use these fixtures from `test_fixtures/revenue_data/`.
